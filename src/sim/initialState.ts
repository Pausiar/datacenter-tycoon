import { CONTRACT_TEMPLATES } from '@/data/clients';
import { getFacilityDefById } from '@/data/facilities';
import { RIVAL_DEFINITIONS } from '@/data/rivals';
import {
  EMPLOYEE_FIRST_NAMES,
  EMPLOYEE_LAST_NAMES,
  EMPLOYEE_SENIORITY_DEFS,
  getEmployeeRoleDef,
} from '@/data/staff';
import { SIM_CONSTANTS, SIM_SCHEMA_VERSION } from './contracts';
import { createRngState, randomInt, nextRandom } from './rng';
import type {
  ContractOffer,
  EmployeeCandidate,
  EmployeeSeniority,
  FacilityId,
  FacilityInstance,
  FacilityTelemetry,
  GameLocale,
  GameState,
  GridItem,
  RackInstance,
  RivalId,
  RivalState,
  RngState,
} from './types';
import { EMPLOYEE_ROLES } from './types';

export interface CreateInitialStateOptions {
  companyName?: string;
  seed?: number;
  locale?: GameLocale;
}

export const DEFAULT_COMPANY_NAME = 'NeuroByte AI Labs';

export function createIdleTelemetry(
  basePue: number,
  passiveCoolingKw: number,
  overheadPowerKw: number,
  ambientTempC: number,
): FacilityTelemetry {
  return {
    itPowerKw: 0,
    hvacPowerKw: 0,
    overheadPowerKw,
    totalPowerKw: overheadPowerKw,
    pue: basePue,
    heatInputKw: 0,
    coolingCapacityKw: passiveCoolingKw,
    hvacDutyCycle: 0.15,
    temperatureC: ambientTempC,
    targetTemperatureC: ambientTempC,
    throttleFactor: 1,
    powerCapFactor: 1,
    powerOverloaded: false,
    wearRatePerTick: SIM_CONSTANTS.WEAR_RATE_NORMAL_PER_TICK,
    upsBackupKw: 0,
    upsAutonomyHours: 0,
    powerOutageActive: false,
    fiberUtilizationPct: 0,
    fiberThrottled: false,
  };
}

export function createFacilityInstanceFromDef(
  facilityId: FacilityId,
): FacilityInstance {
  const def = getFacilityDefById(facilityId);
  return {
    id: facilityId,
    unlocked: false,
    purchasedAtDay: null,
    maxPowerKw: def.baseMaxPowerKw,
    appliedUpgradeIds: [],
    gridItems: [],
    telemetry: createIdleTelemetry(
      def.basePue,
      def.passiveCoolingKw,
      def.baseOverheadKw,
      def.ambientTempC,
    ),
  };
}

export function createOfficeCFacilityInstance(
  firstGridItemId: number,
): { facility: FacilityInstance; nextGridItemId: number } {
  const officeDef = getFacilityDefById('office-c');
  const gridItems: GridItem[] = [
    {
      id: `item_${firstGridItemId}`,
      facilityId: 'office-c',
      objectType: 'office_glass',
      gridX: 8,
      gridY: 0,
      width: 4,
      height: 2,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    },
    {
      id: `item_${firstGridItemId + 1}`,
      facilityId: 'office-c',
      objectType: 'electrical_panel',
      gridX: 0,
      gridY: 5,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: true,
      fixed: true,
    },
  ];

  return {
    facility: {
      id: 'office-c',
      unlocked: false,
      purchasedAtDay: null,
      maxPowerKw: officeDef.baseMaxPowerKw,
      appliedUpgradeIds: [],
      gridItems,
      telemetry: createIdleTelemetry(
        officeDef.basePue,
        officeDef.passiveCoolingKw,
        officeDef.baseOverheadKw,
        officeDef.ambientTempC,
      ),
    },
    nextGridItemId: firstGridItemId + 2,
  };
}

