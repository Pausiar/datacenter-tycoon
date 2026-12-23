import {
  CONTRACT_TEMPLATES,
  ORGANIC_API_PARAMS,
  getApiPricingTier,
  getModelSizeConfig,
} from '@/data/clients';
import { FACILITY_DEFINITIONS, getFacilityDefById } from '@/data/facilities';
import { getModelInferenceVramGb } from './availability';
import { SIM_CONSTANTS } from './contracts';
import type { InferenceEngine } from './contracts';
import { getActiveEventModifiers } from './events';
import type { ActiveEventModifiers } from './events';
import { clamp, pushNotification, roundTo } from './notifications';
import { getResearchModifiers, hasResearch, isContractTierUnlockedByResearch } from './research';
import type { ResearchModifiers } from './research';
import { pickOne } from './rng';
import { getAiInferenceEfficiencyBonus, getSalesOfferPayoutBonus } from './staff';
import type {
  ActionResult,
  ActiveContract,
  AIModelProject,
  AISpecialty,
  ApiPriceTier,
  ContractHealthDiagnostic,
  ContractOffer,
  FacilityId,
  GameState,
  ServerInferenceAssignment,
  ServerInstance,
  ServerWorkload,
} from './types';

/** Plan formula: facility fiber ceiling in served units = connectivityGbps * 18. */
export const FIBER_UNITS_PER_GBPS = 18;
/** Base multi-tenant context-switch overhead before researchMods.multiModelOverheadMult. */
export const MULTI_MODEL_OVERHEAD_BASE = 0.05;

export interface InferenceAssignmentInput {
  modelId: string;
  weightPct: number;
}

export interface ServerInferenceVramValidation {
  ok: boolean;
  requiredVramGb: number;
  availableVramGb: number;
  errorCode?: string;
}

interface ModelInferenceMetrics {
  capacityUnits: number;
  organicDemandUnits: number;
  contractDemandUnits: number;
  totalDemandUnits: number;
  slaRatio: number;
  inferenceUtilization: number;
  organicDailyRevenueEur: number;
  throttledOrOverloaded: boolean;
}

interface ModelCapacitySnapshot {
  capacityUnits: number;
  throttledOrOverloaded: boolean;
  capacityByFacility: Partial<Record<FacilityId, number>>;
}

function readInferenceResearchMults(researchMods: ResearchModifiers): {
  inferenceVramMult: number;
  multiModelOverheadMult: number;
} {
  const extra = researchMods as ResearchModifiers & {
    inferenceVramMult?: number;
    multiModelOverheadMult?: number;
  };
  return {
    inferenceVramMult:
      typeof extra.inferenceVramMult === 'number' && Number.isFinite(extra.inferenceVramMult)
        ? extra.inferenceVramMult
        : 1,
    multiModelOverheadMult:
      typeof extra.multiModelOverheadMult === 'number' &&
      Number.isFinite(extra.multiModelOverheadMult)
        ? extra.multiModelOverheadMult
        : 1,
  };
}

/**
 * Legacy convention for Wave 2 / UI:
 * - workload === 'inference' → assignedProjectId = inferenceAssignments[0]?.modelId ?? null
 * - workload !== 'inference' → inferenceAssignments = []
 */
export function syncServerInferenceLegacyFields(server: ServerInstance): ServerInstance {
  if (server.workload !== 'inference') {
    return {
      ...server,
      assignedProjectId: server.workload === 'training' ? server.assignedProjectId : null,
      inferenceAssignments: [],
    };
  }
  const assignments = server.inferenceAssignments ?? [];
  return {
    ...server,
    inferenceAssignments: assignments,
    assignedProjectId: assignments[0]?.modelId ?? server.assignedProjectId ?? null,
  };
}

export function getServerInferenceAssignments(
  state: GameState,
  server: ServerInstance,
): ServerInferenceAssignment[] {
  if (server.workload !== 'inference') return [];
  if (Array.isArray(server.inferenceAssignments) && server.inferenceAssignments.length > 0) {
    return server.inferenceAssignments;
  }
  if (!server.assignedProjectId) return [];
  const model = state.models.find((m) => m.id === server.assignedProjectId);
  if (!model) return [];
  return [
    {
      modelId: model.id,
      vramGb: getModelInferenceVramGb(state, model.size),
      weightPct: 100,
    },
  ];
}

function normalizeAssignmentWeights(
  assignments: InferenceAssignmentInput[],
): InferenceAssignmentInput[] {
  const cleaned = assignments
    .filter((a) => a.modelId && Number.isFinite(a.weightPct) && a.weightPct > 0)
    .map((a) => ({ modelId: a.modelId, weightPct: a.weightPct }));
  if (cleaned.length === 0) return [];
  const total = cleaned.reduce((acc, a) => acc + a.weightPct, 0);
  if (total <= 0) {
    const equal = roundTo(100 / cleaned.length, 4);
    return cleaned.map((a, idx) => ({
      ...a,
      weightPct: idx === cleaned.length - 1 ? roundTo(100 - equal * (cleaned.length - 1), 4) : equal,
    }));
  }
  const scaled = cleaned.map((a) => ({
    modelId: a.modelId,
    weightPct: roundTo((a.weightPct / total) * 100, 4),
  }));
  const drift = roundTo(100 - scaled.reduce((acc, a) => acc + a.weightPct, 0), 4);
  if (drift !== 0) {
    scaled[scaled.length - 1] = {
      ...scaled[scaled.length - 1],
      weightPct: roundTo(scaled[scaled.length - 1].weightPct + drift, 4),
    };
  }
  return scaled;
}

