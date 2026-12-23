import { getApiPricingTier, getModelSizeConfig } from '@/data/clients';
import { getDatasetById } from '@/data/datasets';
import { buildClusterGroups } from './cluster';
import { PHASE_RANGES, SIM_CONSTANTS } from './contracts';
import type { TrainingEngine } from './contracts';
import { clamp, pushNotification, roundTo } from './notifications';
import { buildSyntheticDatasetDef, getResearchModifiers, hasResearch, isSyntheticDatasetId } from './research';
import { getAiTrainingSpeedBonus, getDataScientistQualityBonus, getResearcherQualityBonus } from './staff';
import type {
  AIModelProject,
  AIModelSize,
  AISpecialty,
  AITrainingPhase,
  ActionResult,
  ApiPriceTier,
  DatasetDefinition,
  GameState,
  QualityBreakdown,
  ServerInstance,
  TrainingLogEntry,
} from './types';

const SIZE_EFFICIENCY_MOD: Record<AIModelSize, number> = {
  '1B': 6,
  '3B': 2,
  '7B': -2,
  '13B': -5,
  '30B': -8,
  '70B': -12,
  '120B': -16,
};

export type TrainingSoftWarningCode =
  | 'lowNicForMultiNode'
  | 'lowStorageForDataset'
  | 'ramBelowHalfVram';

export interface TrainingEfficiencyBreakdown {
  nicAllReduceFactor: number;
  nvmeStagingFactor: number;
  hostRamFactor: number;
  combinedFactor: number;
  minNetworkGbps: number;
  totalStorageTb: number;
  datasetSizeTb: number;
  serverCount: number;
  warnings: TrainingSoftWarningCode[];
}

function readStateSyntheticDatasets(state: GameState): DatasetDefinition[] {
  const extra = (state as GameState & { syntheticDatasets?: DatasetDefinition[] }).syntheticDatasets;
  return Array.isArray(extra) ? extra : [];
}

export function resolveTrainingDataset(
  state: GameState,
  datasetId: string,
): DatasetDefinition | undefined {
  const fromState = readStateSyntheticDatasets(state).find((dataset) => dataset.id === datasetId);
  if (fromState) return fromState;
  const staticDef = getDatasetById(datasetId);
  if (staticDef) return staticDef;
  if (isSyntheticDatasetId(datasetId)) {
    return buildSyntheticDatasetDef(datasetId);
  }
  return undefined;
}

function nicAllReduceFactor(serverCount: number, minNetworkGbps: number): number {
  if (serverCount <= 1) return 1;
  if (minNetworkGbps < 10) return 0.78;
  if (minNetworkGbps < 100) return serverCount > 3 ? 0.9 : 1;
  if (minNetworkGbps < 400) return 0.97;
  if (minNetworkGbps < 800) return 1;
  return 1.05;
}

export function computeTrainingEfficiencyBreakdown(
  _state: GameState,
  servers: ServerInstance[],
  dataset: DatasetDefinition | undefined,
): TrainingEfficiencyBreakdown {
  const operational = servers.filter((server) => server.status !== 'faulted');
  const serverCount = operational.length;
  const minNetworkGbps =
    serverCount > 0 ? Math.min(...operational.map((server) => server.stats.networkGbps)) : 0;
  const totalStorageTb = operational.reduce((acc, server) => acc + server.stats.storageTb, 0);
  const datasetSizeTb = dataset?.sizeTb ?? 0;
  const warnings: TrainingSoftWarningCode[] = [];

  const nicFactor = nicAllReduceFactor(serverCount, minNetworkGbps);
  if (serverCount > 1 && minNetworkGbps < 10) {
    warnings.push('lowNicForMultiNode');
  } else if (serverCount > 3 && minNetworkGbps < 100) {
    warnings.push('lowNicForMultiNode');
  }

  let nvmeStagingFactor = 1;
  if (dataset && totalStorageTb < dataset.sizeTb * 1.5) {
    nvmeStagingFactor = 0.85;
    warnings.push('lowStorageForDataset');
  }

  let hostRamFactor = 1;
  if (operational.some((server) => server.stats.ramGb < server.stats.vramGb * 0.5)) {
    hostRamFactor = 0.92;
    warnings.push('ramBelowHalfVram');
  }

  return {
    nicAllReduceFactor: nicFactor,
    nvmeStagingFactor,
    hostRamFactor,
    combinedFactor: roundTo(nicFactor * nvmeStagingFactor * hostRamFactor, 4),
    minNetworkGbps,
    totalStorageTb: roundTo(totalStorageTb, 2),
    datasetSizeTb,
    serverCount,
    warnings,
  };
}