export function generateDeterministicCandidates(
  initialRng: RngState,
  currentDay: number,
  startCandidateCounter: number,
  count: number = 7,
): { candidates: EmployeeCandidate[]; nextRng: RngState; nextCandidateCounter: number } {
  let rng = initialRng;
  let counter = startCandidateCounter;
  const candidates: EmployeeCandidate[] = [];

  for (let i = 0; i < count; i++) {
    // Guarantee broad role coverage across the initial pool
    const role =
      i < EMPLOYEE_ROLES.length
        ? EMPLOYEE_ROLES[i]
        : EMPLOYEE_ROLES[
            (() => {
              const r = randomInt(rng, 0, EMPLOYEE_ROLES.length - 1);
              rng = r.next;
              return r.value;
            })()
          ];

    const roleDef = getEmployeeRoleDef(role);

    const senRoll = nextRandom(rng);
    rng = senRoll.next;
    let seniority: EmployeeSeniority = 'junior';
    if (senRoll.value >= 0.88) seniority = 'lead';
    else if (senRoll.value >= 0.62) seniority = 'senior';
    else if (senRoll.value >= 0.28) seniority = 'mid';

    const senDef = EMPLOYEE_SENIORITY_DEFS.find((s) => s.id === seniority)!;

    const firstRoll = randomInt(rng, 0, EMPLOYEE_FIRST_NAMES.length - 1);
    rng = firstRoll.next;
    const lastRoll = randomInt(rng, 0, EMPLOYEE_LAST_NAMES.length - 1);
    rng = lastRoll.next;
    const starRoll = randomInt(rng, senDef.starsRange[0], senDef.starsRange[1]);
    rng = starRoll.next;
    const expRoll = randomInt(rng, senDef.experienceRange[0], senDef.experienceRange[1]);
    rng = expRoll.next;
    const prodRoll = nextRandom(rng);
    rng = prodRoll.next;
    const salaryJitter = nextRandom(rng);
    rng = salaryJitter.next;
    const avatarRoll = randomInt(rng, 1, 99999);
    rng = avatarRoll.next;

    const productivity =
      Math.round(
        (senDef.productivityRange[0] +
          prodRoll.value * (senDef.productivityRange[1] - senDef.productivityRange[0])) *
          100,
      ) / 100;

    const rawSalary =
      roleDef.baseSalaryMinEur +
      (roleDef.baseSalaryMaxEur - roleDef.baseSalaryMinEur) *
        Math.min(1, Math.max(0, senDef.salaryMultiplier + (salaryJitter.value - 0.5) * 0.14));
    const monthlySalaryEur = Math.round(rawSalary / 50) * 50;
    const hiringFeeEur = Math.round(monthlySalaryEur * SIM_CONSTANTS.HIRING_FEE_RATIO);

    candidates.push({
      id: `cand_${counter}`,
      name: `${EMPLOYEE_FIRST_NAMES[firstRoll.value]} ${EMPLOYEE_LAST_NAMES[lastRoll.value]}`,
      role,
      seniority,
      stars: starRoll.value as 1 | 2 | 3 | 4 | 5,
      experience: expRoll.value,
      productivity,
      monthlySalaryEur,
      hiringFeeEur,
      avatarSeed: avatarRoll.value,
      expiresAtDay: currentDay + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    });
    counter += 1;
  }

  return { candidates, nextRng: rng, nextCandidateCounter: counter };
}