export function validateServerInferenceAssignments(
  state: GameState,
  server: ServerInstance,
  assignments: Array<InferenceAssignmentInput | ServerInferenceAssignment>,
): ServerInferenceVramValidation {
  const availableVramGb = server.stats.vramGb;
  const uniqueIds = new Set<string>();
  let requiredVramGb = 0;

  for (const assignment of assignments) {
    if (!assignment.modelId || uniqueIds.has(assignment.modelId)) {
      return {
        ok: false,
        requiredVramGb,
        availableVramGb,
        errorCode: 'error.modelNotReady',
      };
    }
    uniqueIds.add(assignment.modelId);
    const model = state.models.find((m) => m.id === assignment.modelId);
    if (!model || model.status !== 'published') {
      return {
        ok: false,
        requiredVramGb,
        availableVramGb,
        errorCode: 'error.modelNotReady',
      };
    }
    requiredVramGb += getModelInferenceVramGb(state, model.size);
  }

  requiredVramGb = roundTo(requiredVramGb, 2);
  if (requiredVramGb > availableVramGb + 1e-9) {
    return {
      ok: false,
      requiredVramGb,
      availableVramGb,
      errorCode: 'error.insufficientVram',
    };
  }

  return { ok: true, requiredVramGb, availableVramGb };
}

function rebuildInferenceServerLists(state: GameState, servers: ServerInstance[]): AIModelProject[] {
  return state.models.map((model) => {
    const inferenceIds = servers
      .filter((server) =>
        getServerInferenceAssignments({ ...state, servers }, server).some(
          (assignment) => assignment.modelId === model.id,
        ),
      )
      .map((server) => server.id);
    return {
      ...model,
      assignedInferenceServerIds: inferenceIds,
    };
  });
}

function applyInferenceAssignmentsToServer(
  state: GameState,
  server: ServerInstance,
  assignments: InferenceAssignmentInput[],
): { server: ServerInstance; error?: ActionResult } {
  const normalized = normalizeAssignmentWeights(assignments);
  if (normalized.length === 0) {
    return {
      server: {
        ...server,
        workload: 'idle',
        assignedProjectId: null,
        inferenceAssignments: [],
      },
    };
  }

  const validation = validateServerInferenceAssignments(state, server, normalized);
  if (!validation.ok) {
    return {
      server,
      error: {
        state,
        ok: false,
        errorCode: validation.errorCode ?? 'error.insufficientVram',
        errorParams:
          validation.errorCode === 'error.insufficientVram'
            ? { required: validation.requiredVramGb, actual: validation.availableVramGb }
            : undefined,
      },
    };
  }

  const resolved: ServerInferenceAssignment[] = normalized.map((assignment) => {
    const model = state.models.find((m) => m.id === assignment.modelId)!;
    return {
      modelId: assignment.modelId,
      vramGb: getModelInferenceVramGb(state, model.size),
      weightPct: assignment.weightPct,
    };
  });

  return {
    server: {
      ...server,
      workload: 'inference',
      assignedProjectId: resolved[0]?.modelId ?? null,
      inferenceAssignments: resolved,
    },
  };
}

export function setServerInferenceAssignments(
  state: GameState,
  serverId: string,
  assignments: InferenceAssignmentInput[],
): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  const applied = applyInferenceAssignmentsToServer(state, server, assignments);
  if (applied.error) return applied.error;

  const nextServers = state.servers.map((s) => (s.id === serverId ? applied.server : s));
  const assignedIds = new Set(
    assignments.map((a) => a.modelId).filter((id) => Boolean(id)),
  );

  const nextModels = state.models.map((m) => {
    const trainingIds = m.assignedTrainingServerIds.filter((id) => id !== serverId);
    const inferenceIds = m.assignedInferenceServerIds.filter((id) => id !== serverId);
    if (applied.server.workload === 'inference' && assignedIds.has(m.id)) {
      inferenceIds.push(serverId);
    }
    return {
      ...m,
      assignedTrainingServerIds: trainingIds,
      assignedInferenceServerIds: inferenceIds,
    };
  });

  return {
    state: {
      ...state,
      servers: nextServers,
      models: nextModels,
    },
    ok: true,
  };
}

export function allocateServerWorkload(
  state: GameState,
  serverId: string,
  workload: ServerWorkload,
  projectId: string | null,
): ActionResult {
  const server = state.servers.find((s) => s.id === serverId);
  if (!server) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  if (workload === 'inference') {
    if (!projectId) {
      return { state, ok: false, errorCode: 'error.modelNotReady' };
    }
    return setServerInferenceAssignments(state, serverId, [{ modelId: projectId, weightPct: 100 }]);
  }

  let normalizedProjectId: string | null = projectId;
  if (workload === 'idle') {
    normalizedProjectId = null;
  } else {
    const model = projectId ? state.models.find((m) => m.id === projectId) : undefined;
    if (!model) {
      return { state, ok: false, errorCode: 'error.modelNotReady' };
    }
    if (workload === 'training' && model.status !== 'training') {
      return { state, ok: false, errorCode: 'error.modelNotReady' };
    }
  }

  const nextServers = state.servers.map((s) =>
    s.id === serverId
      ? {
          ...s,
          workload,
          assignedProjectId: normalizedProjectId,
          inferenceAssignments: [],
        }
      : s,
  );

  const nextModels = state.models.map((m) => {
    const trainingIds = m.assignedTrainingServerIds.filter((id) => id !== serverId);
    const inferenceIds = m.assignedInferenceServerIds.filter((id) => id !== serverId);

    if (m.id === normalizedProjectId && workload === 'training') {
      trainingIds.push(serverId);
    }

    return {
      ...m,
      assignedTrainingServerIds: trainingIds,
      assignedInferenceServerIds: inferenceIds,
    };
  });

  return {
    state: {
      ...state,
      servers: nextServers,
      models: nextModels,
    },
    ok: true,
  };
}

