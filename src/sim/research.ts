import { getDatasetById } from '@/data/datasets';
import { RESEARCH_NODES, getResearchNodeById } from '@/data/research';
import { SIM_CONSTANTS } from './contracts';
import type { ResearchEngine } from './contracts';
import { clamp, pushNotification, roundTo } from './notifications';
import type {
  AIModelSize,
  AISpecialty,
  ActionResult,
  ActiveResearchProject,
  DatasetDefinition,
  GameState,
  PlaceableObjectType,
} from './types';

export const RESEARCH_CANCEL_REFUND_RATIO = 0.5;
export const SYNTHETIC_DATASET_REQUIRED_RESEARCH_ID = 'data_synthetic_gen';
export const SYNTHETIC_DATASET_COST_EUR = 2000;
export const SYNTHETIC_DATASET_BASE_QUALITY = 88;
export const SYNTHETIC_DATASET_SIZE_TB = 1.8;

export interface ResearchModifiers {
  unlockedComponentIds: string[];
  unlockedObjectIds: string[];
  unlockedModelSizes: string[];
  unlockedActions: string[];
  maxContractTier: number;
  idlePowerMult: number;
  ioSpeedMult: number;
  trainingVramMult: number;
  trainingSpeedMult: number;
  modelBaseQualityBonus: number;
  inferenceEfficiencyMult: number;
  pueBonus: number;
  hvacCapacityMult: number;
  electricityRateMult: number;
  thermalThrottleThresholdBonusC: number;
  multiServerTrainingSpeedMult: number;
  datasetQualityMult: number;
  bulkComponentDiscount: number;
  wearRateMult: number;
  cyberAttackMitigation: number;
  parallelResearchSlots: number;
  inferenceVramMult: number;
  multiModelOverheadMult: number;
  unlockedDatasets: string[];
  syntheticDatasetUnlocked: boolean;
  batchAssemblyUnlocked: boolean;
  cyberSocUnlocked: boolean;
}

export interface GenerateSyntheticDatasetParams {
  name?: string;
  specialty?: AISpecialty;
  datasetId?: string;
}

export interface SyntheticDatasetResult extends ActionResult {
  dataset?: DatasetDefinition;
}

export function getUnlockedResearchIds(state: GameState): readonly string[] {
  return state.research.unlockedNodeIds;
}

export function hasResearch(state: GameState, nodeId: string): boolean {
  return state.research.unlockedNodeIds.includes(nodeId);
}

