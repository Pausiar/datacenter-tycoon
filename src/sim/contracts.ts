import type {
  AIModelProject,
  AIModelSize,
  AISpecialty,
  AITrainingPhase,
  ActionResult,
  ClusterGroup,
  CompatibilityResult,
  FacilityId,
  FacilityTelemetry,
  GameAction,
  GameState,
  GridRotation,
  PlaceableObjectType,
  QualityBreakdown,
  ServerBuildSpec,
} from './types';

export const SIM_SCHEMA_VERSION = 1;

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
  SLA_PENALTY_THRESHOLD: 0.9,
  SLA_PENALTY_RATE: 0.25,
  TRAINING_LOG_STEP_PCT: 2.5,
  STARTING_REPUTATION: 25,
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

export interface SimEngineApi {
  stepTick(state: GameState): GameState;
  stepTicks(state: GameState, count: number): GameState;
  applyAction(state: GameState, action: GameAction): ActionResult;
}