export function createInitialGameState(
  options: CreateInitialStateOptions = {},
): GameState {
  const companyName = options.companyName?.trim() || DEFAULT_COMPANY_NAME;
  const locale: GameLocale = options.locale ?? 'es';
  let rng = createRngState(options.seed);

  const garageDef = getFacilityDefById('garage');
  const naveDef = getFacilityDefById('nave-b1');
  const metroDc = createFacilityInstanceFromDef('metro-dc');
  const campusHq = createFacilityInstanceFromDef('campus-hq');

  const starterRack: RackInstance = {
    id: 'rack_1',
    facilityId: 'garage',
    objectType: 'workbench_rack',
    label: 'Banco Dev 01',
    gridX: 1,
    gridY: 1,
    capacityU: 4,
    serverIds: [],
  };

  const garageGridItems: GridItem[] = [
    {
      id: 'item_1',
      facilityId: 'garage',
      objectType: 'workbench_rack',
      gridX: 1,
      gridY: 1,
      width: 2,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: false,
      rackId: starterRack.id,
    },
    {
      id: 'item_2',
      facilityId: 'garage',
      objectType: 'founder_desk',
      gridX: 5,
      gridY: 1,
      width: 2,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    },
    {
      id: 'item_3',
      facilityId: 'garage',
      objectType: 'electrical_panel',
      gridX: 0,
      gridY: 3,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: true,
      fixed: true,
    },
    {
      id: 'item_4',
      facilityId: 'garage',
      objectType: 'garage_door',
      gridX: 3,
      gridY: 7,
      width: 2,
      height: 1,
      rotation: 0,
      wallMounted: true,
      fixed: true,
    },
    {
      id: 'item_9',
      facilityId: 'garage',
      objectType: 'sofa_rug',
      gridX: 6,
      gridY: 4,
      width: 2,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    },
    {
      id: 'item_10',
      facilityId: 'garage',
      objectType: 'cardboard_boxes',
      gridX: 0,
      gridY: 5,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    },
  ];

  const naveGridItems: GridItem[] = [
    {
      id: 'item_5',
      facilityId: 'nave-b1',
      objectType: 'office_glass',
      gridX: 9,
      gridY: 0,
      width: 3,
      height: 2,
      rotation: 0,
      wallMounted: false,
      fixed: false,
    },
    {
      id: 'item_6',
      facilityId: 'nave-b1',
      objectType: 'electrical_panel',
      gridX: 0,
      gridY: 4,
      width: 1,
      height: 1,
      rotation: 0,
      wallMounted: true,
      fixed: true,
    },
  ];

  const officeC = createOfficeCFacilityInstance(7);

  const facilities: Record<FacilityId, FacilityInstance> = {
    garage: {
      id: 'garage',
      unlocked: true,
      purchasedAtDay: 1,
      maxPowerKw: garageDef.baseMaxPowerKw,
      appliedUpgradeIds: [],
      gridItems: garageGridItems,
      telemetry: createIdleTelemetry(
        garageDef.basePue,
        garageDef.passiveCoolingKw,
        garageDef.baseOverheadKw,
        garageDef.ambientTempC,
      ),
    },
    'nave-b1': {
      id: 'nave-b1',
      unlocked: false,
      purchasedAtDay: null,
      maxPowerKw: naveDef.baseMaxPowerKw,
      appliedUpgradeIds: [],
      gridItems: naveGridItems,
      telemetry: createIdleTelemetry(
        naveDef.basePue,
        naveDef.passiveCoolingKw,
        naveDef.baseOverheadKw,
        naveDef.ambientTempC,
      ),
    },
    'office-c': officeC.facility,
    'metro-dc': metroDc,
    'campus-hq': campusHq,
  };

  const rivals: RivalState[] = RIVAL_DEFINITIONS.map((def) => {
    const countdown = randomInt(rng, def.launchIntervalMinDays, def.launchIntervalMaxDays);
    rng = countdown.next;
    return {
      id: def.id,
      name: def.name,
      color: def.color,
      specialty: def.specialty,
      modelName: def.initialVersion,
      releaseNumber: 1,
      quality: def.initialQuality,
      priceIndex: def.initialPriceIndex,
      reputation: def.initialReputation,
      marketSharePct: def.initialMarketSharePct,
      previousMarketSharePct: def.initialMarketSharePct,
      launchCountdownDays: countdown.value,
      qualityCeiling: def.qualityCeiling,
    };
  });

  const initialRivalShares = rivals.reduce(
    (acc, rival) => {
      acc[rival.id] = rival.marketSharePct;
      return acc;
    },
    {} as Record<RivalId, number>,
  );

  const starterOffers: ContractOffer[] = CONTRACT_TEMPLATES.filter((t) => t.tier === 1).map(
    (tpl, idx) => ({
      ...tpl,
      offerId: `offer_${idx + 1}`,
      expiresAtDay: 12,
    }),
  );

  // Derive a separate RNG stream so adding Etapa 2 candidates does not shift v1 rival/offer rolls.
  const generatedPool = generateDeterministicCandidates(
    createRngState((rng.seed ^ 0x51a7f00d) >>> 0),
    1,
    1,
    7,
  );

  return {
    schemaVersion: SIM_SCHEMA_VERSION,
    companyName,
    locale,
    rng,
    clock: {
      day: 1,
      tickInDay: SIM_CONSTANTS.STARTING_DAY_TICK,
      totalTicks: 0,
      minutesPerTick: SIM_CONSTANTS.MINUTES_PER_TICK,
    },
    activeFacilityId: 'garage',
    facilities,
    inventory: {},
    templates: [],
    servers: [],
    racks: [starterRack],
    ownedDatasetIds: ['dataset_web_public'],
    models: [],
    availableOffers: starterOffers,
    activeContracts: [],
    economy: {
      balanceEur: SIM_CONSTANTS.STARTING_CASH_EUR,
      electricityRateEurPerKwh: SIM_CONSTANTS.ELECTRICITY_RATE_EUR_PER_KWH,
      maintenanceDailyRate: SIM_CONSTANTS.MAINTENANCE_DAILY_RATE,
      hardwareResaleFactor: SIM_CONSTANTS.HARDWARE_RESALE_FACTOR,
      bankruptcyWarningThresholdEur: SIM_CONSTANTS.BANKRUPTCY_WARNING_THRESHOLD_EUR,
      dayAccumulator: {
        apiRevenueEur: 0,
        contractsRevenueEur: 0,
        hardwareSalesEur: 0,
        electricityCostEur: 0,
        maintenanceCostEur: 0,
        rentCostEur: 0,
        salaryCostEur: 0,
        researchCostEur: 0,
        loanPaymentEur: 0,
        capexEur: 0,
        kwhConsumed: 0,
        pueSum: 0,
        pueSamples: 0,
      },
      activeLoans: [],
      lastDaySummary: null,
      financeHistory: [],
      lifetimeRevenueEur: 0,
      lifetimeExpensesEur: 0,
      daysSinceLastRent: 0,
    },
    rivals,
    playerMarketSharePct: 0,
    previousPlayerMarketSharePct: 0,
    marketHistory: [
      {
        day: 1,
        playerSharePct: 0,
        rivals: initialRivalShares,
      },
    ],
    notifications: [
      {
        id: 'notif_1',
        day: 1,
        tickInDay: SIM_CONSTANTS.STARTING_DAY_TICK,
        severity: 'info',
        type: 'system',
        code: 'notif.welcomeGarage',
        params: { cash: SIM_CONSTANTS.STARTING_CASH_EUR },
        read: false,
      },
    ],
    reputation: SIM_CONSTANTS.STARTING_REPUTATION,
    employees: [],
    candidatePool: generatedPool.candidates,
    candidateRefreshDay: 1 + SIM_CONSTANTS.CANDIDATE_REFRESH_DAYS,
    research: {
      pointsRp: 0,
      dailyRpRate: SIM_CONSTANTS.BASE_DAILY_RP_RATE,
      unlockedNodeIds: [],
      activeProjects: [],
    },
    events: {
      enabled: true,
      activeEvents: [],
      pendingModalEventId: null,
      history: [],
      nextCheckDay: SIM_CONSTANTS.EVENTS_GRACE_PERIOD_DAYS + 1,
      componentPriceMultipliers: {},
    },
    automation: {
      autoRepairEnabled: true,
      autoMaintainThreshold: SIM_CONSTANTS.DEFAULT_AUTO_MAINTAIN_THRESHOLD,
      dailyAutoBudgetEur: SIM_CONSTANTS.DEFAULT_DAILY_AUTO_BUDGET_EUR,
      buildQueue: [],
    },
    nextIds: {
      server: 1,
      template: 1,
      rack: 2,
      gridItem: officeC.nextGridItemId + 2,
      model: 1,
      contract: 1,
      offer: starterOffers.length + 1,
      notification: 2,
      log: 1,
      employee: 1,
      candidate: generatedPool.nextCandidateCounter,
      event: 1,
      buildOrder: 1,
      loan: 1,
    },
    flags: {
      liquidityCrisisActive: false,
      firstServerBuilt: false,
      firstModelPublished: false,
      secondFacilityUnlocked: false,
      thirdFacilityUnlocked: false,
      tutorialCompleted: false,
      metroDcUnlocked: false,
      campusHqUnlocked: false,
    },
  };
}
