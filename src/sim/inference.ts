import {
  CONTRACT_TEMPLATES,
  ORGANIC_API_PARAMS,
  getApiPricingTier,
  getModelSizeConfig,
} from '@/data/clients';
import { buildClusterGroups } from './cluster';
import { SIM_CONSTANTS } from './contracts';
import type { InferenceEngine } from './contracts';
import { getActiveEventModifiers } from './events';
import { clamp, pushNotification, roundTo } from './notifications';
import { getResearchModifiers, hasResearch, isContractTierUnlockedByResearch } from './research';
import { pickOne } from './rng';
import { getAiInferenceEfficiencyBonus, getSalesOfferPayoutBonus } from './staff';
import type {
  ActionResult,
  ActiveContract,
  ApiPriceTier,
  ContractOffer,
  GameState,
  ServerWorkload,
} from './types';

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
    if (workload === 'inference' && model.status !== 'published') {
      return { state, ok: false, errorCode: 'error.modelNotReady' };
    }
  }

  const nextServers = state.servers.map((s) =>
    s.id === serverId
      ? { ...s, workload, assignedProjectId: normalizedProjectId }
      : s,
  );

  const nextModels = state.models.map((m) => {
    const trainingIds = m.assignedTrainingServerIds.filter((id) => id !== serverId);
    const inferenceIds = m.assignedInferenceServerIds.filter((id) => id !== serverId);

    if (m.id === normalizedProjectId) {
      if (workload === 'training') {
        trainingIds.push(serverId);
      } else if (workload === 'inference') {
        inferenceIds.push(serverId);
      }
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
    return state;
  }

  const groups = buildClusterGroups(state);
  const eventMods = getActiveEventModifiers(state);
  const researchMods = getResearchModifiers(state);
  const publishedCount = publishedModels.length;
  const shareWeightDivisor = Math.sqrt(publishedCount);
  let tickApiRevenueTotal = 0;

  const nextModels = state.models.map((model) => {
    if (model.status !== 'published') return model;

    const sizeCfg = getModelSizeConfig(model.size);
    const tierCfg = getApiPricingTier(model.priceTier);
    const aiEffMult = 1 + getAiInferenceEfficiencyBonus(state, model.id);

    let capacityUnits = 0;
    for (const group of groups) {
      if (group.workload !== 'inference' || group.assignedProjectId !== model.id) continue;
      if (group.activeCount <= 0) continue;
      const telemetry = state.facilities[group.facilityId].telemetry;
      capacityUnits +=
        group.totalComputeTflops *
        telemetry.throttleFactor *
        telemetry.powerCapFactor *
        sizeCfg.inferenceEfficiency *
        researchMods.inferenceEfficiencyMult *
        aiEffMult;
    }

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
    tickApiRevenueTotal += organicDailyRevenueEur / SIM_CONSTANTS.TICKS_PER_DAY;

    return {
      ...model,
      inferenceCapacityUnits: roundTo(capacityUnits, 2),
      inferenceDemandUnits: roundTo(totalDemandUnits, 2),
      inferenceUtilization: roundTo(inferenceUtilization, 4),
      slaRatio: roundTo(slaRatio, 4),
      organicDailyRevenueEur: roundTo(organicDailyRevenueEur, 2),
    };
  });

  return {
    ...state,
    models: nextModels,
    economy: {
      ...state.economy,
      dayAccumulator: {
        ...state.economy.dayAccumulator,
        apiRevenueEur: roundTo(state.economy.dayAccumulator.apiRevenueEur + tickApiRevenueTotal, 4),
      },
    },
  };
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

  const allowTier2 = bestQuality >= 55 || state.reputation >= 32;
  const allowTier3 = bestQuality >= 72 || state.flags.secondFacilityUnlocked;

  const eligibleTemplates = CONTRACT_TEMPLATES.filter((tpl) => {
    if (tpl.requiresResearchId && !hasResearch(state, tpl.requiresResearchId)) return false;
    if (!isContractTierUnlockedByResearch(state, tpl.tier)) return false;
    if (tpl.tier === 1) return true;
    if (tpl.tier === 2) return allowTier2;
    return allowTier3;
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
  const maxActive =
    ORGANIC_API_PARAMS.maxActiveContractsBase +
    (state.flags.secondFacilityUnlocked ? 2 : 0) +
    (state.flags.thirdFacilityUnlocked ? 2 : 0);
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
    maxStrikes: offer.maxStrikes,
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

    if (slaRatio < SIM_CONSTANTS.SLA_PENALTY_THRESHOLD) {
      const nextStrikes = contract.strikes + 1;
      if (nextStrikes >= contract.maxStrikes) {
        reputation = Math.max(0, reputation - 5);
        notifications.push({
          severity: 'danger',
          code: 'notif.contractCancelled',
          params: { client: contract.clientName },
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
};
