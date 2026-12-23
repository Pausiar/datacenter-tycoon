import type {
  ActiveContract,
  AIModelProject,
  AIModelSize,
  AISpecialty,
  AITrainingPhase,
  ActionResult,
  ClusterGroup,
  CompatibilityResult,
  ContractHealthDiagnostic,
  FacilityId,
  FacilityTelemetry,
  GameAction,
  GameState,
  GridRotation,
  PlaceableObjectType,
  QualityBreakdown,
  ServerBuildSpec,
} from './types';

export const SIM_SCHEMA_VERSION = 4;

export const SIM_CONSTANTS = {
  TICKS_PER_HOUR: 6,
  TICKS_PER_DAY: 144,
  DAYS_PER_MONTH: 30,
  MINUTES_PER_TICK: 10,
  STARTING_DAY_TICK: 48, // 08:00
  STARTING_CASH_EUR: 25000,
  PSU_TIGHT_MARGIN_RATIO: 1.15,
  COOLING_NOMINAL_AMBIENT_C: 24,
  COOLING_HEAT_DELTA_MULTIPLIER: 52,
  COOLING_WARN_TEMP_C: 80,
  COOLING_MAX_TEMP_C: 95,
  THERMAL_THROTTLE_START_C: 28,
  THERMAL_THROTTLE_CRITICAL_C: 38,
  THERMAL_CONVERGENCE_ALPHA: 0.12,
  REPAIR_COST_RATIO: 0.12,
  PREVENTIVE_MAINTENANCE_COST_RATIO: 0.05,
  ELECTRICITY_RATE_EUR_PER_KWH: 0.18,
  MAINTENANCE_DAILY_RATE: 0.0008,
  HARDWARE_RESALE_FACTOR: 0.6,
  BANKRUPTCY_WARNING_THRESHOLD_EUR: -5000,
  MAX_FINANCE_HISTORY_DAYS: 60,
  MAX_MARKET_HISTORY_DAYS: 60,
  MAX_NOTIFICATIONS: 80,
  MAX_LOG_ENTRIES_PER_MODEL: 120,
  SOFTMAX_TEMPERATURE: 9,
  SLA_PENALTY_THRESHOLD: 0.85,
  SLA_PENALTY_RATE: 0.25,
  CONTRACT_GRACE_DAYS: 2,
  DEFAULT_CONTRACT_MAX_STRIKES: 5,
  WEAR_RATE_NORMAL_PER_TICK: 0.0018,
  WEAR_RATE_MILD_HOT_PER_TICK: 0.0065,
  WEAR_RATE_CRITICAL_HOT_PER_TICK: 0.022,
  WEAR_IDLE_MULTIPLIER: 0.2,
  MAX_ACTIVE_LOANS: 2,
  TRAINING_LOG_STEP_PCT: 2.5,
  STARTING_REPUTATION: 25,
  // Etapa 2 defaults
  BASE_DAILY_RP_RATE: 2,
  CANDIDATE_POOL_MIN: 6,
  CANDIDATE_POOL_MAX: 8,
  CANDIDATE_REFRESH_DAYS: 7,
  CANDIDATE_REFRESH_FEE_EUR: 500,
  HIRING_FEE_RATIO: 0.25,
  SEVERANCE_PAY_RATIO: 0.5,
  TRAINING_COURSE_COST_EUR: 1500,
  TRAINING_COURSE_DAYS: 5,
  DEFAULT_BONUS_EUR: 1000,
  EVENTS_GRACE_PERIOD_DAYS: 5,
  EVENTS_CHECK_INTERVAL_MIN_DAYS: 5,
  EVENTS_CHECK_INTERVAL_MAX_DAYS: 8,
  EVENTS_MAX_ACTIVE: 2,
  EVENTS_MAX_HISTORY: 40,
  DEFAULT_AUTO_MAINTAIN_THRESHOLD: 65,
  DEFAULT_DAILY_AUTO_BUDGET_EUR: 5000,
  TECH_AUTO_REPAIR_DISCOUNT: 0.35,
} as const;