export function getResearchModifiers(state: GameState): ResearchModifiers {
  const unlockedComponentIds: string[] = [];
  const unlockedObjectIds: string[] = [];
  const unlockedModelSizes: string[] = [];
  const unlockedActions: string[] = [];
  const unlockedDatasets: string[] = [];
  let maxContractTier = 3;
  let idlePowerMult = 1;
  let ioSpeedMult = 1;
  let trainingVramMult = 1;
  let trainingSpeedMult = 1;
  let modelBaseQualityBonus = 0;
  let inferenceEfficiencyMult = 1;
  let pueBonus = 0;
  let hvacCapacityMult = 1;
  let electricityRateMult = 1;
  let thermalThrottleThresholdBonusC = 0;
  let multiServerTrainingSpeedMult = 1;
  let datasetQualityMult = 1;
  let bulkComponentDiscount = 0;
  let wearRateMult = 1;
  let cyberAttackMitigation = 0;
  let parallelResearchSlots = 1;
  let inferenceVramMult = 1;
  let multiModelOverheadMult = 1;

  for (const nodeId of state.research.unlockedNodeIds) {
    const node = getResearchNodeById(nodeId);
    if (!node) continue;

    for (const effect of node.effects) {
      switch (effect.kind) {
        case 'unlock_component':
          if (effect.targetId && !unlockedComponentIds.includes(effect.targetId)) {
            unlockedComponentIds.push(effect.targetId);
          }
          break;
        case 'unlock_object':
          if (effect.targetId && !unlockedObjectIds.includes(effect.targetId)) {
            unlockedObjectIds.push(effect.targetId);
          }
          break;
        case 'unlock_model_size':
          if (effect.targetId && !unlockedModelSizes.includes(effect.targetId)) {
            unlockedModelSizes.push(effect.targetId);
          }
          break;
        case 'unlock_action':
          if (effect.targetId && !unlockedActions.includes(effect.targetId)) {
            unlockedActions.push(effect.targetId);
          }
          break;
        case 'unlock_dataset':
          if (effect.targetId && !unlockedDatasets.includes(effect.targetId)) {
            unlockedDatasets.push(effect.targetId);
          }
          break;
        case 'unlock_contract_tier':
          if (typeof effect.value === 'number') {
            maxContractTier = Math.max(maxContractTier, effect.value);
          }
          break;
        case 'idle_power_mult':
          if (typeof effect.value === 'number') {
            idlePowerMult *= effect.value;
          }
          break;
        case 'io_speed_mult':
          if (typeof effect.value === 'number') {
            ioSpeedMult *= effect.value;
          }
          break;
        case 'training_vram_mult':
          if (typeof effect.value === 'number') {
            trainingVramMult *= effect.value;
          }
          break;
        case 'inference_vram_mult':
          if (typeof effect.value === 'number') {
            inferenceVramMult *= effect.value;
          }
          break;
        case 'multi_model_overhead_mult':
          if (typeof effect.value === 'number') {
            multiModelOverheadMult *= effect.value;
          }
          break;
        case 'training_speed_mult':
          if (typeof effect.value === 'number') {
            trainingSpeedMult *= effect.value;
          }
          break;
        case 'model_base_quality_bonus':
          if (typeof effect.value === 'number') {
            modelBaseQualityBonus += effect.value;
          }
          break;
        case 'inference_efficiency_mult':
          if (typeof effect.value === 'number') {
            inferenceEfficiencyMult *= effect.value;
          }
          break;
        case 'pue_bonus':
          if (typeof effect.value === 'number') {
            pueBonus += effect.value;
          }
          break;
        case 'hvac_capacity_mult':
          if (typeof effect.value === 'number') {
            hvacCapacityMult *= effect.value;
          }
          break;
        case 'electricity_rate_mult':
          if (typeof effect.value === 'number') {
            electricityRateMult *= effect.value;
          }
          break;
        case 'thermal_throttle_threshold_bonus_c':
          if (typeof effect.value === 'number') {
            thermalThrottleThresholdBonusC += effect.value;
          }
          break;
        case 'multi_server_training_speed_mult':
          if (typeof effect.value === 'number') {
            multiServerTrainingSpeedMult *= effect.value;
          }
          break;
        case 'dataset_quality_mult':
          if (typeof effect.value === 'number') {
            datasetQualityMult *= effect.value;
          }
          break;
        case 'bulk_component_discount':
          if (typeof effect.value === 'number') {
            bulkComponentDiscount = clamp(bulkComponentDiscount + effect.value, 0, 0.5);
          }
          break;
        case 'wear_rate_mult':
          if (typeof effect.value === 'number') {
            wearRateMult *= effect.value;
          }
          break;
        case 'cyber_attack_mitigation':
          if (typeof effect.value === 'number') {
            cyberAttackMitigation = clamp(cyberAttackMitigation + effect.value, 0, 0.95);
          }
          break;
        case 'parallel_research_slots':
          if (typeof effect.value === 'number') {
            parallelResearchSlots = Math.max(parallelResearchSlots, Math.floor(effect.value));
          }
          break;
      }
    }
  }

  return {
    unlockedComponentIds,
    unlockedObjectIds,
    unlockedModelSizes,
    unlockedActions,
    maxContractTier,
    idlePowerMult: roundTo(idlePowerMult, 4),
    ioSpeedMult: roundTo(ioSpeedMult, 4),
    trainingVramMult: roundTo(trainingVramMult, 4),
    trainingSpeedMult: roundTo(trainingSpeedMult, 4),
    modelBaseQualityBonus: roundTo(modelBaseQualityBonus, 2),
    inferenceEfficiencyMult: roundTo(inferenceEfficiencyMult, 4),
    pueBonus: roundTo(pueBonus, 4),
    hvacCapacityMult: roundTo(hvacCapacityMult, 4),
    electricityRateMult: roundTo(electricityRateMult, 4),
    thermalThrottleThresholdBonusC: roundTo(thermalThrottleThresholdBonusC, 2),
    multiServerTrainingSpeedMult: roundTo(multiServerTrainingSpeedMult, 4),
    datasetQualityMult: roundTo(datasetQualityMult, 4),
    bulkComponentDiscount: roundTo(bulkComponentDiscount, 4),
    wearRateMult: roundTo(wearRateMult, 4),
    cyberAttackMitigation: roundTo(cyberAttackMitigation, 4),
    parallelResearchSlots,
    inferenceVramMult: roundTo(inferenceVramMult, 4),
    multiModelOverheadMult: roundTo(multiModelOverheadMult, 4),
    unlockedDatasets,
    syntheticDatasetUnlocked: unlockedActions.includes('GENERATE_SYNTHETIC_DATASET'),
    batchAssemblyUnlocked: unlockedActions.includes('ENQUEUE_AUTO_BUILD'),
    cyberSocUnlocked: cyberAttackMitigation > 0,
  };
}

