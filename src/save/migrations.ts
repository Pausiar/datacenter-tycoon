import { RIVAL_DEFINITIONS } from '@/data/rivals';
import { SIM_CONSTANTS, SIM_SCHEMA_VERSION } from '@/sim/contracts';
import {
  createOfficeCFacilityInstance,
  generateDeterministicCandidates,
} from '@/sim/initialState';
import type { GameState, RivalId, RngState, SaveEnvelope } from '@/sim/types';

export const SCHEMA_VERSION = SIM_SCHEMA_VERSION;
export const APP_VERSION = '0.2.0';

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
  };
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

const MIGRATIONS: Record<number, MigrationFn> = {
  1: migrateV1ToV2,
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

  if (
    value.activeFacilityId !== 'garage' &&
    value.activeFacilityId !== 'nave-b1' &&
    value.activeFacilityId !== 'office-c'
  ) {
    return { ok: false, error: 'Invalid activeFacilityId' };
  }

  if (!isPlainObject(value.facilities)) {
    return { ok: false, error: 'Invalid facilities object' };
  }

  if (
    !isPlainObject(value.facilities.garage) ||
    !isPlainObject(value.facilities['nave-b1']) ||
    !isPlainObject(value.facilities['office-c'])
  ) {
    return { ok: false, error: 'Missing required facilities (garage, nave-b1, office-c)' };
  }

  if (!isPlainObject(value.economy) || !isFiniteNumber(value.economy.balanceEur)) {
    return { ok: false, error: 'Invalid economy state' };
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