export function getPhaseForProgress(progressPct: number): AITrainingPhase {
  if (progressPct < PHASE_RANGES.pretraining.endPct) return 'pretraining';
  if (progressPct < PHASE_RANGES.finetuning.endPct) return 'finetuning';
  if (progressPct < PHASE_RANGES.evaluation.endPct) return 'evaluation';
  if (progressPct < PHASE_RANGES.optimization.endPct) return 'optimization';
  return 'publication';
}

export function estimateModelQualityFromDataset(
  size: AIModelSize,
  specialty: AISpecialty,
  dataset: DatasetDefinition | undefined,
): QualityBreakdown {
  const sizeCfg = getModelSizeConfig(size);

  const sizeTb = dataset?.sizeTb ?? 0.2;
  const quality = dataset?.quality ?? 30;
  const specialtyBonus =
    dataset &&
    (dataset.specialtyBonus === 'general' || dataset.specialtyBonus === specialty)
      ? dataset.specialtyBonusPoints
      : 0;

  const rawOverall =
    sizeCfg.archBaseQuality +
    14 * Math.log2(1 + sizeTb) * (quality / 100) +
    specialtyBonus;

  const overall = Math.round(clamp(rawOverall, 25, 96));
  const effMod = SIZE_EFFICIENCY_MOD[size];

  if (specialty === 'coding') {
    return {
      overall,
      reasoning: Math.round(clamp(overall + 1, 20, 98)),
      coding: Math.round(clamp(overall + 6, 20, 98)),
      knowledge: Math.round(clamp(overall - 2, 20, 98)),
      efficiency: Math.round(clamp(overall + 1 + effMod, 20, 98)),
    };
  }

  if (specialty === 'reasoning') {
    return {
      overall,
      reasoning: Math.round(clamp(overall + 6, 20, 98)),
      coding: Math.round(clamp(overall, 20, 98)),
      knowledge: Math.round(clamp(overall + 2, 20, 98)),
      efficiency: Math.round(clamp(overall - 2 + effMod, 20, 98)),
    };
  }

  return {
    overall,
    reasoning: Math.round(clamp(overall - 2, 20, 98)),
    coding: Math.round(clamp(overall - 4, 20, 98)),
    knowledge: Math.round(clamp(overall + 3, 20, 98)),
    efficiency: Math.round(clamp(overall + 2 + effMod, 20, 98)),
  };
}

export function estimateModelQuality(
  size: AIModelSize,
  specialty: AISpecialty,
  datasetId: string,
): QualityBreakdown {
  const dataset =
    getDatasetById(datasetId) ??
    (isSyntheticDatasetId(datasetId) ? buildSyntheticDatasetDef(datasetId) : undefined);
  return estimateModelQualityFromDataset(size, specialty, dataset);
}

