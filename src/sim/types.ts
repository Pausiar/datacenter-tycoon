export type GameLocale = 'es' | 'en';

export type ComponentSlot =
  | 'chassis'
  | 'motherboard'
  | 'cpu'
  | 'ram'
  | 'gpu'
  | 'storage'
  | 'psu'
  | 'cooling'
  | 'network';

export const COMPONENT_SLOTS: readonly ComponentSlot[] = [
  'chassis',
  'motherboard',
  'cpu',
  'ram',
  'gpu',
  'storage',
  'psu',
  'cooling',
  'network',
] as const;

export type FormFactor = 'TOWER' | 'RACK_2U' | 'RACK_4U';
export type CpuSocket = 'AMX5' | 'SP6';
export type MemoryType = 'DDR5' | 'DDR5_ECC';

export interface HardwareComponent {
  id: string;
  slot: ComponentSlot;
  brand: string;
  name: string;
  tier: 1 | 2 | 3;
  priceEur: number;
  idleWatts: number;
  loadWatts: number;
  formFactor?: FormFactor;
  supportedFormFactors?: FormFactor[];
  rackUnits?: number;
  maxGpus?: number;
  storageBays?: number;
  psuBays?: number;
  socket?: CpuSocket;
  cpuSockets?: number;
  memoryType?: MemoryType;
  ramSlots?: number;
  pcieGpuSlots?: number;
  storagePorts?: number;
  ramGb?: number;
  vramGb?: number;
  tflopsFp16?: number;
  storageTb?: number;
  readSpeedGbps?: number;
  psuCapacityWatts?: number;
  coolingCapacityWatts?: number;
  bandwidthGbps?: number;
  integratedNicGbps?: number;
}

export interface ServerBuildSpec {
  chassisId: string | null;
  motherboardId: string | null;
  cpuId: string | null;
  cpuCount: number;
  ramId: string | null;
  ramCount: number;
  gpuId: string | null;
  gpuCount: number;
  storageId: string | null;
  storageCount: number;
  psuId: string | null;
  psuCount: number;
  coolingId: string | null;
  networkId: string | null;
}

export interface ServerComputedStats {
  computeTflops: number;
  vramGb: number;
  ramGb: number;
  storageTb: number;
  storageReadGbps: number;
  networkGbps: number;
  idleWatts: number;
  loadWatts: number;
  estimatedLoadTempC: number;
  coolingHeadroomWatts: number;
  psuHeadroomRatio: number;
  buildCostEur: number;
  rackUnits: number;
}

export interface CompatibilityIssue {
  code: string;
  severity: 'error' | 'warning';
  slot: ComponentSlot;
  params?: Record<string, string | number>;
}

export interface CompatibilityResult {
  valid: boolean;
  issues: CompatibilityIssue[];
  stats: ServerComputedStats;
}

export type ServerWorkload = 'idle' | 'training' | 'inference';
export type ServerHealthStatus = 'ok' | 'throttled' | 'faulted';

export interface ServerTemplate {
  id: string;
  name: string;
  spec: ServerBuildSpec;
  stats: ServerComputedStats;
  createdAtDay: number;
}

export interface ServerInstance {
  id: string;
  name: string;
  templateId: string | null;
  facilityId: FacilityId;
  rackId: string;
  spec: ServerBuildSpec;
  stats: ServerComputedStats;
  workload: ServerWorkload;
  assignedProjectId: string | null;
  wear: number;
  status: ServerHealthStatus;
  createdAtDay: number;
}

export type RackObjectType = 'workbench_rack' | 'rack_12u' | 'rack_24u';

export interface RackInstance {
  id: string;
  facilityId: FacilityId;
  objectType: RackObjectType;
  label: string;
  gridX: number;
  gridY: number;
  capacityU: number;
  serverIds: string[];
}

export interface ClusterGroup {
  key: string;
  facilityId: FacilityId;
  templateId: string;
  workload: ServerWorkload;
  assignedProjectId: string | null;
  activeCount: number;
  faultedCount: number;
  totalComputeTflops: number;
  totalVramGb: number;
  totalIdleWatts: number;
  totalLoadWatts: number;
  avgStorageReadGbps: number;
}

export type FacilityId = 'garage' | 'nave-b1';

export type PlaceableObjectType =
  | 'workbench_rack'
  | 'rack_12u'
  | 'rack_24u'
  | 'wall_extractor'
  | 'split_ac'
  | 'chiller_compact';