export function getMaxParallelResearchSlots(state: GameState): number {
  return getResearchModifiers(state).parallelResearchSlots;
}

export function isComponentUnlockedByResearch(state: GameState, componentId: string): boolean {
  for (const node of RESEARCH_NODES) {
    if (node.effects.some((e) => e.kind === 'unlock_component' && e.targetId === componentId)) {
      return hasResearch(state, node.id);
    }
  }
  return true;
}

export function isObjectUnlockedByResearch(
  state: GameState,
  objectType: PlaceableObjectType,
): boolean {
  for (const node of RESEARCH_NODES) {
    if (node.effects.some((e) => e.kind === 'unlock_object' && e.targetId === objectType)) {
      return hasResearch(state, node.id);
    }
  }
  return true;
}

export function isModelSizeUnlockedByResearch(state: GameState, size: AIModelSize): boolean {
  for (const node of RESEARCH_NODES) {
    if (node.effects.some((e) => e.kind === 'unlock_model_size' && e.targetId === size)) {
      return hasResearch(state, node.id);
    }
  }
  return true;
}

export function isContractTierUnlockedByResearch(state: GameState, tier: number): boolean {
  return tier <= getResearchModifiers(state).maxContractTier;
}

export function isDatasetUnlockedByResearch(state: GameState, datasetId: string): boolean {
  const dataset = getDatasetById(datasetId);
  if (dataset?.requiresResearchId && !hasResearch(state, dataset.requiresResearchId)) {
    return false;
  }

  for (const node of RESEARCH_NODES) {
    if (node.effects.some((e) => e.kind === 'unlock_dataset' && e.targetId === datasetId)) {
      return hasResearch(state, node.id);
    }
  }
  return true;
}