export function validateTrainingAssignment(
  state: GameState,
  size: AIModelSize,
  datasetId: string,
  serverIds: string[],
): { ok: boolean; errorCode?: string; totalVramGb: number; totalTflops: number } {
  const sizeCfg = getModelSizeConfig(size);
  if (sizeCfg.requiresResearchId && !hasResearch(state, sizeCfg.requiresResearchId)) {
    return { ok: false, errorCode: 'error.researchLocked', totalVramGb: 0, totalTflops: 0 };
  }

  const dataset = resolveTrainingDataset(state, datasetId);
  if (!dataset || !state.ownedDatasetIds.includes(datasetId)) {
    return { ok: false, errorCode: 'error.datasetNotOwned', totalVramGb: 0, totalTflops: 0 };
  }

  const uniqueIds = Array.from(new Set(serverIds));
  const operationalServers = uniqueIds
    .map((id) => state.servers.find((s) => s.id === id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s && s.status !== 'faulted'));

  if (operationalServers.length === 0) {
    return { ok: false, errorCode: 'error.noServersAssigned', totalVramGb: 0, totalTflops: 0 };
  }

  let totalVramGb = 0;
  let totalTflops = 0;
  for (const server of operationalServers) {
    totalVramGb += server.stats.vramGb;
    totalTflops += server.stats.computeTflops;
  }

  const researchMods = getResearchModifiers(state);
  const effectiveMinVram = Math.ceil(sizeCfg.minVramGb * researchMods.trainingVramMult);
  if (totalVramGb < effectiveMinVram) {
    return {
      ok: false,
      errorCode: 'error.insufficientVram',
      totalVramGb,
      totalTflops: roundTo(totalTflops, 1),
    };
  }

  return {
    ok: true,
    totalVramGb,
    totalTflops: roundTo(totalTflops, 1),
  };
}

export function startTraining(
  state: GameState,
  name: string,
  size: AIModelSize,
  specialty: AISpecialty,
  datasetId: string,
  serverIds: string[],
): ActionResult {
  const sizeCfg = getModelSizeConfig(size);
  const researchMods = getResearchModifiers(state);
  const validation = validateTrainingAssignment(state, size, datasetId, serverIds);
  if (!validation.ok) {
    const effectiveMinVram = Math.ceil(sizeCfg.minVramGb * researchMods.trainingVramMult);
    return {
      state,
      ok: false,
      errorCode: validation.errorCode ?? 'error.noServersAssigned',
      errorParams:
        validation.errorCode === 'error.insufficientVram'
          ? { required: effectiveMinVram, actual: validation.totalVramGb }
          : undefined,
    };
  }

  if (state.economy.balanceEur < sizeCfg.setupCostEur) {
    return { state, ok: false, errorCode: 'error.insufficientFunds' };
  }

  const trimmedName = name.trim() || `Model-${state.nextIds.model}`;
  const modelId = `model_${state.nextIds.model}`;
  const assignedIds = Array.from(new Set(serverIds)).filter((id) =>
    state.servers.some((s) => s.id === id && s.status !== 'faulted'),
  );
  const assignedSet = new Set(assignedIds);

  const dataset = resolveTrainingDataset(state, datasetId);

  const baseQuality = estimateModelQualityFromDataset(size, specialty, dataset);
  const staffQualityBonus =
    getResearcherQualityBonus(state) + getDataScientistQualityBonus(state) * 100;
  const totalBonus = Math.round(
    researchMods.modelBaseQualityBonus +
      staffQualityBonus * 0.25 +
      (researchMods.datasetQualityMult > 1
        ? (researchMods.datasetQualityMult - 1) * 40
        : 0),
  );
  const estimatedQuality: QualityBreakdown =
    totalBonus > 0
      ? {
          overall: Math.round(clamp(baseQuality.overall + totalBonus, 25, 96)),
          reasoning: Math.round(clamp(baseQuality.reasoning + totalBonus, 20, 98)),
          coding: Math.round(clamp(baseQuality.coding + totalBonus, 20, 98)),
          knowledge: Math.round(clamp(baseQuality.knowledge + totalBonus, 20, 98)),
          efficiency: Math.round(clamp(baseQuality.efficiency + Math.round(totalBonus * 0.5), 20, 98)),
        }
      : baseQuality;
  const standardTier = getApiPricingTier('standard');

  const initialLog: TrainingLogEntry = {
    id: `log_${state.nextIds.log}`,
    day: state.clock.day,
    tickInDay: state.clock.tickInDay,
    phase: 'pretraining',
    code: 'log.trainingStarted',
    params: {
      name: trimmedName,
      size,
      dataset: datasetId,
      ...(dataset?.nameKey ? { datasetKey: dataset.nameKey } : {}),
    },
  };

  const newModel: AIModelProject = {
    id: modelId,
    name: trimmedName,
    size,
    specialty,
    datasetId,
    status: 'training',
    phase: 'pretraining',
    progressPct: 0,
    workCompletedTflopsH: 0,
    requiredWorkTflopsH: sizeCfg.requiredWorkTflopsH,
    lastLogProgressPct: 0,
    estimatedQuality,
    finalQuality: null,
    priceTier: standardTier.id,
    pricePerMillionTokensEur: standardTier.pricePerMillionTokensEur,
    assignedTrainingServerIds: assignedIds,
    assignedInferenceServerIds: [],
    inferenceCapacityUnits: 0,
    inferenceDemandUnits: 0,
    inferenceUtilization: 0,
    slaRatio: 1,
    organicDailyRevenueEur: 0,
    logs: [initialLog],
    createdAtDay: state.clock.day,
    completedAtDay: null,
    publishedAtDay: null,
  };

  // Reassign chosen servers cleanly and detach them from any previous model lists.
  const nextModels = state.models.map((m) => ({
    ...m,
    assignedTrainingServerIds: m.assignedTrainingServerIds.filter((id) => !assignedSet.has(id)),
    assignedInferenceServerIds: m.assignedInferenceServerIds.filter((id) => !assignedSet.has(id)),
  }));

  const nextServers = state.servers.map((s) =>
    assignedSet.has(s.id)
      ? {
          ...s,
          workload: 'training' as const,
          assignedProjectId: modelId,
          inferenceAssignments: [],
        }
      : s,
  );

  const nextState: GameState = {
    ...state,
    models: [...nextModels, newModel],
    servers: nextServers,
    economy: {
      ...state.economy,
      balanceEur: roundTo(state.economy.balanceEur - sizeCfg.setupCostEur, 2),
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        capexEur: roundTo(state.economy.dayAccumulator.capexEur + sizeCfg.setupCostEur, 2),
      },
      lifetimeExpensesEur: roundTo(state.economy.lifetimeExpensesEur + sizeCfg.setupCostEur, 2),
    },
    nextIds: {
      ...state.nextIds,
      model: state.nextIds.model + 1,
      log: state.nextIds.log + 1,
    },
  };

  return { state: nextState, ok: true };
}

