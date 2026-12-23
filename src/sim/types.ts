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

export type FormFactor = 'TOWER' | 'RACK_1U' | 'RACK_2U' | 'RACK_4U' | 'RACK_6U' | 'RACK_8U';
export type CpuSocket = 'AMX5' | 'SP6' | 'SP7' | 'SXM_FABRIC';
export type MemoryType = 'DDR5' | 'DDR5_ECC' | 'HBM_UNIFIED';
export type CoolingKind = 'air' | 'liquid' | 'immersion';

export interface HardwareComponent {
  id: string;
  slot: ComponentSlot;
  brand: string;
  name: string;
  tier: 1 | 2 | 3 | 4 | 5;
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
  coolingKind?: CoolingKind;
  requiresLiquidCooling?: boolean;
  requiresResearchId?: string;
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

export interface ServerInferenceAssignment {
  modelId: string;
  vramGb: number;
  weightPct: number;
}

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
  inferenceAssignments: ServerInferenceAssignment[];
  wear: number;
  status: ServerHealthStatus;
  createdAtDay: number;
}

export type RackObjectType =
  | 'floor_stand'
  | 'workbench_rack'
  | 'rack_12u'
  | 'rack_24u'
  | 'rack_42u'
  | 'rack_48u_hd';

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

export type FacilityId = 'garage' | 'nave-b1' | 'office-c' | 'metro-dc' | 'campus-hq';

export type FacilityTheme = 'garage' | 'industrial' | 'corporate' | 'colocation' | 'hyperscale';

export type PlaceableObjectType =
  | 'floor_stand'
  | 'workbench_rack'
  | 'rack_12u'
  | 'rack_24u'
  | 'rack_42u'
  | 'rack_48u_hd'
  | 'wall_extractor'
  | 'split_ac'
  | 'chiller_compact'
  | 'liquid_cooling_unit'
  | 'cdu_cooling_unit'
  | 'ups_basic'
  | 'ups_industrial'
  | 'ups_megawatt_bank'
  | 'founder_desk'
  | 'sofa_rug'
  | 'cardboard_boxes';

export type DecorObjectType =
  | 'founder_desk'
  | 'sofa_rug'
  | 'cardboard_boxes'
  | 'electrical_panel'
  | 'garage_door'
  | 'office_glass';

export type GridObjectType = PlaceableObjectType | DecorObjectType;

export type GridRotation = 0 | 90 | 180 | 270;

export interface PlaceableObjectDef {
  id: PlaceableObjectType;
  nameKey: string;
  descriptionKey: string;
  category: 'rack' | 'cooling' | 'power' | 'decor';
  priceEur: number;
  width: number;
  height: number;
  wallMounted: boolean;
  capacityU?: number;
  coolingCapacityKw?: number;
  powerDrawKw?: number;
  upsCapacityKw?: number;
  upsAutonomyHours?: number;
  requiresResearchId?: string;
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
  theme: FacilityTheme;
  maxContractsBonus: number;
  tier: 1 | 2 | 3 | 4 | 5;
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
  upsBackupKw: number;
  upsAutonomyHours: number;
  powerOutageActive: boolean;
  fiberUtilizationPct?: number;
  fiberThrottled?: boolean;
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
export type AIModelSize = '1B' | '3B' | '7B' | '13B' | '30B' | '70B' | '120B';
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
  isSynthetic?: boolean;
  requiresResearchId?: string;
}

export interface ModelSizeConfig {
  size: AIModelSize;
  labelKey: string;
  minVramGb: number;
  inferenceVramGb: number;
  requiredWorkTflopsH: number;
  setupCostEur: number;
  archBaseQuality: number;
  inferenceEfficiency: number;
  baseApiDemandUnits: number;
  requiresResearchId?: string;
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
  tier: 1 | 2 | 3 | 4 | 5 | 6;
  requiredSpecialty: AISpecialty;
  minQuality: number;
  demandUnits: number;
  dailyPayoutEur: number;
  durationDays: number;
  reputationReward: number;
  penaltyRate: number;
  maxStrikes: number;
  requiresResearchId?: string;
}

export interface ContractOffer extends ContractTemplate {
  offerId: string;
  expiresAtDay: number;
}

export interface ActiveContract {
  id: string;
  templateId: string;
  clientName: string;
  tier: 1 | 2 | 3 | 4 | 5 | 6;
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
  graceDaysRemaining: number;
  lastSlaRatio: number;
  lastPaidEur: number;
  totalEarnedEur: number;
}

