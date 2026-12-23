import { describe, expect, it } from 'vitest';
import {
  SIM_CONSTANTS,
  applyAction,
  createInitialGameState,
  evaluateContractHealth,
  inferenceEngine,
  reassignContractModel,
  trainingEngine,
} from '../index';
import type { AIModelProject, ServerBuildSpec } from '../types';

const TOWER_2GPU: ServerBuildSpec = {
  chassisId: 'chassis_tower_dev',
  motherboardId: 'mb_xserver_m100',
  cpuId: 'cpu_vertex_7600',
  cpuCount: 1,
  ramId: 'ram_hyperbit_64',
  ramCount: 2,
  gpuId: 'gpu_vorta_4080',
  gpuCount: 2,
  storageId: 'ssd_flashvolt_2tb',
  storageCount: 1,
  psuId: 'psu_voltcore_1600',
  psuCount: 1,
  coolingId: 'cool_cryoflow_high',
  networkId: null,
};

function setupPublishedModel() {
  let state = createInitialGameState({ seed: 88 });
  state = applyAction(state, {
    type: 'ASSEMBLE_SERVER',
    name: 'INF-01',
    spec: TOWER_2GPU,
    rackId: 'rack_1',
    facilityId: 'garage',
    buyMissingParts: true,
  }).state;
  const srvId = state.servers[0].id;
  state = applyAction(state, {
    type: 'START_TRAINING',
    name: 'JAMBO-1',
    size: '1B',
    specialty: 'conversational',
    datasetId: 'dataset_web_public',
    serverIds: [srvId],
  }).state;
  for (let i = 0; i < 60; i++) {
    state = trainingEngine.stepTraining(state);
  }
  state = applyAction(state, {
    type: 'PUBLISH_MODEL',
    modelId: state.models[0].id,
    priceTier: 'standard',
  }).state;
  return { state, srvId, modelId: state.models[0].id };
}