function getAssignedTrainingServers(state: GameState, modelId: string): ServerInstance[] {
  return state.servers.filter(
    (server) => server.workload === 'training' && server.assignedProjectId === modelId,
  );
}

function getWorkPerTickForModel(state: GameState, modelId: string): number {
  const groups = buildClusterGroups(state);
  const researchMods = getResearchModifiers(state);
  const aiStaffBonus = getAiTrainingSpeedBonus(state, modelId);
  const model = state.models.find((m) => m.id === modelId);
  const dataset = model ? resolveTrainingDataset(state, model.datasetId) : undefined;
  const efficiency = computeTrainingEfficiencyBreakdown(
    state,
    getAssignedTrainingServers(state, modelId),
    dataset,
  );
  let workPerTick = 0;
  let activeServers = 0;

  for (const group of groups) {
    if (group.workload !== 'training' || group.assignedProjectId !== modelId) continue;
    if (group.activeCount <= 0) continue;

    activeServers += group.activeCount;
    const telemetry = state.facilities[group.facilityId].telemetry;
    const effectiveReadGbps = group.avgStorageReadGbps * researchMods.ioSpeedMult;
    const ioFactor = clamp(0.85 + 0.05 * effectiveReadGbps, 0.75, 1.15);
    const effectiveTflops =
      group.totalComputeTflops * telemetry.throttleFactor * telemetry.powerCapFactor;
    workPerTick += effectiveTflops * (1 / SIM_CONSTANTS.TICKS_PER_HOUR) * ioFactor;
  }

  const multiServerMult = activeServers > 1 ? researchMods.multiServerTrainingSpeedMult : 1;
  return (
    workPerTick *
    researchMods.trainingSpeedMult *
    multiServerMult *
    (1 + aiStaffBonus) *
    efficiency.combinedFactor
  );
}

export function getActiveTrainingEtaTicks(state: GameState, model: AIModelProject): number | null {
  if (model.status !== 'training') return null;
  const workPerTick = getWorkPerTickForModel(state, model.id);
  if (workPerTick <= 0) return null;
  const remaining = Math.max(0, model.requiredWorkTflopsH - model.workCompletedTflopsH);
  return Math.ceil(remaining / workPerTick);
}