export function startResearch(state: GameState, nodeId: string): ActionResult {
  const node = getResearchNodeById(nodeId);
  if (!node) {
    return { state, ok: false, errorCode: 'error.invalidResearch' };
  }

  if (hasResearch(state, nodeId)) {
    return { state, ok: false, errorCode: 'error.alreadyResearched' };
  }

  if (state.research.activeProjects.some((p) => p.nodeId === nodeId)) {
    return { state, ok: false, errorCode: 'error.researchInProgress' };
  }

  const missingPrereqs = node.prereqIds.filter((id) => !hasResearch(state, id));
  if (missingPrereqs.length > 0) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchPrereqMissing',
      errorParams: { prereqId: missingPrereqs[0] },
    };
  }

  const maxSlots = getMaxParallelResearchSlots(state);
  if (state.research.activeProjects.length >= maxSlots) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchSlotsFull',
      errorParams: { maxSlots },
    };
  }

  if (state.research.pointsRp < node.costRp) {
    return {
      state,
      ok: false,
      errorCode: 'error.insufficientRp',
      errorParams: {
        required: node.costRp,
        current: roundTo(state.research.pointsRp, 1),
      },
    };
  }

  if (state.economy.balanceEur < node.costEur) {
    return {
      state,
      ok: false,
      errorCode: 'error.insufficientFunds',
      errorParams: {
        required: node.costEur,
        current: roundTo(state.economy.balanceEur, 2),
      },
    };
  }

  const project: ActiveResearchProject = {
    nodeId: node.id,
    startedAtDay: state.clock.day,
    progressDays: 0,
    durationDays: node.durationDays,
  };

  let nextState: GameState = {
    ...state,
    research: {
      ...state.research,
      pointsRp: roundTo(state.research.pointsRp - node.costRp, 2),
      activeProjects: [...state.research.activeProjects, project],
    },
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - node.costEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        researchCostEur: roundTo(state.economy.dayAccumulator.researchCostEur + node.costEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + node.costEur, 2),
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'research',
    code: 'notif.researchStarted',
    params: {
      nodeId: node.id,
      nameKey: node.nameKey,
      days: node.durationDays,
    },
  });

  return { state: nextState, ok: true };
}

export function cancelResearch(state: GameState, nodeId: string): ActionResult {
  const project = state.research.activeProjects.find((p) => p.nodeId === nodeId);
  if (!project) {
    return { state, ok: false, errorCode: 'error.researchNotInProgress' };
  }

  const node = getResearchNodeById(nodeId);
  const refundEur = node ? roundTo(node.costEur * RESEARCH_CANCEL_REFUND_RATIO, 2) : 0;
  const refundRp = node ? roundTo(node.costRp * RESEARCH_CANCEL_REFUND_RATIO, 2) : 0;

  let nextState: GameState = {
    ...state,
    research: {
      ...state.research,
      pointsRp: roundTo(state.research.pointsRp + refundRp, 2),
      activeProjects: state.research.activeProjects.filter((p) => p.nodeId !== nodeId),
    },
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur + refundEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        researchCostEur: roundTo(
          Math.max(0, state.economy.dayAccumulator.researchCostEur - refundEur),
          2,
        ),
      },
      lifetimeExpensesEur: roundTo(
        Math.max(0, state.economy.lifetimeExpensesEur - refundEur),
        2,
      ),
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'research',
    code: 'notif.researchCancelled',
    params: {
      nodeId,
      refundEur: Math.round(refundEur),
      refundRp,
    },
  });

  return { state: nextState, ok: true };
}

function advanceResearchProjects(
  state: GameState,
  deltaDays: number,
  rpGain: number,
  dailyRpRate: number,
  rpDecimals: number,
): GameState {
  const nextUnlocked = [...state.research.unlockedNodeIds];
  const remainingProjects: ActiveResearchProject[] = [];
  const completedNodeIds: string[] = [];

  for (const project of state.research.activeProjects) {
    const nextProgress = project.progressDays + deltaDays;
    if (nextProgress + 1e-9 >= project.durationDays) {
      if (!nextUnlocked.includes(project.nodeId)) {
        nextUnlocked.push(project.nodeId);
      }
      completedNodeIds.push(project.nodeId);
    } else {
      remainingProjects.push({
        ...project,
        progressDays: nextProgress,
      });
    }
  }

  let nextState: GameState = {
    ...state,
    research: {
      ...state.research,
      pointsRp: roundTo(state.research.pointsRp + rpGain, rpDecimals),
      dailyRpRate: roundTo(dailyRpRate, 2),
      unlockedNodeIds: nextUnlocked,
      activeProjects: remainingProjects,
    },
  };

  for (const nodeId of completedNodeIds) {
    const node = getResearchNodeById(nodeId);
    nextState = pushNotification(nextState, {
      severity: 'success',
      type: 'research',
      code: 'notif.researchUnlocked',
      params: {
        nodeId,
        nameKey: node?.nameKey ?? nodeId,
      },
    });
  }

  return nextState;
}

