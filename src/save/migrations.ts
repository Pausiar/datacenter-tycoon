import { getModelSizeConfig } from '@/data/clients';
import { FACILITY_DEFINITIONS } from '@/data/facilities';
import { RIVAL_DEFINITIONS } from '@/data/rivals';
import { SIM_CONSTANTS, SIM_SCHEMA_VERSION } from '@/sim/contracts';
import {
  createFacilityInstanceFromDef,
  createOfficeCFacilityInstance,
  generateDeterministicCandidates,
} from '@/sim/initialState';
import type { AIModelSize, FacilityId, GameState, RivalId, RngState, SaveEnvelope } from '@/sim/types';

export const SCHEMA_VERSION = SIM_SCHEMA_VERSION;
export const APP_VERSION = '0.4.0';

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

type MigrationFn = (rawState: Record<string, unknown>) => Record<string, unknown>;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function patchTelemetryDefaults(rawFacility: Record<string, unknown>): Record<string, unknown> {
  const telemetry = isPlainObject(rawFacility.telemetry) ? rawFacility.telemetry : {};
  return {
    ...rawFacility,
    telemetry: {
      ...telemetry,
      upsBackupKw: isFiniteNumber(telemetry.upsBackupKw) ? telemetry.upsBackupKw : 0,
      upsAutonomyHours: isFiniteNumber(telemetry.upsAutonomyHours)
        ? telemetry.upsAutonomyHours
        : 0,
      powerOutageActive:
        typeof telemetry.powerOutageActive === 'boolean' ? telemetry.powerOutageActive : false,
    },
  };
}

function patchFinanceRecordDefaults(rawRecord: unknown): unknown {
  if (!isPlainObject(rawRecord)) return rawRecord;
  return {
    ...rawRecord,
    salaryCostEur: isFiniteNumber(rawRecord.salaryCostEur) ? rawRecord.salaryCostEur : 0,
    researchCostEur: isFiniteNumber(rawRecord.researchCostEur) ? rawRecord.researchCostEur : 0,
    loanPaymentEur: isFiniteNumber(rawRecord.loanPaymentEur) ? rawRecord.loanPaymentEur : 0,
  };
}

function getEffectiveItemFootprint(item: Record<string, unknown>): { w: number; h: number } {
  const width = isFiniteNumber(item.width) ? item.width : 1;
  const height = isFiniteNumber(item.height) ? item.height : 1;
  const rot = item.rotation;
  if (rot === 90 || rot === 270) {
    return { w: height, h: width };
  }
  return { w: width, h: height };
}

function isRectFreeInFacility(
  gridItems: unknown[],
  blockedTiles: Array<{ x: number; y: number }>,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  for (const blocked of blockedTiles) {
    if (x < blocked.x + 1 && x + w > blocked.x && y < blocked.y + 1 && y + h > blocked.y) {
      return false;
    }
  }
  for (const rawItem of gridItems) {
    if (!isPlainObject(rawItem)) continue;
    const ex = isFiniteNumber(rawItem.gridX) ? rawItem.gridX : 0;
    const ey = isFiniteNumber(rawItem.gridY) ? rawItem.gridY : 0;
    const fp = getEffectiveItemFootprint(rawItem);
    if (x < ex + fp.w && x + w > ex && y < ey + fp.h && y + h > ey) {
      return false;
    }
  }
  return true;
}

function unlockDecorItems(rawFacility: Record<string, unknown>): Record<string, unknown> {
  if (!Array.isArray(rawFacility.gridItems)) return rawFacility;
  const nextGridItems = rawFacility.gridItems.map((rawItem) => {
    if (!isPlainObject(rawItem)) return rawItem;
    const objectType = rawItem.objectType;
    if (objectType === 'founder_desk' || objectType === 'office_glass') {
      return { ...rawItem, fixed: false };
    }
    if (objectType === 'garage_door' || objectType === 'electrical_panel') {
      return { ...rawItem, fixed: true };
    }
    return rawItem;
  });
  return { ...rawFacility, gridItems: nextGridItems };
}