export function stepTraining(state: GameState): GameState {
  if (!state.models.some((m) => m.status === 'training')) {
    return state;
  }

  let nextLogId = state.nextIds.log;
  const notificationsToAdd: Array<{ name: string; quality: number }> = [];
  const completedModelIds = new Set<string>();

  const nextModels = state.models.map((model) => {
    if (model.status !== 'training') return model;

    const deltaWork = getWorkPerTickForModel(state, model.id);
    if (deltaWork <= 0) return model;

    const workCompletedTflopsH = Math.min(
      model.requiredWorkTflopsH,
      roundTo(model.workCompletedTflopsH + deltaWork, 4),
    );
    const progressPct = Math.min(
      100,
      roundTo((workCompletedTflopsH / model.requiredWorkTflopsH) * 100, 3),
    );
    const nextPhase = getPhaseForProgress(progressPct);

    const newLogs: TrainingLogEntry[] = [];
    const appendLog = (
      phase: AITrainingPhase,
      code: string,
      params?: Record<string, string | number>,
    ) => {
      newLogs.push({
        id: `log_${nextLogId}`,
        day: state.clock.day,
        tickInDay: state.clock.tickInDay,
        phase,
        code,
        params,
      });
      nextLogId += 1;
    };

    if (nextPhase !== model.phase) {
      appendLog(nextPhase, 'log.phaseChanged', { phase: nextPhase });
    }

    let lastLogProgressPct = model.lastLogProgressPct;
    while (progressPct - lastLogProgressPct >= SIM_CONSTANTS.TRAINING_LOG_STEP_PCT) {
      lastLogProgressPct = roundTo(lastLogProgressPct + SIM_CONSTANTS.TRAINING_LOG_STEP_PCT, 2);
      const epoch = Math.max(1, Math.min(40, Math.round((lastLogProgressPct / 100) * 40)));
      const lossFrom = (3.4 * Math.exp(-0.045 * (epoch - 1)) + 0.45).toFixed(3);
      const lossTo = (3.4 * Math.exp(-0.045 * epoch) + 0.45).toFixed(3);
      appendLog(getPhaseForProgress(lastLogProgressPct), 'log.epochProgress', {
        epoch,
        total: 40,
        lossFrom,
        lossTo,
      });

      const roundedPct = Math.round(lastLogProgressPct);
      if (roundedPct > 0 && roundedPct < 100 && roundedPct % 20 === 0) {
        appendLog(getPhaseForProgress(lastLogProgressPct), 'log.checkpointSaved', {
          pct: roundedPct,
        });
      }
    }

    const isDone = progressPct >= 100;
    if (isDone) {
      completedModelIds.add(model.id);
      const finalQuality = { ...model.estimatedQuality };
      appendLog('publication', 'log.trainingCompleted', { quality: finalQuality.overall });
      notificationsToAdd.push({ name: model.name, quality: finalQuality.overall });

      const logs = [...model.logs, ...newLogs].slice(-SIM_CONSTANTS.MAX_LOG_ENTRIES_PER_MODEL);
      return {
        ...model,
        status: 'ready' as const,
        phase: 'publication' as const,
        progressPct: 100,
        workCompletedTflopsH: model.requiredWorkTflopsH,
        lastLogProgressPct: 100,
        finalQuality,
        assignedTrainingServerIds: [],
        logs,
        completedAtDay: state.clock.day,
      };
    }

    const logs =
      newLogs.length > 0
        ? [...model.logs, ...newLogs].slice(-SIM_CONSTANTS.MAX_LOG_ENTRIES_PER_MODEL)
        : model.logs;

    return {
      ...model,
      phase: nextPhase,
      progressPct,
      workCompletedTflopsH,
      lastLogProgressPct,
      logs,
    };
  });

  // Free servers once their training job completes so they stop burning 95% power.
  const nextServers =
    completedModelIds.size > 0
      ? state.servers.map((s) =>
          s.workload === 'training' &&
          s.assignedProjectId &&
          completedModelIds.has(s.assignedProjectId)
            ? {
                ...s,
                workload: 'idle' as const,
                assignedProjectId: null,
                inferenceAssignments: [],
              }
            : s,
        )
      : state.servers;

  let nextState: GameState = {
    ...state,
    models: nextModels,
    servers: nextServers,
    nextIds: {
      ...state.nextIds,
      log: nextLogId,
    },
  };

  for (const done of notificationsToAdd) {
    nextState = pushNotification(nextState, {
      severity: 'success',
      type: 'training',
      code: 'notif.trainingDone',
      params: { name: done.name, quality: done.quality },
    });
  }

  return nextState;
}