export function batchSetServerWorkload(
  state: GameState,
  serverIds: string[],
  workload: ServerWorkload,
  projectId: string | null,
): ActionResult {
  const uniqueIds = Array.from(new Set(serverIds));
  if (uniqueIds.length === 0) {
    return { state, ok: false, errorCode: 'error.invalidComponent' };
  }

  let nextState = state;
  for (const serverId of uniqueIds) {
    const result = allocateServerWorkload(nextState, serverId, workload, projectId);
    if (!result.ok) {
      return { state, ok: false, errorCode: result.errorCode, errorParams: result.errorParams };
    }
    nextState = result.state;
  }

  return { state: nextState, ok: true };
}

export function getMaxActiveContracts(state: GameState): number {
  let maxBonus = 0;
  for (const def of FACILITY_DEFINITIONS) {
    if (state.facilities[def.id]?.unlocked) {
      maxBonus = Math.max(maxBonus, def.maxContractsBonus);
    }
  }
  return ORGANIC_API_PARAMS.maxActiveContractsBase + maxBonus;
}

function countPublishedBySpecialty(models: AIModelProject[]): Record<AISpecialty, number> {
  const counts: Record<AISpecialty, number> = {
    conversational: 0,
    coding: 0,
    reasoning: 0,
  };
  for (const model of models) {
    if (model.status === 'published') {
      counts[model.specialty] += 1;
    }
  }
  return counts;
}

function computeModelCapacitySnapshot(
  state: GameState,
  model: AIModelProject,
  researchMods: ResearchModifiers,
): ModelCapacitySnapshot {
  const sizeCfg = getModelSizeConfig(model.size);
  const aiEffMult = 1 + getAiInferenceEfficiencyBonus(state, model.id);
  const { multiModelOverheadMult } = readInferenceResearchMults(researchMods);

  let capacityUnits = 0;
  let throttledOrOverloaded = false;
  const capacityByFacility: Partial<Record<FacilityId, number>> = {};

  for (const server of state.servers) {
    if (server.status === 'faulted') continue;
    const assignments = getServerInferenceAssignments(state, server);
    const assignment = assignments.find((a) => a.modelId === model.id);
    if (!assignment) continue;

    const requiredVramGb = assignments.reduce((acc, a) => acc + a.vramGb, 0);
    if (requiredVramGb > server.stats.vramGb + 1e-9) continue;

    const telemetry = state.facilities[server.facilityId].telemetry;
    if (
      telemetry.throttleFactor < 1 ||
      telemetry.powerCapFactor < 1 ||
      telemetry.powerOverloaded
    ) {
      throttledOrOverloaded = true;
    }

    const weight = clamp(assignment.weightPct, 0, 100) / 100;
    const multiModelFactor =
      assignments.length > 1 ? 1 - MULTI_MODEL_OVERHEAD_BASE * multiModelOverheadMult : 1;
    const contributed =
      server.stats.computeTflops *
      weight *
      multiModelFactor *
      telemetry.throttleFactor *
      telemetry.powerCapFactor *
      sizeCfg.inferenceEfficiency *
      researchMods.inferenceEfficiencyMult *
      aiEffMult;

    capacityUnits += contributed;
    capacityByFacility[server.facilityId] =
      (capacityByFacility[server.facilityId] ?? 0) + contributed;
  }

  return { capacityUnits, throttledOrOverloaded, capacityByFacility };
}

function computeModelInferenceMetrics(
  state: GameState,
  model: AIModelProject,
  eventMods: ActiveEventModifiers,
  specialtyCounts: Record<AISpecialty, number>,
  capacity: ModelCapacitySnapshot,
  fiberCapacityFactor: number,
): ModelInferenceMetrics {
  const tierCfg = getApiPricingTier(model.priceTier);
  const sameSpecialtyCount = Math.max(1, specialtyCounts[model.specialty] ?? 1);
  const shareWeightDivisor = Math.sqrt(sameSpecialtyCount);

  const capacityUnits = capacity.capacityUnits * fiberCapacityFactor;
  const qualityOverall = model.finalQuality?.overall ?? model.estimatedQuality.overall;
  const effectiveShare = Math.max(0.5, state.playerMarketSharePct);
  const organicDemandUnits =
    ((effectiveShare * ORGANIC_API_PARAMS.baseDemandPerSharePct) / shareWeightDivisor) *
    tierCfg.demandMultiplier *
    eventMods.apiDemandMult *
    (0.6 + qualityOverall * ORGANIC_API_PARAMS.qualityDemandScale);

  const contractDemandUnits = state.activeContracts
    .filter((c) => c.assignedModelId === model.id)
    .reduce((acc, c) => acc + c.demandUnits, 0);

  const totalDemandUnits = organicDemandUnits + contractDemandUnits;
  const rawSlaRatio =
    totalDemandUnits > 0 ? Math.min(1, capacityUnits / totalDemandUnits) : 1;
  const slaRatio = Math.max(0, rawSlaRatio * (1 - eventMods.ddosSlaPenalty));
  const inferenceUtilization =
    capacityUnits > 0 ? clamp(totalDemandUnits / capacityUnits, 0.2, 1.0) : 0.2;

  const servedOrganicUnits = organicDemandUnits * slaRatio;
  const organicDailyRevenueEur =
    servedOrganicUnits * tierCfg.revenuePerUnitDailyEur * eventMods.revenueMult;

  return {
    capacityUnits,
    organicDemandUnits,
    contractDemandUnits,
    totalDemandUnits,
    slaRatio,
    inferenceUtilization,
    organicDailyRevenueEur,
    throttledOrOverloaded: capacity.throttledOrOverloaded,
  };
}