function getMaxItemNumber(rawFacilities: Record<string, unknown>): number {
  let maxNum = 0;
  for (const fac of Object.values(rawFacilities)) {
    if (!isPlainObject(fac) || !Array.isArray(fac.gridItems)) continue;
    for (const rawItem of fac.gridItems) {
      if (!isPlainObject(rawItem) || typeof rawItem.id !== 'string') continue;
      const match = /^item_(\d+)$/.exec(rawItem.id);
      if (!match) continue;
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > maxNum) {
        maxNum = parsed;
      }
    }
  }
  return maxNum;
}

function migrateV1ToV2(rawState: Record<string, unknown>): Record<string, unknown> {
  const clock = isPlainObject(rawState.clock) ? rawState.clock : {};
  const day = isFiniteNumber(clock.day) ? Math.max(1, Math.floor(clock.day)) : 1;

  const nextIds = isPlainObject(rawState.nextIds) ? { ...rawState.nextIds } : {};
  const startGridItemId = isFiniteNumber(nextIds.gridItem)
    ? Math.max(7, Math.floor(nextIds.gridItem))
    : 7;

  const rawFacilities = isPlainObject(rawState.facilities) ? rawState.facilities : {};
  const garage = isPlainObject(rawFacilities.garage)
    ? patchTelemetryDefaults(rawFacilities.garage)
    : rawFacilities.garage;
  const naveB1 = isPlainObject(rawFacilities['nave-b1'])
    ? patchTelemetryDefaults(rawFacilities['nave-b1'])
    : rawFacilities['nave-b1'];

  let officeC = rawFacilities['office-c'];
  let updatedGridItemId = startGridItemId;
  if (!isPlainObject(officeC)) {
    const created = createOfficeCFacilityInstance(startGridItemId);
    officeC = created.facility as unknown as Record<string, unknown>;
    updatedGridItemId = created.nextGridItemId;
  } else {
    officeC = patchTelemetryDefaults(officeC);
  }

  const rawEconomy = isPlainObject(rawState.economy) ? rawState.economy : {};
  const rawAccumulator = isPlainObject(rawEconomy.dayAccumulator)
    ? rawEconomy.dayAccumulator
    : {};
  const rawHistory = Array.isArray(rawEconomy.financeHistory) ? rawEconomy.financeHistory : [];

  const rivalColorMap = new Map<RivalId, string>(
    RIVAL_DEFINITIONS.map((def) => [def.id, def.color]),
  );
  const rawRivals = Array.isArray(rawState.rivals) ? rawState.rivals : [];
  const updatedRivals = rawRivals.map((rival) => {
    if (!isPlainObject(rival)) return rival;
    const id = rival.id as RivalId;
    const nextColor = rivalColorMap.get(id);
    return nextColor ? { ...rival, color: nextColor } : rival;
  });

  const rawRng = isPlainObject(rawState.rng) && isFiniteNumber(rawState.rng.seed)
    ? ({ seed: rawState.rng.seed } satisfies RngState)
    : ({ seed: 1337 } satisfies RngState);

  const generatedPool = generateDeterministicCandidates(rawRng, day, 1, 7);

  const rawFlags = isPlainObject(rawState.flags) ? rawState.flags : {};

  return {
    ...rawState,
    schemaVersion: 2,
    rng: isPlainObject(rawState.rng) ? rawState.rng : generatedPool.nextRng,
    facilities: {
      ...rawFacilities,
      garage,
      'nave-b1': naveB1,
      'office-c': officeC,
    },
    economy: {
      ...rawEconomy,
      dayAccumulator: {
        ...rawAccumulator,
        salaryCostEur: isFiniteNumber(rawAccumulator.salaryCostEur)
          ? rawAccumulator.salaryCostEur
          : 0,
        researchCostEur: isFiniteNumber(rawAccumulator.researchCostEur)
          ? rawAccumulator.researchCostEur
          : 0,
      },
      lastDaySummary: patchFinanceRecordDefaults(rawEconomy.lastDaySummary),
      financeHistory: rawHistory.map(patchFinanceRecordDefaults),
    },
    rivals: updatedRivals,
    employees: Array.isArray(rawState.employees) ? rawState.employees : [],
    candidatePool: Array.isArray(rawState.candidatePool)
      ? rawState.candidatePool
      : generatedPool.candidates,
    candidateRefreshDay: isFiniteNumber(rawState.candidateRefreshDay)
      ? rawState.candidateRefreshDay
      : day + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    research: isPlainObject(rawState.research)
      ? rawState.research
      : {
          pointsRp: 0,
          dailyRpRate: SIM_CONSTANTS.BASE_DAILY_RP_RATE,
          unlockedNodeIds: [],
          activeProjects: [],
        },
    events: isPlainObject(rawState.events)
      ? rawState.events
      : {
          enabled: true,
          activeEvents: [],
          pendingModalEventId: null,
          history: [],
          nextCheckDay: Math.max(SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS + 1, day + 3),
          componentPriceMultipliers: {},
        },
    automation: isPlainObject(rawState.automation)
      ? rawState.automation
      : {
          autoRepairEnabled: true,
          autoMaintainThreshold: SIM_CONSTANTS.DEFAULT_AUTO_MAINTAIN_THRESHOLD,
          dailyAutoBudgetEur: SIM_CONSTANTS.DEFAULT_DAILY_AUTO_BUDGET_EUR,
          buildQueue: [],
        },
    nextIds: {
      ...nextIds,
      gridItem: updatedGridItemId,
      employee: isFiniteNumber(nextIds.employee) ? nextIds.employee : 1,
      candidate: isFiniteNumber(nextIds.candidate)
        ? nextIds.candidate
        : generatedPool.nextCandidateCounter,
      event: isFiniteNumber(nextIds.event) ? nextIds.event : 1,
      buildOrder: isFiniteNumber(nextIds.buildOrder) ? nextIds.buildOrder : 1,
    },
    flags: {
      ...rawFlags,
      thirdFacilityUnlocked:
        typeof rawFlags.thirdFacilityUnlocked === 'boolean'
          ? rawFlags.thirdFacilityUnlocked
          : false,
    },
  };
}