export interface ContractHealthDiagnostic {
  contractId: string;
  modelExists: boolean;
  modelName: string | null;
  specialtyOk: boolean;
  actualSpecialty: AISpecialty | null;
  qualityOk: boolean;
  actualQuality: number;
  requiredQuality: number;
  inferenceServersCount: number;
  faultedInferenceServersCount: number;
  hasInferenceServers: boolean;
  capacityUnits: number;
  organicDemandUnits: number;
  contractDemandUnits: number;
  totalDemandUnits: number;
  liveSlaRatio: number;
  slaThreshold: number;
  slaOk: boolean;
  throttledOrOverloaded: boolean;
  ddosActive: boolean;
  inGracePeriod: boolean;
  graceDaysRemaining: number;
  primaryFixHintCode:
    | 'clients.hint.modelMissing'
    | 'clients.hint.noInferenceServers'
    | 'clients.hint.serversFaulted'
    | 'clients.hint.ddosActive'
    | 'clients.hint.thermalOrPowerThrottle'
    | 'clients.hint.insufficientCapacity'
    | 'clients.hint.allGood';
}

export interface LoanOfferDef {
  id: string;
  nameKey: string;
  descriptionKey: string;
  principalEur: number;
  interestRate: number;
  termDays: number;
  minReputation?: number;
  requiresFirstModel?: boolean;
  requiresSecondFacility?: boolean;
}

export interface ActiveLoan {
  id: string;
  offerId: string;
  nameKey: string;
  principalEur: number;
  interestRate: number;
  totalRepayEur: number;
  remainingBalanceEur: number;
  dailyInstallmentEur: number;
  totalInstallments: number;
  remainingInstallments: number;
  takenAtDay: number;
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
  salaryCostEur: number;
  researchCostEur: number;
  loanPaymentEur: number;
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
    salaryCostEur: number;
    researchCostEur: number;
    loanPaymentEur: number;
    capexEur: number;
    kwhConsumed: number;
    pueSum: number;
    pueSamples: number;
  };
  activeLoans: ActiveLoan[];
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
    | 'rival'
    | 'staff'
    | 'research'
    | 'event';
  code: string;
  params?: Record<string, string | number>;
  read: boolean;
}

export type EmployeeRole =
  | 'hardware_eng'
  | 'ai_eng'
  | 'researcher'
  | 'data_scientist'
  | 'maintenance_tech'
  | 'sales';

export const EMPLOYEE_ROLES: readonly EmployeeRole[] = [
  'hardware_eng',
  'ai_eng',
  'researcher',
  'data_scientist',
  'maintenance_tech',
  'sales',
] as const;

export type EmployeeSeniority = 'junior' | 'mid' | 'senior' | 'lead';

export const EMPLOYEE_SENIORITIES: readonly EmployeeSeniority[] = [
  'junior',
  'mid',
  'senior',
  'lead',
] as const;

export interface EmployeeRoleDef {
  id: EmployeeRole;
  nameKey: string;
  descriptionKey: string;
  baseSalaryMinEur: number;
  baseSalaryMaxEur: number;
  color: string;
  spriteKey: string;
}

export interface EmployeeSeniorityDef {
  id: EmployeeSeniority;
  nameKey: string;
  salaryMultiplier: number;
  starsRange: [1 | 2 | 3 | 4 | 5, 1 | 2 | 3 | 4 | 5];
  experienceRange: [number, number];
  productivityRange: [number, number];
}

export interface EmployeeInstance {
  id: string;
  name: string;
  role: EmployeeRole;
  seniority: EmployeeSeniority;
  stars: 1 | 2 | 3 | 4 | 5;
  experience: number;
  productivity: number;
  monthlySalaryEur: number;
  motivation: number;
  loyalty: number;
  assignedFacilityId: FacilityId;
  assignedProjectId: string | null;
  trainingCourseDaysLeft: number;
  resignationWarningDays: number;
  avatarSeed: number;
  hiredAtDay: number;
}

export interface EmployeeCandidate {
  id: string;
  name: string;
  role: EmployeeRole;
  seniority: EmployeeSeniority;
  stars: 1 | 2 | 3 | 4 | 5;
  experience: number;
  productivity: number;
  monthlySalaryEur: number;
  hiringFeeEur: number;
  avatarSeed: number;
  expiresAtDay: number;
}

export type ResearchBranch =
  | 'hardware'
  | 'ai_architecture'
  | 'cooling_power'
  | 'networking_data'
  | 'automation';

export const RESEARCH_BRANCHES: readonly ResearchBranch[] = [
  'hardware',
  'ai_architecture',
  'cooling_power',
  'networking_data',
  'automation',
] as const;

