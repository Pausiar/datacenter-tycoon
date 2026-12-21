import { CONTRACT_TEMPLATES } from '@/data/clients';
import { getFacilityDefById } from '@/data/facilities';
import { RIVAL_DEFINITIONS } from '@/data/rivals';
import { SIM_CONSTANTS, SIM_SCHEMA_VERSION } from './contracts';
import { createRngState, randomInt } from './rng';
import type {
  ContractOffer,
  FacilityInstance,
  FacilityTelemetry,
  GameLocale,
  GameState,
  GridItem,
  RackInstance,
  RivalId,
  RivalState,
} from './types';

export interface CreateInitialStateOptions {
  companyName?: string;
  seed?: number;
  locale?: GameLocale;
}

export const DEFAULT_COMPANY_NAME = 'NeuroByte AI Labs';

function createIdleTelemetry(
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
    wearRatePerTick: 0.004,
  };
}

export function createInitialGameState(
  options: CreateInitialStateOptions = {},
): GameState {
  const companyName = options.companyName?.trim() || DEFAULT_COMPANY_NAME;
  const locale: GameLocale = options.locale ?? 'es';
  let rng = createRngState(options.seed);

  const garageDef = getFacilityDefById('garage');
  const naveDef = getFacilityDefById('nave-b1');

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
      fixed: true,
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
      fixed: true,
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

  const facilities: Record<'garage' | 'nave-b1', FacilityInstance> = {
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
        capexEur: 0,
        kwhConsumed: 0,
        pueSum: 0,
        pueSamples: 0,
      },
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
    nextIds: {
      server: 1,
      template: 1,
      rack: 2,
      gridItem: 7,
      model: 1,
      contract: 1,
      offer: starterOffers.length + 1,
      notification: 2,
      log: 1,
    },
    flags: {
      liquidityCrisisActive: false,
      firstServerBuilt: false,
      firstModelPublished: false,
      secondFacilityUnlocked: false,
    },
  };
}