function migrateV2ToV3(rawState: Record<string, unknown>): Record<string, unknown> {
  const clock = isPlainObject(rawState.clock) ? rawState.clock : {};
  const day = isFiniteNumber(clock.day) ? Math.max(1, Math.floor(clock.day)) : 1;
  const totalTicks = isFiniteNumber(clock.totalTicks) ? Math.max(0, Math.floor(clock.totalTicks)) : 0;

  const rawEconomy = isPlainObject(rawState.economy) ? rawState.economy : {};
  const rawAccumulator = isPlainObject(rawEconomy.dayAccumulator)
    ? rawEconomy.dayAccumulator
    : {};
  const rawHistory = Array.isArray(rawEconomy.financeHistory) ? rawEconomy.financeHistory : [];

  const rawNextIds = isPlainObject(rawState.nextIds) ? { ...rawState.nextIds } : {};
  const rawFlags = isPlainObject(rawState.flags) ? rawState.flags : {};

  const rawFacilities = isPlainObject(rawState.facilities) ? rawState.facilities : {};
  const updatedFacilities: Record<string, unknown> = { ...rawFacilities };
  for (const key of ['garage', 'nave-b1', 'office-c']) {
    const fac = updatedFacilities[key];
    if (isPlainObject(fac)) {
      updatedFacilities[key] = unlockDecorItems(fac);
    }
  }

  const maxExistingItemNum = getMaxItemNumber(updatedFacilities);
  const rawNextGridItem = isFiniteNumber(rawNextIds.gridItem)
    ? Math.floor(rawNextIds.gridItem)
    : 1;
  let nextItemId = Math.max(rawNextGridItem, maxExistingItemNum + 1);

  if (isPlainObject(updatedFacilities.garage) && Array.isArray(updatedFacilities.garage.gridItems)) {
    const garageItems = [...updatedFacilities.garage.gridItems];
    const garageBlocked = [
      { x: 3, y: 7 },
      { x: 4, y: 7 },
    ];

    const hasSofaRug = garageItems.some(
      (i) => isPlainObject(i) && i.objectType === 'sofa_rug',
    );
    if (!hasSofaRug && isRectFreeInFacility(garageItems, garageBlocked, 6, 4, 2, 1)) {
      garageItems.push({
        id: `item_${nextItemId}`,
        facilityId: 'garage',
        objectType: 'sofa_rug',
        gridX: 6,
        gridY: 4,
        width: 2,
        height: 1,
        rotation: 0,
        wallMounted: false,
        fixed: false,
      });
      nextItemId += 1;
    }

    const hasBoxes = garageItems.some(
      (i) => isPlainObject(i) && i.objectType === 'cardboard_boxes',
    );
    if (!hasBoxes && isRectFreeInFacility(garageItems, garageBlocked, 0, 5, 1, 1)) {
      garageItems.push({
        id: `item_${nextItemId}`,
        facilityId: 'garage',
        objectType: 'cardboard_boxes',
        gridX: 0,
        gridY: 5,
        width: 1,
        height: 1,
        rotation: 0,
        wallMounted: false,
        fixed: false,
      });
      nextItemId += 1;
    }

    updatedFacilities.garage = {
      ...updatedFacilities.garage,
      gridItems: garageItems,
    };
  }

  const rawContracts = Array.isArray(rawState.activeContracts) ? rawState.activeContracts : [];
  const updatedContracts = rawContracts.map((contract) => {
    if (!isPlainObject(contract)) return contract;
    const rawMaxStrikes = isFiniteNumber(contract.maxStrikes)
      ? contract.maxStrikes
      : SIM_CONSTANTS.DEFAULT_CONTRACT_MAX_STRIKES;
    return {
      ...contract,
      graceDaysRemaining: isFiniteNumber(contract.graceDaysRemaining)
        ? Math.max(0, Math.floor(contract.graceDaysRemaining))
        : 0,
      maxStrikes: Math.max(SIM_CONSTANTS.DEFAULT_CONTRACT_MAX_STRIKES, rawMaxStrikes),
    };
  });

  return {
    ...rawState,
    schemaVersion: 3,
    facilities: updatedFacilities,
    activeContracts: updatedContracts,
    economy: {
      ...rawEconomy,
      activeLoans: Array.isArray(rawEconomy.activeLoans) ? rawEconomy.activeLoans : [],
      dayAccumulator: {
        ...rawAccumulator,
        loanPaymentEur: isFiniteNumber(rawAccumulator.loanPaymentEur)
          ? rawAccumulator.loanPaymentEur
          : 0,
      },
      lastDaySummary: patchFinanceRecordDefaults(rawEconomy.lastDaySummary),
      financeHistory: rawHistory.map(patchFinanceRecordDefaults),
    },
    nextIds: {
      ...rawNextIds,
      gridItem: nextItemId,
      loan: isFiniteNumber(rawNextIds.loan) ? rawNextIds.loan : 1,
    },
    flags: {
      ...rawFlags,
      tutorialCompleted:
        typeof rawFlags.tutorialCompleted === 'boolean'
          ? rawFlags.tutorialCompleted
          : day > 1 || totalTicks > 0,
    },
  };
}