function computeFacilityFiberFactors(
  state: GameState,
  snapshots: Map<string, ModelCapacitySnapshot>,
  servedByModelId: Map<string, number>,
): {
  factorByFacility: Partial<Record<FacilityId, number>>;
  utilizationByFacility: Partial<Record<FacilityId, number>>;
  throttledByFacility: Partial<Record<FacilityId, boolean>>;
} {
  const servedByFacility: Partial<Record<FacilityId, number>> = {};

  for (const model of state.models) {
    if (model.status !== 'published') continue;
    const snapshot = snapshots.get(model.id);
    if (!snapshot || snapshot.capacityUnits <= 0) continue;
    const served = servedByModelId.get(model.id) ?? 0;
    for (const facId of Object.keys(snapshot.capacityByFacility) as FacilityId[]) {
      const facCap = snapshot.capacityByFacility[facId] ?? 0;
      const share = facCap / snapshot.capacityUnits;
      servedByFacility[facId] = (servedByFacility[facId] ?? 0) + served * share;
    }
  }

  const factorByFacility: Partial<Record<FacilityId, number>> = {};
  const utilizationByFacility: Partial<Record<FacilityId, number>> = {};
  const throttledByFacility: Partial<Record<FacilityId, boolean>> = {};

  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    if (!state.facilities[facId]?.unlocked) {
      factorByFacility[facId] = 1;
      utilizationByFacility[facId] = 0;
      throttledByFacility[facId] = false;
      continue;
    }
    const connectivityGbps = getFacilityDefById(facId).connectivityGbps;
    const ceiling = Math.max(0.001, connectivityGbps * FIBER_UNITS_PER_GBPS);
    const served = servedByFacility[facId] ?? 0;
    const load = served / ceiling;
    utilizationByFacility[facId] = roundTo(load * 100, 2);
    const throttled = load > 1;
    throttledByFacility[facId] = throttled;
    // Soft ceiling: flag overload and apply a gentle efficiency penalty instead of
    // hard-clipping served units to connectivityGbps * 18 (garage T1 contracts stay viable).
    factorByFacility[facId] = throttled ? roundTo(clamp(1 - 0.08 * (load - 1), 0.7, 1), 4) : 1;
  }

  return { factorByFacility, utilizationByFacility, throttledByFacility };
}

function fiberFactorForModel(
  snapshot: ModelCapacitySnapshot,
  factorByFacility: Partial<Record<FacilityId, number>>,
): number {
  if (snapshot.capacityUnits <= 0) return 1;
  let weighted = 0;
  for (const facId of Object.keys(snapshot.capacityByFacility) as FacilityId[]) {
    const facCap = snapshot.capacityByFacility[facId] ?? 0;
    weighted += facCap * (factorByFacility[facId] ?? 1);
  }
  return weighted / snapshot.capacityUnits;
}

function applyFiberTelemetry(
  state: GameState,
  utilizationByFacility: Partial<Record<FacilityId, number>>,
  throttledByFacility: Partial<Record<FacilityId, boolean>>,
): GameState {
  let changed = false;
  const facilities = { ...state.facilities };
  for (const facId of Object.keys(state.facilities) as FacilityId[]) {
    const facility = state.facilities[facId];
    if (!facility) continue;
    const fiberUtilizationPct = utilizationByFacility[facId] ?? 0;
    const fiberThrottled = Boolean(throttledByFacility[facId]);
    if (
      facility.telemetry.fiberUtilizationPct === fiberUtilizationPct &&
      facility.telemetry.fiberThrottled === fiberThrottled
    ) {
      continue;
    }
    changed = true;
    facilities[facId] = {
      ...facility,
      telemetry: {
        ...facility.telemetry,
        fiberUtilizationPct,
        fiberThrottled,
      },
    };
  }
  return changed ? { ...state, facilities } : state;
}

export function setModelPriceTier(
  state: GameState,
  modelId: string,
  priceTier: ApiPriceTier,
): ActionResult {
  const model = state.models.find((m) => m.id === modelId);
  if (!model || model.status !== 'published') {
    return { state, ok: false, errorCode: 'error.modelNotReady' };
  }

  const tierCfg = getApiPricingTier(priceTier);
  return {
    state: {
      ...state,
      models: state.models.map((m) =>
        m.id === modelId
          ? {
              ...m,
              priceTier,
              pricePerMillionTokensEur: tierCfg.pricePerMillionTokensEur,
            }
          : m,
      ),
    },
    ok: true,
  };
}