export function stepResearch(state: GameState, dailyRpFromStaff = 0): GameState {
  const staffRp = Number.isFinite(dailyRpFromStaff) ? Math.max(0, dailyRpFromStaff) : 0;
  const dailyRpRate = SIM_CONSTANTS.BASE_DAILY_RP_RATE + staffRp;
  return advanceResearchProjects(state, 1, dailyRpRate, dailyRpRate, 2);
}

export function stepResearchTick(state: GameState): GameState {
  const deltaDays = 1 / SIM_CONSTANTS.TICKS_PER_DAY;
  const dailyRpRate = Math.max(SIM_CONSTANTS.BASE_DAILY_RP_RATE, state.research.dailyRpRate);
  const rpGain = dailyRpRate * deltaDays;
  return advanceResearchProjects(state, deltaDays, rpGain, dailyRpRate, 6);
}

export function isSyntheticDatasetId(id: string): boolean {
  const staticDef = getDatasetById(id);
  if (staticDef) {
    return Boolean(staticDef.isSynthetic);
  }
  return id.startsWith('dataset_synthetic_');
}

export function buildSyntheticDatasetDef(
  datasetId: string,
  specialty: AISpecialty = 'reasoning',
): DatasetDefinition {
  const existing = getDatasetById(datasetId);
  if (existing) {
    return existing;
  }

  return {
    id: datasetId,
    nameKey: `dataset.synthetic.${specialty}.name`,
    descriptionKey: `dataset.synthetic.${specialty}.desc`,
    priceEur: SYNTHETIC_DATASET_COST_EUR,
    sizeTb: SYNTHETIC_DATASET_SIZE_TB,
    quality: SYNTHETIC_DATASET_BASE_QUALITY,
    specialtyBonus: specialty,
    specialtyBonusPoints: 6,
    isSynthetic: true,
    requiresResearchId: SYNTHETIC_DATASET_REQUIRED_RESEARCH_ID,
  };
}

export function generateSyntheticDataset(
  state: GameState,
  params: GenerateSyntheticDatasetParams = {},
): SyntheticDatasetResult {
  const specialty: AISpecialty = params.specialty ?? 'reasoning';
  const staticDataset = params.datasetId ? getDatasetById(params.datasetId) : undefined;

  if (staticDataset && !staticDataset.isSynthetic) {
    return { state, ok: false, errorCode: 'error.invalidDataset' };
  }

  const requiredNodeId =
    staticDataset?.requiresResearchId ?? SYNTHETIC_DATASET_REQUIRED_RESEARCH_ID;

  if (!hasResearch(state, requiredNodeId)) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchRequired',
      errorParams: { nodeId: requiredNodeId },
    };
  }

  const datasetId = params.datasetId ?? `dataset_synthetic_${specialty}`;
  if (state.ownedDatasetIds.includes(datasetId)) {
    return { state, ok: false, errorCode: 'error.alreadyOwned' };
  }

  const dataset = staticDataset ?? buildSyntheticDatasetDef(datasetId, specialty);
  const costEur = dataset.priceEur;

  if (state.economy.balanceEur < costEur) {
    return {
      state,
      ok: false,
      errorCode: 'error.insufficientFunds',
      errorParams: {
        required: costEur,
        current: roundTo(state.economy.balanceEur, 2),
      },
    };
  }

  let nextState: GameState = {
    ...state,
    ownedDatasetIds: [...state.ownedDatasetIds, dataset.id],
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - costEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        researchCostEur: roundTo(state.economy.dayAccumulator.researchCostEur + costEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + costEur, 2),
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'research',
    code: 'notif.syntheticDatasetGenerated',
    params: {
      datasetId: dataset.id,
      name: params.name ?? dataset.nameKey,
      specialty,
    },
  });

  return { state: nextState, ok: true, dataset };
}

export const researchEngine: ResearchEngine = {
  hasResearch,
  getMaxParallelResearchSlots,
  stepResearch,
};