function inferenceVramForModel(
  models: unknown[],
  modelId: string,
): number {
  for (const raw of models) {
    if (!isPlainObject(raw) || raw.id !== modelId) continue;
    const size = raw.size;
    if (
      size === '1B' ||
      size === '3B' ||
      size === '7B' ||
      size === '13B' ||
      size === '30B' ||
      size === '70B' ||
      size === '120B'
    ) {
      return getModelSizeConfig(size as AIModelSize).inferenceVramGb;
    }
  }
  return 4;
}

function migrateV3ToV4(rawState: Record<string, unknown>): Record<string, unknown> {
  const rawFacilities = isPlainObject(rawState.facilities) ? { ...rawState.facilities } : {};
  const rawNextIds = isPlainObject(rawState.nextIds) ? { ...rawState.nextIds } : {};
  const rawFlags = isPlainObject(rawState.flags) ? { ...rawState.flags } : {};
  const rawModels = Array.isArray(rawState.models) ? rawState.models : [];

  const maxExistingItemNum = getMaxItemNumber(rawFacilities);
  const rawNextGridItem = isFiniteNumber(rawNextIds.gridItem)
    ? Math.floor(rawNextIds.gridItem)
    : 1;
  const nextItemId = Math.max(rawNextGridItem, maxExistingItemNum + 1);

  for (const def of FACILITY_DEFINITIONS) {
    const existing = rawFacilities[def.id];
    if (!isPlainObject(existing)) {
      rawFacilities[def.id] = createFacilityInstanceFromDef(def.id) as unknown as Record<
        string,
        unknown
      >;
    } else {
      const telemetry = isPlainObject(existing.telemetry) ? existing.telemetry : {};
      rawFacilities[def.id] = {
        ...existing,
        telemetry: {
          ...telemetry,
          fiberUtilizationPct: isFiniteNumber(telemetry.fiberUtilizationPct)
            ? telemetry.fiberUtilizationPct
            : 0,
          fiberThrottled:
            typeof telemetry.fiberThrottled === 'boolean' ? telemetry.fiberThrottled : false,
        },
      };
    }
  }

  const rawServers = Array.isArray(rawState.servers) ? rawState.servers : [];
  const servers = rawServers.map((rawServer) => {
    if (!isPlainObject(rawServer)) return rawServer;
    if (Array.isArray(rawServer.inferenceAssignments) && rawServer.inferenceAssignments.length > 0) {
      return rawServer;
    }
    const workload = rawServer.workload;
    const assignedProjectId =
      typeof rawServer.assignedProjectId === 'string' ? rawServer.assignedProjectId : null;
    if (workload === 'inference' && assignedProjectId) {
      return {
        ...rawServer,
        inferenceAssignments: [
          {
            modelId: assignedProjectId,
            vramGb: inferenceVramForModel(rawModels, assignedProjectId),
            weightPct: 100,
          },
        ],
      };
    }
    return { ...rawServer, inferenceAssignments: [] };
  });

  return {
    ...rawState,
    schemaVersion: 4,
    facilities: rawFacilities,
    servers,
    nextIds: {
      ...rawNextIds,
      gridItem: nextItemId,
    },
    flags: {
      ...rawFlags,
      metroDcUnlocked:
        typeof rawFlags.metroDcUnlocked === 'boolean' ? rawFlags.metroDcUnlocked : false,
      campusHqUnlocked:
        typeof rawFlags.campusHqUnlocked === 'boolean' ? rawFlags.campusHqUnlocked : false,
    },
  };
}