export function stepInference(state: GameState): GameState {
  const publishedModels = state.models.filter((m) => m.status === 'published');
  if (publishedModels.length === 0) {
    if (state.activeContracts.length === 0) {
      return applyFiberTelemetry(
        state,
        Object.fromEntries(
          (Object.keys(state.facilities) as FacilityId[]).map((id) => [id, 0]),
        ) as Partial<Record<FacilityId, number>>,
        Object.fromEntries(
          (Object.keys(state.facilities) as FacilityId[]).map((id) => [id, false]),
        ) as Partial<Record<FacilityId, boolean>>,
      );
    }
    let contractsChanged = false;
    const nextContracts = state.activeContracts.map((contract) => {
      if (contract.lastSlaRatio === 0) return contract;
      contractsChanged = true;
      return { ...contract, lastSlaRatio: 0 };
    });
    return contractsChanged ? { ...state, activeContracts: nextContracts } : state;
  }

  const eventMods = getActiveEventModifiers(state);
  const researchMods = getResearchModifiers(state);
  const specialtyCounts = countPublishedBySpecialty(state.models);
  const snapshots = new Map<string, ModelCapacitySnapshot>();
  const rawServedByModelId = new Map<string, number>();

  for (const model of publishedModels) {
    const snapshot = computeModelCapacitySnapshot(state, model, researchMods);
    snapshots.set(model.id, snapshot);
    const rawMetrics = computeModelInferenceMetrics(
      state,
      model,
      eventMods,
      specialtyCounts,
      snapshot,
      1,
    );
    rawServedByModelId.set(model.id, rawMetrics.totalDemandUnits * rawMetrics.slaRatio);
  }

  const fiber = computeFacilityFiberFactors(state, snapshots, rawServedByModelId);
  const slaByModelId = new Map<string, number>();
  let tickApiRevenueTotal = 0;

  const nextModels = state.models.map((model) => {
    if (model.status !== 'published') return model;

    const snapshot = snapshots.get(model.id) ?? {
      capacityUnits: 0,
      throttledOrOverloaded: false,
      capacityByFacility: {},
    };
    const metrics = computeModelInferenceMetrics(
      state,
      model,
      eventMods,
      specialtyCounts,
      snapshot,
      fiberFactorForModel(snapshot, fiber.factorByFacility),
    );
    tickApiRevenueTotal += metrics.organicDailyRevenueEur / SIM_CONSTANTS.TICKS_PER_DAY;
    const roundedSlaRatio = roundTo(metrics.slaRatio, 4);
    slaByModelId.set(model.id, roundedSlaRatio);

    return {
      ...model,
      inferenceCapacityUnits: roundTo(metrics.capacityUnits, 2),
      inferenceDemandUnits: roundTo(metrics.totalDemandUnits, 2),
      inferenceUtilization: roundTo(metrics.inferenceUtilization, 4),
      slaRatio: roundedSlaRatio,
      organicDailyRevenueEur: roundTo(metrics.organicDailyRevenueEur, 2),
    };
  });

  let contractsChanged = false;
  const nextActiveContracts = state.activeContracts.map((contract) => {
    const liveSla = slaByModelId.get(contract.assignedModelId) ?? 0;
    if (contract.lastSlaRatio === liveSla) return contract;
    contractsChanged = true;
    return { ...contract, lastSlaRatio: liveSla };
  });

  const withModels: GameState = {
    ...state,
    models: nextModels,
    activeContracts: contractsChanged ? nextActiveContracts : state.activeContracts,
    economy: {
      ...state.economy,
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        apiRevenueEur: roundTo(state.economy.dayAccumulator.apiRevenueEur + tickApiRevenueTotal, 4),
      },
    },
  };

  return applyFiberTelemetry(withModels, fiber.utilizationByFacility, fiber.throttledByFacility);
}

function isContractOfferEligible(state: GameState, tier: number, bestQuality: number): boolean {
  if (tier === 1) return true;
  if (tier === 2) return bestQuality >= 55 || state.reputation >= 32;
  if (tier === 3) return bestQuality >= 72 || state.flags.secondFacilityUnlocked;
  if (tier === 4) {
    return bestQuality >= 82 || Boolean(state.facilities['office-c']?.unlocked);
  }
  if (tier === 5) {
    return bestQuality >= 90 || Boolean(state.flags.metroDcUnlocked || state.facilities['metro-dc']?.unlocked);
  }
  if (tier === 6) {
    return bestQuality >= 94 || Boolean(state.flags.campusHqUnlocked || state.facilities['campus-hq']?.unlocked);
  }
  return false;
}

export function refreshContractOffers(state: GameState): GameState {
  const day = state.clock.day;
  const activeOffers = state.availableOffers.filter((offer) => offer.expiresAtDay > day);
  if (activeOffers.length >= ORGANIC_API_PARAMS.maxAvailableOffers) {
    return {
      ...state,
      availableOffers: activeOffers,
    };
  }

  const bestQuality = state.models
    .filter((m) => m.status === 'published')
    .reduce(
      (best, m) => Math.max(best, m.finalQuality?.overall ?? m.estimatedQuality.overall),
      0,
    );

  const eligibleTemplates = CONTRACT_TEMPLATES.filter((tpl) => {
    if (tpl.requiresResearchId && !hasResearch(state, tpl.requiresResearchId)) return false;
    if (!isContractTierUnlockedByResearch(state, tpl.tier)) return false;
    return isContractOfferEligible(state, tpl.tier, bestQuality);
  });

  const salesPayoutBonus = getSalesOfferPayoutBonus(state);
  let rng = state.rng;
  let nextOfferId = state.nextIds.offer;
  const nextOffers: ContractOffer[] = [...activeOffers];
  const existingTemplateIds = new Set(nextOffers.map((o) => o.id));

  while (nextOffers.length < ORGANIC_API_PARAMS.maxAvailableOffers) {
    const unused = eligibleTemplates.filter((t) => !existingTemplateIds.has(t.id));
    const pool = unused.length > 0 ? unused : eligibleTemplates;
    if (pool.length === 0) break;

    const picked = pickOne(rng, pool);
    rng = picked.next;

    nextOffers.push({
      ...picked.value,
      dailyPayoutEur: Math.round(picked.value.dailyPayoutEur * (1 + salesPayoutBonus)),
      offerId: `offer_${nextOfferId}`,
      expiresAtDay: day + ORGANIC_API_PARAMS.offerRefreshDays * 2,
    });
    existingTemplateIds.add(picked.value.id);
    nextOfferId += 1;
  }

  return {
    ...state,
    rng,
    availableOffers: nextOffers,
    nextIds: {
      ...state.nextIds,
      offer: nextOfferId,
    },
  };
}