export interface ResearchEffect {
  kind:
    | 'unlock_component'
    | 'unlock_object'
    | 'unlock_model_size'
    | 'unlock_action'
    | 'unlock_contract_tier'
    | 'unlock_dataset'
    | 'idle_power_mult'
    | 'io_speed_mult'
    | 'training_vram_mult'
    | 'inference_vram_mult'
    | 'multi_model_overhead_mult'
    | 'training_speed_mult'
    | 'model_base_quality_bonus'
    | 'inference_efficiency_mult'
    | 'pue_bonus'
    | 'hvac_capacity_mult'
    | 'electricity_rate_mult'
    | 'thermal_throttle_threshold_bonus_c'
    | 'multi_server_training_speed_mult'
    | 'dataset_quality_mult'
    | 'bulk_component_discount'
    | 'wear_rate_mult'
    | 'cyber_attack_mitigation'
    | 'parallel_research_slots';
  value?: number;
  targetId?: string;
}

export interface ResearchNodeDef {
  id: string;
  branch: ResearchBranch;
  tier: 1 | 2 | 3 | 4 | 5;
  nameKey: string;
  descriptionKey: string;
  prereqIds: string[];
  costRp: number;
  costEur: number;
  durationDays: number;
  effects: ResearchEffect[];
}

export interface ActiveResearchProject {
  nodeId: string;
  startedAtDay: number;
  progressDays: number;
  durationDays: number;
}

export interface ResearchState {
  pointsRp: number;
  dailyRpRate: number;
  unlockedNodeIds: string[];
  activeProjects: ActiveResearchProject[];
}

export type GameEventKind =
  | 'power_outage'
  | 'heatwave'
  | 'gpu_shortage'
  | 'cyber_attack'
  | 'hvac_failure'
  | 'tech_fair'
  | 'vip_contract'
  | 'rival_breakthrough';

export type EventSeverity = 'info' | 'warning' | 'danger' | 'opportunity';

export interface EventChoiceDef {
  id: string;
  labelKey: string;
  descriptionKey: string;
  costEur?: number;
  requiresResearchId?: string;
}

export interface GameEventDef {
  kind: GameEventKind;
  severity: EventSeverity;
  titleKey: string;
  descriptionKey: string;
  weight: number;
  minDurationTicks: number;
  maxDurationTicks: number;
  cooldownDays: number;
  requiresUnlockedFacility?: boolean;
  choices: EventChoiceDef[];
}

export interface ActiveGameEvent {
  id: string;
  kind: GameEventKind;
  severity: EventSeverity;
  titleKey: string;
  descriptionKey: string;
  params?: Record<string, string | number>;
  targetFacilityId?: FacilityId;
  startedAtDay: number;
  remainingTicks: number;
  resolved: boolean;
  chosenOptionId: string | null;
  choices: EventChoiceDef[];
}

export interface EventHistoryEntry {
  id: string;
  kind: GameEventKind;
  day: number;
  choiceId: string | null;
}

export interface EventsState {
  enabled: boolean;
  activeEvents: ActiveGameEvent[];
  pendingModalEventId: string | null;
  history: EventHistoryEntry[];
  nextCheckDay: number;
  componentPriceMultipliers: Partial<Record<ComponentSlot, number>>;
}

export interface AutoBuildOrder {
  id: string;
  templateId: string;
  facilityId: FacilityId;
  targetRackId: string;
  remainingCount: number;
  buyMissingParts: boolean;
  createdAtDay: number;
}

export interface AutomationSettings {
  autoRepairEnabled: boolean;
  autoMaintainThreshold: number;
  dailyAutoBudgetEur: number;
  buildQueue: AutoBuildOrder[];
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
  employee: number;
  candidate: number;
  event: number;
  buildOrder: number;
  loan: number;
}