const MIGRATIONS: Record<number, MigrationFn> = {
  1: migrateV1ToV2,
  2: migrateV2ToV3,
  3: migrateV3ToV4,
};

export function validateGameState(value: unknown): ValidationResult<GameState> {
  if (!isPlainObject(value)) {
    return { ok: false, error: 'GameState must be a plain object' };
  }

  if (!isFiniteNumber(value.schemaVersion)) {
    return { ok: false, error: 'Missing or invalid schemaVersion' };
  }

  if (typeof value.companyName !== 'string' || value.companyName.trim().length === 0) {
    return { ok: false, error: 'Missing or invalid companyName' };
  }

  if (value.locale !== 'es' && value.locale !== 'en') {
    return { ok: false, error: 'Invalid locale' };
  }

  if (!isPlainObject(value.rng) || !isFiniteNumber(value.rng.seed)) {
    return { ok: false, error: 'Invalid rng state' };
  }

  if (
    !isPlainObject(value.clock) ||
    !isFiniteNumber(value.clock.day) ||
    value.clock.day < 1 ||
    !isFiniteNumber(value.clock.tickInDay) ||
    value.clock.tickInDay < 0 ||
    !isFiniteNumber(value.clock.totalTicks) ||
    value.clock.totalTicks < 0 ||
    !isFiniteNumber(value.clock.minutesPerTick) ||
    value.clock.minutesPerTick <= 0
  ) {
    return { ok: false, error: 'Invalid clock state' };
  }

  const knownFacilityIds = FACILITY_DEFINITIONS.map((def) => def.id);
  if (
    typeof value.activeFacilityId !== 'string' ||
    !knownFacilityIds.includes(value.activeFacilityId as FacilityId)
  ) {
    return { ok: false, error: 'Invalid activeFacilityId' };
  }

  if (!isPlainObject(value.facilities)) {
    return { ok: false, error: 'Invalid facilities object' };
  }

  for (const def of FACILITY_DEFINITIONS) {
    if (!isPlainObject(value.facilities[def.id])) {
      return { ok: false, error: `Missing required facility (${def.id})` };
    }
  }

  if (!isPlainObject(value.economy) || !isFiniteNumber(value.economy.balanceEur)) {
    return { ok: false, error: 'Invalid economy state' };
  }

  if (!Array.isArray(value.economy.activeLoans)) {
    return { ok: false, error: 'Invalid economy.activeLoans array' };
  }

  if (!Array.isArray(value.servers) || !Array.isArray(value.templates) || !Array.isArray(value.racks)) {
    return { ok: false, error: 'Invalid hardware arrays (servers, templates, racks)' };
  }

  if (!Array.isArray(value.models) || !Array.isArray(value.ownedDatasetIds)) {
    return { ok: false, error: 'Invalid AI arrays (models, ownedDatasetIds)' };
  }

  if (!Array.isArray(value.rivals) || !Array.isArray(value.marketHistory)) {
    return { ok: false, error: 'Invalid market arrays (rivals, marketHistory)' };
  }

  if (!Array.isArray(value.availableOffers) || !Array.isArray(value.activeContracts)) {
    return { ok: false, error: 'Invalid contract arrays' };
  }

  if (!Array.isArray(value.notifications) || !isPlainObject(value.nextIds)) {
    return { ok: false, error: 'Invalid notifications or nextIds' };
  }

  if (!isPlainObject(value.inventory) || !isPlainObject(value.flags)) {
    return { ok: false, error: 'Invalid inventory or flags' };
  }

  if (!isFiniteNumber(value.reputation) || !isFiniteNumber(value.playerMarketSharePct)) {
    return { ok: false, error: 'Invalid reputation or playerMarketSharePct' };
  }

  if (!Array.isArray(value.employees) || !Array.isArray(value.candidatePool)) {
    return { ok: false, error: 'Invalid staff arrays (employees, candidatePool)' };
  }

  if (
    !isPlainObject(value.research) ||
    !isFiniteNumber(value.research.pointsRp) ||
    !Array.isArray(value.research.unlockedNodeIds) ||
    !Array.isArray(value.research.activeProjects)
  ) {
    return { ok: false, error: 'Invalid research state' };
  }

  if (
    !isPlainObject(value.events) ||
    typeof value.events.enabled !== 'boolean' ||
    !Array.isArray(value.events.activeEvents) ||
    !Array.isArray(value.events.history)
  ) {
    return { ok: false, error: 'Invalid events state' };
  }

  if (
    !isPlainObject(value.automation) ||
    typeof value.automation.autoRepairEnabled !== 'boolean' ||
    !isFiniteNumber(value.automation.autoMaintainThreshold) ||
    !isFiniteNumber(value.automation.dailyAutoBudgetEur) ||
    !Array.isArray(value.automation.buildQueue)
  ) {
    return { ok: false, error: 'Invalid automation state' };
  }

  return { ok: true, value: value as unknown as GameState };
}