export function publishModel(
  state: GameState,
  modelId: string,
  priceTier: ApiPriceTier,
): ActionResult {
  const model = state.models.find((m) => m.id === modelId);
  if (!model || model.status !== 'ready') {
    return { state, ok: false, errorCode: 'error.modelNotReady' };
  }

  const tierCfg = getApiPricingTier(priceTier);
  const logEntry: TrainingLogEntry = {
    id: `log_${state.nextIds.log}`,
    day: state.clock.day,
    tickInDay: state.clock.tickInDay,
    phase: 'publication',
    code: 'log.modelPublished',
    params: { tier: priceTier },
  };

  let nextState: GameState = {
    ...state,
    models: state.models.map((m) =>
      m.id === modelId
        ? {
            ...m,
            status: 'published' as const,
            priceTier,
            pricePerMillionTokensEur: tierCfg.pricePerMillionTokensEur,
            publishedAtDay: state.clock.day,
            logs: [...m.logs, logEntry].slice(-SIM_CONSTANTS.MAX_LOG_ENTRIES_PER_MODEL),
          }
        : m,
    ),
    nextIds: {
      ...state.nextIds,
      log: state.nextIds.log + 1,
    },
    flags: {
      ...state.flags,
      firstModelPublished: true,
    },
  };

  nextState = pushNotification(nextState, {
    severity: 'success',
    type: 'inference',
    code: 'notif.modelPublished',
    params: { name: model.name },
  });

  return { state: nextState, ok: true };
}

export function discardModel(state: GameState, modelId: string): ActionResult {
  const model = state.models.find((m) => m.id === modelId);
  if (!model) {
    return { state, ok: false, errorCode: 'error.modelNotFound' };
  }

  const activeContract = state.activeContracts.find((c) => c.assignedModelId === modelId);
  if (activeContract) {
    return {
      state,
      ok: false,
      errorCode: 'error.modelInUseByContract',
      errorParams: { client: activeContract.clientName },
    };
  }

  const nextModels = state.models.filter((m) => m.id !== modelId);
  const nextServers = state.servers.map((s) => {
    const remainingAssignments = (s.inferenceAssignments ?? []).filter((a) => a.modelId !== modelId);
    const hostedAsPrimary = s.assignedProjectId === modelId;
    if (!hostedAsPrimary && remainingAssignments.length === (s.inferenceAssignments ?? []).length) {
      return s;
    }
    if (s.workload === 'inference' && remainingAssignments.length > 0) {
      return {
        ...s,
        inferenceAssignments: remainingAssignments,
        assignedProjectId: remainingAssignments[0]?.modelId ?? null,
      };
    }
    if (hostedAsPrimary || remainingAssignments.length !== (s.inferenceAssignments ?? []).length) {
      return {
        ...s,
        workload: 'idle' as const,
        assignedProjectId: null,
        inferenceAssignments: [],
      };
    }
    return s;
  });
  const nextEmployees = state.employees.map((e) =>
    e.assignedProjectId === modelId
      ? { ...e, assignedProjectId: null }
      : e,
  );

  let nextState: GameState = {
    ...state,
    models: nextModels,
    servers: nextServers,
    employees: nextEmployees,
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'training',
    code: 'notif.modelDiscarded',
    params: { name: model.name },
  });

  return { state: nextState, ok: true };
}

export const trainingEngine: TrainingEngine = {
  getPhaseForProgress,
  estimateModelQuality,
  validateTrainingAssignment,
  stepTraining,
  getActiveTrainingEtaTicks,
};