export interface GameFlags {
  liquidityCrisisActive: boolean;
  firstServerBuilt: boolean;
  firstModelPublished: boolean;
  secondFacilityUnlocked: boolean;
  thirdFacilityUnlocked: boolean;
  tutorialCompleted: boolean;
  metroDcUnlocked?: boolean;
  campusHqUnlocked?: boolean;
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
  employees: EmployeeInstance[];
  candidatePool: EmployeeCandidate[];
  candidateRefreshDay: number;
  research: ResearchState;
  events: EventsState;
  automation: AutomationSettings;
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
      autoPlaceOnFloor?: boolean;
      saveAsTemplate?: boolean;
      templateName?: string;
      buyMissingParts?: boolean;
      quantity?: number;
    }
  | {
      type: 'DUPLICATE_FROM_TEMPLATE';
      templateId: string;
      rackId: string;
      facilityId: FacilityId;
      autoPlaceOnFloor?: boolean;
      name?: string;
      buyMissingParts?: boolean;
      quantity?: number;
    }
  | {
      type: 'MODIFY_SERVER_PARTS';
      serverId: string;
      nextSpec: ServerBuildSpec;
      buyMissingParts?: boolean;
    }
  | {
      type: 'STRIP_SERVER_PART';
      serverId: string;
      slot: ComponentSlot;
      sellDirectly?: boolean;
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
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS';
      serverId: string;
      assignments: Array<{ modelId: string; weightPct: number }>;
    }
  | {
      type: 'BATCH_SET_SERVER_WORKLOAD';
      serverIds: string[];
      workload: ServerWorkload;
      projectId: string | null;
    }
  | {
      type: 'CLONE_RACK';
      sourceRackId: string;
      targetFacilityId: FacilityId;
      gridX: number;
      gridY: number;
      rotation: GridRotation;
      buyMissingParts: boolean;
      copyInferenceAssignments?: boolean;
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
      type: 'MOVE_OBJECT';
      facilityId: FacilityId;
      itemId: string;
      gridX: number;
      gridY: number;
      rotation?: GridRotation;
    }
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
  | { type: 'DISCARD_MODEL'; modelId: string }
  | { type: 'ACCEPT_CONTRACT'; offerId: string; modelId: string }
  | { type: 'REASSIGN_CONTRACT_MODEL'; contractId: string; modelId: string }
  | { type: 'TAKE_LOAN'; offerId: string }
  | { type: 'REPAY_LOAN_EARLY'; loanId: string }
  | { type: 'SET_TUTORIAL_COMPLETED'; completed: boolean }
  | { type: 'SET_COMPANY_NAME'; name: string }
  | { type: 'SET_LOCALE'; locale: GameLocale }
  | { type: 'MARK_NOTIFICATION_READ'; notificationId: string }
  | { type: 'MARK_ALL_NOTIFICATIONS_READ' }
  | { type: 'CLEAR_NOTIFICATIONS' }
  | {
      type: 'MOVE_SERVER_TO_RACK';
      serverId: string;
      targetFacilityId: FacilityId;
      targetRackId: string;
      autoPlaceOnFloor?: boolean;
    }
  | { type: 'DISASSEMBLE_SERVER'; serverId: string }
  | {
      type: 'HIRE_EMPLOYEE';
      candidateId: string;
      assignedFacilityId?: FacilityId;
    }
  | { type: 'FIRE_EMPLOYEE'; employeeId: string }
  | { type: 'REFRESH_CANDIDATES' }
  | { type: 'GIVE_EMPLOYEE_BONUS'; employeeId: string; amountEur?: number }
  | { type: 'RAISE_EMPLOYEE_SALARY'; employeeId: string }
  | { type: 'TRAIN_EMPLOYEE'; employeeId: string }
  | {
      type: 'ASSIGN_EMPLOYEE_FACILITY';
      employeeId: string;
      facilityId: FacilityId;
    }
  | {
      type: 'ASSIGN_EMPLOYEE_PROJECT';
      employeeId: string;
      projectId: string | null;
    }
  | { type: 'START_RESEARCH'; nodeId: string }
  | { type: 'CANCEL_RESEARCH'; nodeId: string }
  | {
      type: 'GENERATE_SYNTHETIC_DATASET';
      name?: string;
      specialty?: AISpecialty;
    }
  | { type: 'RESOLVE_EVENT'; eventId: string; choiceId: string }
  | { type: 'DISMISS_EVENT_MODAL' }
  | { type: 'SET_EVENTS_ENABLED'; enabled: boolean }
  | {
      type: 'SET_AUTOMATION_SETTINGS';
      settings: Partial<
        Pick<
          AutomationSettings,
          'autoRepairEnabled' | 'autoMaintainThreshold' | 'dailyAutoBudgetEur'
        >
      >;
    }
  | {
      type: 'ENQUEUE_AUTO_BUILD';
      templateId: string;
      facilityId: FacilityId;
      targetRackId: string;
      quantity: number;
      buyMissingParts?: boolean;
    }
  | { type: 'CANCEL_AUTO_BUILD'; orderId: string };

export interface ActionResult {
  state: GameState;
  ok: boolean;
  errorCode?: string;
  errorParams?: Record<string, string | number>;
}