export type DecorObjectType =
  | 'founder_desk'
  | 'electrical_panel'
  | 'garage_door'
  | 'office_glass';

export type GridObjectType = PlaceableObjectType | DecorObjectType;

export type GridRotation = 0 | 90 | 180 | 270;

export interface PlaceableObjectDef {
  id: PlaceableObjectType;
  nameKey: string;
  descriptionKey: string;
  category: 'rack' | 'cooling';
  priceEur: number;
  width: number;
  height: number;
  wallMounted: boolean;
  capacityU?: number;
  coolingCapacityKw?: number;
  powerDrawKw?: number;
  allowedFacilityIds: FacilityId[];
  spriteKey: string;
}

export interface GridItem {
  id: string;
  facilityId: FacilityId;
  objectType: GridObjectType;
  gridX: number;
  gridY: number;
  width: number;
  height: number;
  rotation: GridRotation;
  wallMounted: boolean;
  fixed: boolean;
  rackId?: string;
}

export interface PowerUpgradeDef {
  id: string;
  nameKey: string;
  targetMaxPowerKw: number;
  costEur: number;
  extraMonthlyConnectivityEur?: number;
}

export interface FacilityDefinition {
  id: FacilityId;
  nameKey: string;
  descriptionKey: string;
  areaSqm: number;
  gridWidth: number;
  gridHeight: number;
  purchaseCostEur: number;
  monthlyRentEur: number;
  connectivityGbps: number;
  monthlyConnectivityEur: number;
  baseMaxPowerKw: number;
  powerUpgrades: PowerUpgradeDef[];
  basePue: number;
  passiveCoolingKw: number;
  baseOverheadKw: number;
  ambientTempC: number;
  theme: 'garage' | 'industrial';
  blockedTiles: Array<{ x: number; y: number }>;
}

export interface FacilityTelemetry {
  itPowerKw: number;
  hvacPowerKw: number;
  overheadPowerKw: number;
  totalPowerKw: number;
  pue: number;
  heatInputKw: number;
  coolingCapacityKw: number;
  hvacDutyCycle: number;
  temperatureC: number;
  targetTemperatureC: number;
  throttleFactor: number;
  powerCapFactor: number;
  powerOverloaded: boolean;
  wearRatePerTick: number;
}

export interface FacilityInstance {
  id: FacilityId;
  unlocked: boolean;
  purchasedAtDay: number | null;
  maxPowerKw: number;
  appliedUpgradeIds: string[];
  gridItems: GridItem[];
  telemetry: FacilityTelemetry;
}

export type AISpecialty = 'conversational' | 'coding' | 'reasoning';
export type AIModelSize = '1B' | '3B' | '7B' | '13B';
export type AITrainingPhase =
  | 'pretraining'
  | 'finetuning'
  | 'evaluation'
  | 'optimization'
  | 'publication';
export type AIModelStatus = 'training' | 'ready' | 'published';
export type ApiPriceTier = 'economy' | 'standard' | 'premium';

export interface DatasetDefinition {
  id: string;
  nameKey: string;
  descriptionKey: string;
  priceEur: number;
  sizeTb: number;
  quality: number;
  specialtyBonus: AISpecialty | 'general';
  specialtyBonusPoints: number;
  isFreeStarter?: boolean;
}

export interface ModelSizeConfig {
  size: AIModelSize;
  labelKey: string;
  minVramGb: number;
  requiredWorkTflopsH: number;
  setupCostEur: number;
  archBaseQuality: number;
  inferenceEfficiency: number;
  baseApiDemandUnits: number;
}

export interface QualityBreakdown {
  overall: number;
  reasoning: number;
  coding: number;
  knowledge: number;
  efficiency: number;
}

export interface TrainingLogEntry {
  id: string;
  day: number;
  tickInDay: number;
  phase: AITrainingPhase;
  code: string;
  params?: Record<string, string | number>;
}

export interface AIModelProject {
  id: string;
  name: string;
  size: AIModelSize;
  specialty: AISpecialty;
  datasetId: string;
  status: AIModelStatus;
  phase: AITrainingPhase;
  progressPct: number;
  workCompletedTflopsH: number;
  requiredWorkTflopsH: number;
  lastLogProgressPct: number;
  estimatedQuality: QualityBreakdown;
  finalQuality: QualityBreakdown | null;
  priceTier: ApiPriceTier;
  pricePerMillionTokensEur: number;
  assignedTrainingServerIds: string[];
  assignedInferenceServerIds: string[];
  inferenceCapacityUnits: number;
  inferenceDemandUnits: number;
  inferenceUtilization: number;
  slaRatio: number;
  organicDailyRevenueEur: number;
  logs: TrainingLogEntry[];
  createdAtDay: number;
  completedAtDay: number | null;
  publishedAtDay: number | null;
}