export function acceptContract(
  state: GameState,
  offerId: string,
  modelId: string,
): ActionResult {
  const maxActive = getMaxActiveContracts(state);
  if (state.activeContracts.length >= maxActive) {
    return { state, ok: false, errorCode: 'error.contractIncompatible' };
  }

  const offer = state.availableOffers.find((o) => o.offerId === offerId);
  if (!offer) {
    return { state, ok: false, errorCode: 'error.contractIncompatible' };
  }

  if (offer.requiresResearchId && !hasResearch(state, offer.requiresResearchId)) {
    return {
      state,
      ok: false,
      errorCode: 'error.researchLocked',
      errorParams: { nodeId: offer.requiresResearchId },
    };
  }

  if (!isContractTierUnlockedByResearch(state, offer.tier)) {
    return { state, ok: false, errorCode: 'error.researchLocked' };
  }

  const model = state.models.find((m) => m.id === modelId);
  if (!model || model.status !== 'published') {
    return { state, ok: false, errorCode: 'error.modelNotReady' };
  }

  const modelQuality = model.finalQuality?.overall ?? model.estimatedQuality.overall;
  if (model.specialty !== offer.requiredSpecialty || modelQuality < offer.minQuality) {
    return { state, ok: false, errorCode: 'error.contractIncompatible' };
  }

  const contract: ActiveContract = {
    id: `contract_${state.nextIds.contract}`,
    templateId: offer.id,
    clientName: offer.clientName,
    tier: offer.tier,
    requiredSpecialty: offer.requiredSpecialty,
    minQuality: offer.minQuality,
    assignedModelId: modelId,
    demandUnits: offer.demandUnits,
    dailyPayoutEur: offer.dailyPayoutEur,
    penaltyRate: offer.penaltyRate,
    reputationReward: offer.reputationReward,
    startedAtDay: state.clock.day,
    endsAtDay: state.clock.day + offer.durationDays,
    daysRemaining: offer.durationDays,
    strikes: 0,
    maxStrikes: offer.maxStrikes ?? SIM_CONSTANTS.DEFAULT_CONTRACT_MAX_STRIKES,
    graceDaysRemaining: SIM_CONSTANTS.CONTRACT_GRACE_DAYS,
    lastSlaRatio: model.slaRatio,
    lastPaidEur: 0,
    totalEarnedEur: 0,
  };

  return {
    state: {
      ...state,
      availableOffers: state.availableOffers.filter((o) => o.offerId !== offerId),
      activeContracts: [...state.activeContracts, contract],
      nextIds: {
        ...state.nextIds,
        contract: state.nextIds.contract + 1,
      },
    },
    ok: true,
  };
}

export function reassignContractModel(
  state: GameState,
  contractId: string,
  modelId: string,
): ActionResult {
  const contract = state.activeContracts.find((c) => c.id === contractId);
  if (!contract) {
    return { state, ok: false, errorCode: 'error.contractNotFound' };
  }

  const model = state.models.find((m) => m.id === modelId);
  if (!model) {
    return { state, ok: false, errorCode: 'error.modelNotFound' };
  }
  if (model.status !== 'published') {
    return { state, ok: false, errorCode: 'error.modelNotReady' };
  }

  const modelQuality = model.finalQuality?.overall ?? model.estimatedQuality.overall;
  if (model.specialty !== contract.requiredSpecialty || modelQuality < contract.minQuality) {
    return { state, ok: false, errorCode: 'error.contractIncompatible' };
  }

  if (contract.assignedModelId === modelId) {
    return { state, ok: true };
  }

  const updatedContracts = state.activeContracts.map((c) =>
    c.id === contractId ? { ...c, assignedModelId: modelId } : c,
  );
  const previewState: GameState = { ...state, activeContracts: updatedContracts };
  const researchMods = getResearchModifiers(previewState);
  const snapshot = computeModelCapacitySnapshot(previewState, model, researchMods);
  const metrics = computeModelInferenceMetrics(
    previewState,
    model,
    getActiveEventModifiers(previewState),
    countPublishedBySpecialty(previewState.models),
    snapshot,
    1,
  );
  const liveSlaRatio = roundTo(metrics.slaRatio, 4);

  let nextState: GameState = {
    ...state,
    activeContracts: updatedContracts.map((c) =>
      c.id === contractId ? { ...c, lastSlaRatio: liveSlaRatio } : c,
    ),
  };

  nextState = pushNotification(nextState, {
    severity: 'info',
    type: 'contract',
    code: 'notif.contractModelReassigned',
    params: {
      client: contract.clientName,
      model: model.name,
    },
  });

  return { state: nextState, ok: true };
}