export const PHASE_RANGES: Record<AITrainingPhase, { startPct: number; endPct: number }> = {
  pretraining: { startPct: 0, endPct: 50 },
  finetuning: { startPct: 50, endPct: 70 },
  evaluation: { startPct: 70, endPct: 80 },
  optimization: { startPct: 80, endPct: 90 },
  publication: { startPct: 90, endPct: 100 },
};

export interface CompatibilityEngine {
  evaluateServerBuild(spec: ServerBuildSpec): CompatibilityResult;
}

export interface GridPlacementCheck {
  ok: boolean;
  reasonCode?: string;
}

export interface GridEngine {
  canPlaceObject(
    state: GameState,
    facilityId: FacilityId,
    objectType: PlaceableObjectType,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ): GridPlacementCheck;
  placeObject(
    state: GameState,
    facilityId: FacilityId,
    objectType: PlaceableObjectType,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ): ActionResult;
  removeObject(state: GameState, facilityId: FacilityId, itemId: string): ActionResult;
  rotateObject(
    state: GameState,
    facilityId: FacilityId,
    itemId: string,
    rotation: GridRotation,
  ): ActionResult;
  canMoveObject?(
    state: GameState,
    facilityId: FacilityId,
    itemId: string,
    gridX: number,
    gridY: number,
    rotation?: GridRotation,
  ): GridPlacementCheck;
}

export interface ClusterEngine {
  buildClusterGroups(state: GameState, facilityId?: FacilityId): ClusterGroup[];
  getRackUsedUnits(state: GameState, rackId: string): number;
  getServerRackUnits(spec: ServerBuildSpec): number;
}

export interface PhysicsEngine {
  stepFacilityPhysics(state: GameState, facilityId: FacilityId): {
    telemetry: FacilityTelemetry;
    state: GameState;
  };
  calculateThrottleAndWear(temperatureC: number): {
    throttleFactor: number;
    wearRatePerTick: number;
  };
}

export interface TrainingEngine {
  getPhaseForProgress(progressPct: number): AITrainingPhase;
  estimateModelQuality(
    size: AIModelSize,
    specialty: AISpecialty,
    datasetId: string,
  ): QualityBreakdown;
  validateTrainingAssignment(
    state: GameState,
    size: AIModelSize,
    datasetId: string,
    serverIds: string[],
  ): { ok: boolean; errorCode?: string; totalVramGb: number; totalTflops: number };
  stepTraining(state: GameState): GameState;
  getActiveTrainingEtaTicks(state: GameState, model: AIModelProject): number | null;
}

export interface InferenceEngine {
  stepInference(state: GameState): GameState;
  settleDailyContracts(state: GameState): GameState;
  evaluateContractHealth?(state: GameState, contract: ActiveContract): ContractHealthDiagnostic;
}

export interface EconomyEngine {
  accumulateTickElectricity(state: GameState): GameState;
  closeDayEconomy(state: GameState): GameState;
  closeMonthEconomy(state: GameState): GameState;
}

export interface RivalsEngine {
  recalculateMarketShares(state: GameState): GameState;
  stepRivalsDaily(state: GameState): GameState;
}

export interface StaffEngine {
  generateCandidatePool(state: GameState, count?: number): GameState;
  stepStaffDaily(state: GameState): GameState;
  stepStaffAutomation(state: GameState): GameState;
}

export interface ResearchEngine {
  hasResearch(state: GameState, nodeId: string): boolean;
  getMaxParallelResearchSlots(state: GameState): number;
  stepResearch(state: GameState): GameState;
}

export interface EventsEngine {
  stepEventsTick(state: GameState): GameState;
  stepEventsDaily(state: GameState): GameState;
  resolveEvent(state: GameState, eventId: string, choiceId: string): ActionResult;
}

export interface SimEngineApi {
  stepTick(state: GameState): GameState;
  stepTicks(state: GameState, count: number): GameState;
  applyAction(state: GameState, action: GameAction): ActionResult;
}
