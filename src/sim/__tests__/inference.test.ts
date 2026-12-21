import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createInitialGameState,
  inferenceEngine,
  trainingEngine,
} from '../index';
import type { ServerBuildSpec } from '../types';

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
    expect(state.models[0].inferenceCapacityUnits).toBeGreaterThan(200);
    expect(state.models[0].slaRatio).toBe(1);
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

  it('validates specialty on contract acceptance, penalizes SLA breach, and cancels after 5 strikes', () => {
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
    const startRep = state.reputation;

    // Leave server idle -> capacity = 0 -> slaRatio = 0 -> strikes 1..4, then cancel on strike 5
    state = inferenceEngine.stepInference(state);
    expect(state.models[0].slaRatio).toBe(0);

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
    expect(state.notifications.some((n) => n.code === 'notif.contractCancelled')).toBe(true);
  });

  it('resets strikes on compliant SLA day and refreshes expired contract offers', () => {
    const { state: base, srvId, modelId } = setupPublishedModel();
    const chatOffer = base.availableOffers.find((o) => o.requiredSpecialty === 'conversational')!;

    let state = applyAction(base, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId,
    }).state;

    // First day breached -> strike 1
    state = inferenceEngine.stepInference(state);
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(1);

    // Assign server to inference -> SLA = 1 -> strike reset to 0 and full payout
    state = applyAction(state, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId: srvId,
      workload: 'inference',
      projectId: modelId,
    }).state;
    state = inferenceEngine.stepInference(state);
    state = inferenceEngine.settleDailyContracts(state);
    expect(state.activeContracts[0].strikes).toBe(0);
    expect(state.activeContracts[0].lastPaidEur).toBe(chatOffer.dailyPayoutEur);
    expect(state.availableOffers.length).toBeGreaterThanOrEqual(4);
  });
});