describe('InferenceEngine (dual-use split, organic API, SLA contracts)', () => {
  it('generates API revenue when server is assigned to inference and honors price tiers', () => {
    const { state: base, srvId, modelId } = setupPublishedModel();

    let state = applyAction(base, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId: srvId,
      workload: 'inference',
      projectId: modelId,
    }).state;

    state = inferenceEngine.stepInference(state);
    expect(state.servers[0].inferenceAssignments).toEqual([
      { modelId, vramGb: 4, weightPct: 100 },
    ]);
    expect(state.servers[0].assignedProjectId).toBe(modelId);
    expect(state.models[0].inferenceCapacityUnits).toBeGreaterThan(200);
    expect(state.models[0].slaRatio).toBeGreaterThan(0);
    expect(state.models[0].organicDailyRevenueEur).toBeGreaterThan(0);
    expect(state.economy.dayAccumulator.apiRevenueEur).toBeGreaterThan(0);

    // Changing to economy tier increases demand units
    const standardDemand = state.models[0].inferenceDemandUnits;
    const econState = inferenceEngine.stepInference(
      applyAction(state, {
        type: 'SET_MODEL_PRICE_TIER',
        modelId,
        priceTier: 'economy',
      }).state,
    );
    expect(econState.models[0].inferenceDemandUnits).toBeGreaterThan(standardDemand);
  });

  it('validates specialty on contract acceptance, respects 2-day grace period, penalizes SLA breach, and cancels after 5 strikes', () => {
    const { state: base, modelId } = setupPublishedModel();

    const codeOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'coding')!;
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;

    expect(
      applyAction(base, { type: 'ACCEPT_CONTRACT', offerId: codeOffer.offerId, modelId }).errorCode,
    ).toBe('error.contractIncompatible');

    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;
    expect(state.activeContracts).toHaveLength(1);
    expect(state.activeContracts[0].graceDaysRemaining).toBe(SIM_CONSTANTS.CONTRACT_GRACE_DAYS);
    expect(state.activeContracts[0].maxStrikes).toBe(SIM_CONSTANTS.DEFAULT_CONTRACT_MAX_STRIKES);
    const startRep = state.reputation;

    // Leave server idle -> capacity = 0 -> slaRatio = 0
    state = inferenceEngine.stepInference(state);
    expect(state.models[0].slaRatio).toBe(0);
    expect(state.activeContracts[0].lastSlaRatio).toBe(0);

    // Grace day 1 & 2: no strikes issued, warning notification emitted, grace decremented
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(0);
    expect(state.activeContracts[0].graceDaysRemaining).toBe(1);
    expect(state.activeContracts[0].lastPaidEur).toBeCloseTo(chatOffer.dailyPayoutEur * 0.75, 2);
    expect(state.notifications.some((n) => n.code === 'notif.contractSlaPenalty')).toBe(true);

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(0);
    expect(state.activeContracts[0].graceDaysRemaining).toBe(0);

    // After grace expires -> strikes 1..4, then cancel on strike 5
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(1);
    expect(state.activeContracts[0].lastPaidEur).toBeCloseTo(chatOffer.dailyPayoutEur * 0.75, 2);

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(2);

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(3);

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(4);

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts).toHaveLength(0);
    expect(state.reputation).toBe(startRep - 5);
    const cancelNotif = state.notifications.find((n) => n.code === 'notif.contractCancelled');
    expect(cancelNotif).toBeDefined();
    expect(cancelNotif?.params?.max).toBe(SIM_CONSTANTS.DEFAULT_CONTRACT_MAX_STRIKES);
  });

  it('updates contract.lastSlaRatio live in stepInference and clears strikes when SLA recovers', () => {
    const { state: base, srvId, modelId } = setupPublishedModel();
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;

    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;

    // Exhaust grace and incur 1 strike
    state = inferenceEngine.stepInference(state);
    expect(state.activeContracts[0].lastSlaRatio).toBe(0);
    state = inferenceEngine.settleDailyContracts(state); // grace 2 -> 1
    state = inferenceEngine.settleDailyContracts(state); // grace 1 -> 0
    state = inferenceEngine.settleDailyContracts(state); // strike 1
    expect(state.activeContracts[0].strikes).toBe(1);

    // Assign server to inference -> stepInference updates contract.lastSlaRatio live before midnight
    state = applyAction(state, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId: srvId,
      workload: 'inference',
      projectId: modelId,
    }).state;
    state = inferenceEngine.stepInference(state);
    expect(state.activeContracts[0].lastSlaRatio).toBeGreaterThanOrEqual(0.85);
    expect(state.activeContracts[0].strikes).toBe(1);

    // Next midnight clears strike and pays full payout
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(0);
    expect(state.activeContracts[0].lastPaidEur).toBe(chatOffer.dailyPayoutEur);
    expect(state.availableOffers.length).toBeGreaterThanOrEqual(4);
  });

  it('uses SLA_PENALTY_THRESHOLD (0.85) instead of 0.90', () => {
    const { state: base, modelId } = setupPublishedModel();
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;
    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;
    state = {
      ...state,
      activeContracts: state.activeContracts.map((c) => ({
        ...c,
        graceDaysRemaining: 0,
        strikes: 2,
      })),
      models: state.models.map((m) => (m.id === modelId ? { ...m, slaRatio: 0.86 } : m)),
    };

    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(0);
    expect(state.activeContracts[0].lastPaidEur).toBe(chatOffer.dailyPayoutEur);

    // Now drop slightly below 0.85 -> incurs strike
    state = {
      ...state,
      models: state.models.map((m) => (m.id === modelId ? { ...m, slaRatio: 0.84 } : m)),
    };
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(1);
  });

  it('validates and executes reassignContractModel cleanly', () => {
    const { state: base, srvId, modelId } = setupPublishedModel();
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;

    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;
    const contractId = state.activeContracts[0].id;

    // Missing contract / missing model
    expect(reassignContractModel(state, 'missing', modelId).errorCode).toBe('error.contractNotFound');
    expect(reassignContractModel(state, contractId, 'missing').errorCode).toBe('error.modelNotFound');

    // Incompatible specialty model
    const baseModel = state.models[0];
    const codeModel: AIModelProject = {
      ...baseModel,
      id: 'model_code',
      name: 'CODE-1',
      specialty: 'coding',
      assignedInferenceServerIds: [],
      assignedTrainingServerIds: [],
    };
    const draftModel: AIModelProject = {
      ...baseModel,
      id: 'model_draft',
      name: 'DRAFT-1',
      status: 'ready',
      assignedInferenceServerIds: [],
      assignedTrainingServerIds: [],
    };
    const chatModelV2: AIModelProject = {
      ...baseModel,
      id: 'model_chat_v2',
      name: 'JAMBO-2',
      slaRatio: 0.5,
      assignedInferenceServerIds: [srvId],
      assignedTrainingServerIds: [],
    };

    state = {
      ...state,
      models: [baseModel, codeModel, draftModel, chatModelV2],
      servers: state.servers.map((s) =>
        s.id === srvId
          ? {
              ...s,
              workload: 'inference',
              assignedProjectId: 'model_chat_v2',
              inferenceAssignments: [{ modelId: 'model_chat_v2', vramGb: 4, weightPct: 100 }],
            }
          : s,
      ),
    };

    expect(reassignContractModel(state, contractId, 'model_draft').errorCode).toBe('error.modelNotReady');
    expect(reassignContractModel(state, contractId, 'model_code').errorCode).toBe('error.contractIncompatible');

    // Same model is a no-op
    const sameRes = reassignContractModel(state, contractId, modelId);
    expect(sameRes.ok).toBe(true);
    expect(sameRes.state.notifications.some((n) => n.code === 'notif.contractModelReassigned')).toBe(false);

    // Valid compatible reassignment
    const res = reassignContractModel(state, contractId, 'model_chat_v2');
    expect(res.ok).toBe(true);
    expect(res.state.activeContracts[0].assignedModelId).toBe('model_chat_v2');
    expect(res.state.activeContracts[0].lastSlaRatio).toBeGreaterThan(0.85);
    expect(
      res.state.notifications.some((n) => n.code === 'notif.contractModelReassigned'),
    ).toBe(true);
  });

  it('diagnoses every contract health scenario accurately via evaluateContractHealth', () => {
    const { state: base, srvId, modelId } = setupPublishedModel();
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;

    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;
    const contract = state.activeContracts[0];

    // 1. No inference servers assigned
    const diagNoServers = evaluateContractHealth(state, contract);
    expect(diagNoServers.modelExists).toBe(true);
    expect(diagNoServers.specialtyOk).toBe(true);
    expect(diagNoServers.qualityOk).toBe(true);
    expect(diagNoServers.hasInferenceServers).toBe(false);
    expect(diagNoServers.inferenceServersCount).toBe(0);
    expect(diagNoServers.liveSlaRatio).toBe(0);
    expect(diagNoServers.slaOk).toBe(false);
    expect(diagNoServers.slaThreshold).toBe(SIM_CONSTANTS.SLA_PENALTY_THRESHOLD);
    expect(diagNoServers.inGracePeriod).toBe(true);
    expect(diagNoServers.graceDaysRemaining).toBe(SIM_CONSTANTS.CONTRACT_GRACE_DAYS);
    expect(diagNoServers.primaryFixHintCode).toBe('clients.hint.noInferenceServers');

    // 2. Assign healthy server -> allGood
    state = applyAction(state, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId: srvId,
      workload: 'inference',
      projectId: modelId,
    }).state;
    const diagHealthy = evaluateContractHealth(state, state.activeContracts[0]);
    expect(diagHealthy.hasInferenceServers).toBe(true);
    expect(diagHealthy.inferenceServersCount).toBe(1);
    expect(diagHealthy.slaOk).toBe(true);
    expect(diagHealthy.primaryFixHintCode).toBe('clients.hint.allGood');

    // 3. Server faulted -> serversFaulted
    const faultedState: typeof state = {
      ...state,
      servers: state.servers.map((s) => (s.id === srvId ? { ...s, status: 'faulted' } : s)),
    };
    const diagFaulted = evaluateContractHealth(faultedState, faultedState.activeContracts[0]);
    expect(diagFaulted.faultedInferenceServersCount).toBe(1);
    expect(diagFaulted.inferenceServersCount).toBe(0);
    expect(diagFaulted.slaOk).toBe(false);
    expect(diagFaulted.primaryFixHintCode).toBe('clients.hint.serversFaulted');

    // 4. DDoS active -> ddosActive
    const ddosState: typeof state = {
      ...state,
      events: {
        ...state.events,
        activeEvents: [
          {
            id: 'evt_1',
            kind: 'cyber_attack',
            severity: 'danger',
            titleKey: 'event.cyber_attack.title',
            descriptionKey: 'event.cyber_attack.desc',
            startedAtDay: 1,
            remainingTicks: 12,
            resolved: false,
            chosenOptionId: 'ride_it_out',
            choices: [],
          },
        ],
      },
    };
    const diagDdos = evaluateContractHealth(ddosState, ddosState.activeContracts[0]);
    expect(diagDdos.ddosActive).toBe(true);
    expect(diagDdos.primaryFixHintCode).toBe('clients.hint.ddosActive');

    // 5. Thermal/power throttling -> thermalOrPowerThrottle
    const throttledState: typeof state = {
      ...state,
      facilities: {
        ...state.facilities,
        garage: {
          ...state.facilities.garage,
          telemetry: {
            ...state.facilities.garage.telemetry,
            throttleFactor: 0.1,
          },
        },
      },
    };
    const diagThrottled = evaluateContractHealth(throttledState, throttledState.activeContracts[0]);
    expect(diagThrottled.throttledOrOverloaded).toBe(true);
    expect(diagThrottled.slaOk).toBe(false);
    expect(diagThrottled.primaryFixHintCode).toBe('clients.hint.thermalOrPowerThrottle');

    // 6. Insufficient capacity (huge contract demand) -> insufficientCapacity
    const highDemandContract = { ...state.activeContracts[0], demandUnits: 5000 };
    const highDemandState: typeof state = {
      ...state,
      activeContracts: [highDemandContract],
    };
    const diagInsufficient = evaluateContractHealth(highDemandState, highDemandContract);
    expect(diagInsufficient.slaOk).toBe(false);
    expect(diagInsufficient.primaryFixHintCode).toBe('clients.hint.insufficientCapacity');

    // 7. Missing model -> modelMissing
    const missingModelState: typeof state = { ...state, models: [] };
    const diagMissing = evaluateContractHealth(missingModelState, missingModelState.activeContracts[0]);
    expect(diagMissing.modelExists).toBe(false);
    expect(diagMissing.primaryFixHintCode).toBe('clients.hint.modelMissing');
  });
});