function serversHostingModel(state: GameState, modelId: string): ServerInstance[] {
  return state.servers.filter((server) =>
    getServerInferenceAssignments(state, server).some((assignment) => assignment.modelId === modelId),
  );
}

export function evaluateContractHealth(
  state: GameState,
  contract: ActiveContract,
): ContractHealthDiagnostic {
  const graceDaysRemaining = Math.max(0, contract.graceDaysRemaining ?? 0);
  const inGracePeriod = graceDaysRemaining > 0;
  const slaThreshold = SIM_CONSTANTS.SLA_PENALTY_THRESHOLD;
  const eventMods = getActiveEventModifiers(state);
  const ddosActive = eventMods.ddosSlaPenalty > 0;
  const model = state.models.find((m) => m.id === contract.assignedModelId);

  if (!model || model.status !== 'published') {
    return {
      contractId: contract.id,
      modelExists: false,
      modelName: model?.name ?? null,
      specialtyOk: false,
      actualSpecialty: model?.specialty ?? null,
      qualityOk: false,
      actualQuality: model
        ? (model.finalQuality?.overall ?? model.estimatedQuality.overall)
        : 0,
      requiredQuality: contract.minQuality,
      inferenceServersCount: 0,
      faultedInferenceServersCount: 0,
      hasInferenceServers: false,
      capacityUnits: 0,
      organicDemandUnits: 0,
      contractDemandUnits: roundTo(contract.demandUnits, 2),
      totalDemandUnits: roundTo(contract.demandUnits, 2),
      liveSlaRatio: 0,
      slaThreshold,
      slaOk: false,
      throttledOrOverloaded: false,
      ddosActive,
      inGracePeriod,
      graceDaysRemaining,
      primaryFixHintCode: 'clients.hint.modelMissing',
    };
  }

  const actualQuality = model.finalQuality?.overall ?? model.estimatedQuality.overall;
  const specialtyOk = model.specialty === contract.requiredSpecialty;
  const qualityOk = actualQuality >= contract.minQuality;

  const assignedServers = serversHostingModel(state, model.id);
  const faultedInferenceServersCount = assignedServers.filter(
    (s) => s.status === 'faulted',
  ).length;
  const inferenceServersCount = assignedServers.length - faultedInferenceServersCount;
  const hasInferenceServers = inferenceServersCount > 0;

  const researchMods = getResearchModifiers(state);
  const snapshot = computeModelCapacitySnapshot(state, model, researchMods);
  const publishedModels = state.models.filter((m) => m.status === 'published');
  const snapshots = new Map<string, ModelCapacitySnapshot>();
  const rawServedByModelId = new Map<string, number>();
  const specialtyCounts = countPublishedBySpecialty(state.models);
  for (const published of publishedModels) {
    const publishedSnapshot = computeModelCapacitySnapshot(state, published, researchMods);
    snapshots.set(published.id, publishedSnapshot);
    const rawMetrics = computeModelInferenceMetrics(
      state,
      published,
      eventMods,
      specialtyCounts,
      publishedSnapshot,
      1,
    );
    rawServedByModelId.set(published.id, rawMetrics.totalDemandUnits * rawMetrics.slaRatio);
  }
  const fiber = computeFacilityFiberFactors(state, snapshots, rawServedByModelId);
  const metrics = computeModelInferenceMetrics(
    state,
    model,
    eventMods,
    specialtyCounts,
    snapshot,
    fiberFactorForModel(snapshot, fiber.factorByFacility),
  );

  const throttledOrOverloaded =
    metrics.throttledOrOverloaded ||
    assignedServers.some((s) => s.status === 'throttled');
  const liveSlaRatio = roundTo(metrics.slaRatio, 4);
  const slaOk = liveSlaRatio >= slaThreshold;

  let primaryFixHintCode: ContractHealthDiagnostic['primaryFixHintCode'] =
    'clients.hint.allGood';
  if (!slaOk) {
    if (assignedServers.length === 0) {
      primaryFixHintCode = 'clients.hint.noInferenceServers';
    } else if (faultedInferenceServersCount > 0 && inferenceServersCount === 0) {
      primaryFixHintCode = 'clients.hint.serversFaulted';
    } else if (ddosActive) {
      primaryFixHintCode = 'clients.hint.ddosActive';
    } else if (faultedInferenceServersCount > 0) {
      primaryFixHintCode = 'clients.hint.serversFaulted';
    } else if (throttledOrOverloaded) {
      primaryFixHintCode = 'clients.hint.thermalOrPowerThrottle';
    } else if (!hasInferenceServers) {
      primaryFixHintCode = 'clients.hint.noInferenceServers';
    } else {
      primaryFixHintCode = 'clients.hint.insufficientCapacity';
    }
  }

  return {
    contractId: contract.id,
    modelExists: true,
    modelName: model.name,
    specialtyOk,
    actualSpecialty: model.specialty,
    qualityOk,
    actualQuality,
    requiredQuality: contract.minQuality,
    inferenceServersCount,
    faultedInferenceServersCount,
    hasInferenceServers,
    capacityUnits: roundTo(metrics.capacityUnits, 2),
    organicDemandUnits: roundTo(metrics.organicDemandUnits, 2),
    contractDemandUnits: roundTo(metrics.contractDemandUnits, 2),
    totalDemandUnits: roundTo(metrics.totalDemandUnits, 2),
    liveSlaRatio,
    slaThreshold,
    slaOk,
    throttledOrOverloaded,
    ddosActive,
    inGracePeriod,
    graceDaysRemaining,
    primaryFixHintCode,
  };
}