export function migrateSaveEnvelope(raw: unknown): ValidationResult<SaveEnvelope> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Save payload must be a JSON object' };
  }

  const version = raw.schemaVersion;
  if (!isFiniteNumber(version) || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'Invalid or missing save schemaVersion' };
  }

  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Save schemaVersion ${version} is newer than supported version ${SCHEMA_VERSION}`,
    };
  }

  if (!isPlainObject(raw.state)) {
    return { ok: false, error: 'Missing or invalid save state object' };
  }

  let currentVersion = version;
  let currentState: Record<string, unknown> = structuredClone(raw.state);

  while (currentVersion < SCHEMA_VERSION) {
    const migrate = MIGRATIONS[currentVersion];
    if (!migrate) {
      return {
        ok: false,
        error: `No migration path from schemaVersion ${currentVersion} to ${SCHEMA_VERSION}`,
      };
    }
    currentState = migrate(currentState);
    currentVersion += 1;
  }

  currentState.schemaVersion = SCHEMA_VERSION;

  const validatedState = validateGameState(currentState);
  if (!validatedState.ok) {
    return validatedState;
  }

  return {
    ok: true,
    value: {
      schemaVersion: SCHEMA_VERSION,
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : APP_VERSION,
      savedAtIso:
        typeof raw.savedAtIso === 'string' ? raw.savedAtIso : new Date().toISOString(),
      state: validatedState.value,
    },
  };
}

export function createSaveEnvelope(state: GameState): SaveEnvelope {
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    savedAtIso: new Date().toISOString(),
    state: structuredClone(state),
  };
}