export interface ClientPricingTierConfig {
  id: ApiPriceTier;
  nameKey: string;
  pricePerMillionTokensEur: number;
  priceIndex: number;
  demandMultiplier: number;
  revenuePerUnitDailyEur: number;
}

export interface ContractTemplate {
  id: string;
  clientName: string;
  tier: 1 | 2 | 3;
  requiredSpecialty: AISpecialty;
  minQuality: number;
  demandUnits: number;
  dailyPayoutEur: number;
  durationDays: number;
  reputationReward: number;
  penaltyRate: number;
  maxStrikes: number;
}

export interface ContractOffer extends ContractTemplate {
  offerId: string;
  expiresAtDay: number;
}

export interface ActiveContract {
  id: string;
  templateId: string;
  clientName: string;
  tier: 1 | 2 | 3;
  requiredSpecialty: AISpecialty;
  minQuality: number;
  assignedModelId: string;
  demandUnits: number;
  dailyPayoutEur: number;
  penaltyRate: number;
  reputationReward: number;
  startedAtDay: number;
  endsAtDay: number;
  daysRemaining: number;
  strikes: number;
  maxStrikes: number;
  lastSlaRatio: number;
  lastPaidEur: number;
  totalEarnedEur: number;
}

export interface DailyFinanceRecord {
  day: number;
  cashEndEur: number;
  apiRevenueEur: number;
  contractsRevenueEur: number;
  hardwareSalesEur: number;
  electricityCostEur: number;
  maintenanceCostEur: number;
  rentCostEur: number;
  capexEur: number;
  netProfitEur: number;
  kwhConsumed: number;
  avgPue: number;
  playerMarketSharePct: number;
}

export interface EconomyState {
  balanceEur: number;
  electricityRateEurPerKwh: number;
  maintenanceDailyRate: number;
  hardwareResaleFactor: number;
  bankruptcyWarningThresholdEur: number;
  dayAccumulator: {
    apiRevenueEur: number;
    contractsRevenueEur: number;
    hardwareSalesEur: number;
    electricityCostEur: number;
    maintenanceCostEur: number;
    rentCostEur: number;
    capexEur: number;
    kwhConsumed: number;
    pueSum: number;
    pueSamples: number;
  };
  lastDaySummary: DailyFinanceRecord | null;
  financeHistory: DailyFinanceRecord[];
  lifetimeRevenueEur: number;
  lifetimeExpensesEur: number;
  daysSinceLastRent: number;
}

export type RivalId =
  | 'openajo'
  | 'claudia'
  | 'geminito'
  | 'microsofa'
  | 'metamente'
  | 'antropicon';

export interface RivalDefinition {
  id: RivalId;
  name: string;
  color: string;
  specialty: AISpecialty;
  modelPrefix: string;
  initialVersion: string;
  initialQuality: number;
  initialPriceIndex: number;
  initialReputation: number;
  initialMarketSharePct: number;
  launchIntervalMinDays: number;
  launchIntervalMaxDays: number;
  qualityCeiling: number;
}

export interface RivalState {
  id: RivalId;
  name: string;
  color: string;
  specialty: AISpecialty;
  modelName: string;
  releaseNumber: number;
  quality: number;
  priceIndex: number;
  reputation: number;
  marketSharePct: number;
  previousMarketSharePct: number;
  launchCountdownDays: number;
  qualityCeiling: number;
}

export interface MarketHistoryPoint {
  day: number;
  playerSharePct: number;
  rivals: Record<RivalId, number>;
}

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'danger';

export interface NotificationItem {
  id: string;
  day: number;
  tickInDay: number;
  severity: NotificationSeverity;
  type:
    | 'system'
    | 'training'
    | 'inference'
    | 'facility'
    | 'power'
    | 'thermal'
    | 'hardware'
    | 'contract'
    | 'economy'
    | 'rival';
  code: string;
  params?: Record<string, string | number>;
  read: boolean;
}

export interface GameClock {
  day: number;
  tickInDay: number;
  totalTicks: number;
  minutesPerTick: number;
}