export function settleDailyContracts(state: GameState): GameState {
  let contractsRevenueEur = 0;
  let reputation = state.reputation;
  const remainingContracts: ActiveContract[] = [];
  const notifications: Array<{
    severity: 'warning' | 'danger' | 'success';
    code: string;
    params: Record<string, string | number>;
  }> = [];

  for (const contract of state.activeContracts) {
    const model = state.models.find((m) => m.id === contract.assignedModelId);
    const slaRatio = model?.slaRatio ?? 0;
    const graceDaysRemaining = Math.max(0, contract.graceDaysRemaining ?? 0);

    if (slaRatio < SIM_CONSTANTS.SLA_PENALTY_THRESHOLD) {
      if (graceDaysRemaining > 0) {
        const nextGraceDays = graceDaysRemaining - 1;
        const paidEur = roundTo(contract.dailyPayoutEur * (1 - contract.penaltyRate), 2);
        contractsRevenueEur += paidEur;
        notifications.push({
          severity: 'warning',
          code: 'notif.contractSlaPenalty',
          params: {
            client: contract.clientName,
            strikes: contract.strikes,
            max: contract.maxStrikes,
          },
        });

        const daysRemaining = contract.daysRemaining - 1;
        if (daysRemaining <= 0) {
          reputation = Math.min(100, reputation + contract.reputationReward);
          notifications.push({
            severity: 'success',
            code: 'notif.contractCompleted',
            params: { client: contract.clientName, rep: contract.reputationReward },
          });
          continue;
        }

        remainingContracts.push({
          ...contract,
          graceDaysRemaining: nextGraceDays,
          daysRemaining,
          lastSlaRatio: slaRatio,
          lastPaidEur: paidEur,
          totalEarnedEur: roundTo(contract.totalEarnedEur + paidEur, 2),
        });
        continue;
      }

      const nextStrikes = contract.strikes + 1;
      if (nextStrikes >= contract.maxStrikes) {
        reputation = Math.max(0, reputation - 5);
        notifications.push({
          severity: 'danger',
          code: 'notif.contractCancelled',
          params: {
            client: contract.clientName,
            max: contract.maxStrikes,
          },
        });
        continue;
      }

      const paidEur = roundTo(contract.dailyPayoutEur * (1 - contract.penaltyRate), 2);
      contractsRevenueEur += paidEur;
      notifications.push({
        severity: 'warning',
        code: 'notif.contractSlaPenalty',
        params: {
          client: contract.clientName,
          strikes: nextStrikes,
          max: contract.maxStrikes,
        },
      });

      const daysRemaining = contract.daysRemaining - 1;
      if (daysRemaining <= 0) {
        reputation = Math.min(100, reputation + contract.reputationReward);
        notifications.push({
          severity: 'success',
          code: 'notif.contractCompleted',
          params: { client: contract.clientName, rep: contract.reputationReward },
        });
        continue;
      }

      remainingContracts.push({
        ...contract,
        strikes: nextStrikes,
        graceDaysRemaining: 0,
        daysRemaining,
        lastSlaRatio: slaRatio,
        lastPaidEur: paidEur,
        totalEarnedEur: roundTo(contract.totalEarnedEur + paidEur, 2),
      });
    } else {
      const paidEur = contract.dailyPayoutEur;
      contractsRevenueEur += paidEur;
      const daysRemaining = contract.daysRemaining - 1;

      if (daysRemaining <= 0) {
        reputation = Math.min(100, reputation + contract.reputationReward);
        notifications.push({
          severity: 'success',
          code: 'notif.contractCompleted',
          params: { client: contract.clientName, rep: contract.reputationReward },
        });
        continue;
      }

      remainingContracts.push({
        ...contract,
        strikes: 0,
        graceDaysRemaining: Math.max(0, graceDaysRemaining - 1),
        daysRemaining,
        lastSlaRatio: slaRatio,
        lastPaidEur: paidEur,
        totalEarnedEur: roundTo(contract.totalEarnedEur + paidEur, 2),
      });
    }
  }

  let nextState: GameState = {
    ...state,
    activeContracts: remainingContracts,
    reputation,
    economy: {
      ...state.economy,
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        contractsRevenueEur: roundTo(
          state.economy.dayAccumulator.contractsRevenueEur + contractsRevenueEur,
          2,
        ),
      },
    },
  };

  for (const notif of notifications) {
    nextState = pushNotification(nextState, {
      severity: notif.severity,
      type: 'contract',
      code: notif.code,
      params: notif.params,
    });
  }

  if (
    nextState.clock.day % ORGANIC_API_PARAMS.offerRefreshDays === 0 ||
    nextState.availableOffers.length < ORGANIC_API_PARAMS.maxAvailableOffers
  ) {
    nextState = refreshContractOffers(nextState);
  }

  return nextState;
}

export const inferenceEngine: InferenceEngine = {
  stepInference,
  settleDailyContracts,
  evaluateContractHealth,
};

// Keep rebuild helper available for Wave 2 if model lists drift after bulk assignment.
export function resyncInferenceAssignments(state: GameState): GameState {
  const servers = state.servers.map((server) => syncServerInferenceLegacyFields(server));
  return {
    ...state,
    servers,
    models: rebuildInferenceServerLists({ ...state, servers }, servers),
  };
}