export interface RngState {
  seed: number;
}

export interface NextIdCounters {
  server: number;
  template: number;
  rack: number;
  gridItem: number;
  model: number;
  contract: number;
  offer: number;
  notification: number;
  log: number;
}

export interface GameFlags {
  liquidityCrisisActive: boolean;
  firstServerBuilt: boolean;
  firstModelPublished: boolean;
  secondFacilityUnlocked: boolean;
}

export interface GameState {
  schemaVersion: number;
  companyName: string;
  locale: GameLocale;
  rng: RngState;
  clock: GameClock;
  activeFacilityId: FacilityId;
  facilities: Record<FacilityId, FacilityInstance>;
  inventory: Record<string, number>;
  templates: ServerTemplate[];
  servers: ServerInstance[];
  racks: RackInstance[];
  ownedDatasetIds: string[];
  models: AIModelProject[];
  availableOffers: ContractOffer[];
  activeContracts: ActiveContract[];
  economy: EconomyState;
  rivals: RivalState[];
  playerMarketSharePct: number;
  previousPlayerMarketSharePct: number;
  marketHistory: MarketHistoryPoint[];
  notifications: NotificationItem[];
  reputation: number;
  nextIds: NextIdCounters;
  flags: GameFlags;
}

export interface SaveEnvelope {
  schemaVersion: number;
  appVersion: string;
  savedAtIso: string;
  state: GameState;
}

export type GameAction =
  | { type: 'BUY_COMPONENT'; componentId: string; quantity: number }
  | { type: 'SELL_COMPONENT'; componentId: string; quantity: number }
  | {
      type: 'ASSEMBLE_SERVER';
      name: string;
      spec: ServerBuildSpec;
      rackId: string;
      facilityId: FacilityId;
      saveAsTemplate?: boolean;
      templateName?: string;
      buyMissingParts?: boolean;
    }
  | {
      type: 'DUPLICATE_FROM_TEMPLATE';
      templateId: string;
      rackId: string;
      facilityId: FacilityId;
      name?: string;
      buyMissingParts?: boolean;
    }
  | { type: 'SAVE_TEMPLATE'; name: string; spec: ServerBuildSpec }
  | { type: 'DELETE_TEMPLATE'; templateId: string }
  | { type: 'SELL_SERVER'; serverId: string }
  | { type: 'REPAIR_SERVER'; serverId: string }
  | { type: 'MAINTAIN_SERVER'; serverId: string }
  | {
      type: 'ASSIGN_SERVER_WORKLOAD';
      serverId: string;
      workload: ServerWorkload;
      projectId: string | null;
    }
  | {
      type: 'PLACE_OBJECT';
      facilityId: FacilityId;
      objectType: PlaceableObjectType;
      gridX: number;
      gridY: number;
      rotation?: GridRotation;
    }
  | { type: 'REMOVE_OBJECT'; facilityId: FacilityId; itemId: string }
  | {
      type: 'ROTATE_OBJECT';
      facilityId: FacilityId;
      itemId: string;
      rotation: GridRotation;
    }
  | { type: 'UPGRADE_FACILITY_POWER'; facilityId: FacilityId; upgradeId: string }
  | { type: 'BUY_FACILITY'; facilityId: FacilityId }
  | { type: 'SWITCH_FACILITY'; facilityId: FacilityId }
  | { type: 'BUY_DATASET'; datasetId: string }
  | {
      type: 'START_TRAINING';
      name: string;
      size: AIModelSize;
      specialty: AISpecialty;
      datasetId: string;
      serverIds: string[];
    }
  | { type: 'PUBLISH_MODEL'; modelId: string; priceTier: ApiPriceTier }
  | { type: 'SET_MODEL_PRICE_TIER'; modelId: string; priceTier: ApiPriceTier }
  | { type: 'ACCEPT_CONTRACT'; offerId: string; modelId: string }
  | { type: 'SET_COMPANY_NAME'; name: string }
  | { type: 'SET_LOCALE'; locale: GameLocale }
  | { type: 'MARK_NOTIFICATION_READ'; notificationId: string }
  | { type: 'MARK_ALL_NOTIFICATIONS_READ' }
  | { type: 'CLEAR_NOTIFICATIONS' };

export interface ActionResult {
  state: GameState;
  ok: boolean;
  errorCode?: string;
  errorParams?: Record<string, string | number>;
}
