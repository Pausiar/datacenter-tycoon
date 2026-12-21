import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createInitialGameState,
  discardModel,
  trainingEngine,
} from '../index';
import type { ServerBuildSpec } from '../types';

const STARTER_TOWER_2GPU: ServerBuildSpec = {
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

describe('TrainingEngine (5 phases, Scaling Laws, logs, publication)', () => {
  it('maps progress accurately to all 5 training phases', () => {
    expect(trainingEngine.getPhaseForProgress(0)).toBe('pretraining');
    expect(trainingEngine.getPhaseForProgress(49.9)).toBe('pretraining');
    expect(trainingEngine.getPhaseForProgress(50)).toBe('finetuning');
    expect(trainingEngine.getPhaseForProgress(69.9)).toBe('finetuning');
    expect(trainingEngine.getPhaseForProgress(70)).toBe('evaluation');
    expect(trainingEngine.getPhaseForProgress(80)).toBe('optimization');
    expect(trainingEngine.getPhaseForProgress(90)).toBe('publication');
    expect(trainingEngine.getPhaseForProgress(100)).toBe('publication');
  });

  it('computes Scaling Laws quality and specialty bonuses', () => {
    const smallWeb = trainingEngine.estimateModelQuality('1B', 'conversational', 'dataset_web_public');
    const medCode = trainingEngine.estimateModelQuality('3B', 'coding', 'dataset_open_code');
    const largeStem = trainingEngine.estimateModelQuality('13B', 'reasoning', 'dataset_stem_reasoning');

    expect(smallWeb.overall).toBeGreaterThanOrEqual(25);
    expect(medCode.overall).toBeGreaterThan(smallWeb.overall);
    expect(medCode.coding).toBeGreaterThan(medCode.knowledge);
    expect(largeStem.overall).toBeGreaterThan(medCode.overall);
    expect(largeStem.reasoning).toBeGreaterThan(largeStem.efficiency);
    expect(largeStem.overall).toBeLessThanOrEqual(96);
  });

  it('blocks training when dataset is unowned, no servers assigned, or VRAM insufficient', () => {
    let state = createInitialGameState({ seed: 77 });
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'S1',
      spec: STARTER_TOWER_2GPU, // 32GB VRAM
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    const srvId = state.servers[0].id;

    expect(
      trainingEngine.validateTrainingAssignment(state, '1B', 'dataset_open_code', [srvId]).errorCode,
    ).toBe('error.datasetNotOwned');
    expect(
      trainingEngine.validateTrainingAssignment(state, '1B', 'dataset_web_public', []).errorCode,
    ).toBe('error.noServersAssigned');
    expect(
      trainingEngine.validateTrainingAssignment(state, '7B', 'dataset_web_public', [srvId]).errorCode,
    ).toBe('error.insufficientVram');
    expect(
      trainingEngine.validateTrainingAssignment(state, '3B', 'dataset_web_public', [srvId]).ok,
    ).toBe(true);
  });

  it('runs a full 5-phase training job, writes epoch logs, frees servers, and publishes', () => {
    let state = createInitialGameState({ seed: 78 });
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'S1',
      spec: STARTER_TOWER_2GPU,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    const srvId = state.servers[0].id;

    const started = applyAction(state, {
      type: 'START_TRAINING',
      name: 'JAMBO-1',
      size: '1B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      serverIds: [srvId],
    });
    expect(started.ok).toBe(true);
    state = started.state;

    expect(state.servers[0].workload).toBe('training');
    const eta = trainingEngine.getActiveTrainingEtaTicks(state, state.models[0]);
    expect(eta).not.toBeNull();
    expect(eta!).toBeGreaterThan(0);

    const seenPhases = new Set<string>();
    for (let i = 0; i < (eta ?? 60) + 2; i++) {
      seenPhases.add(state.models[0].phase);
      state = trainingEngine.stepTraining(state);
    }

    const model = state.models[0];
    expect(model.status).toBe('ready');
    expect(model.progressPct).toBe(100);
    expect(model.finalQuality).not.toBeNull();
    expect(seenPhases.has('pretraining')).toBe(true);
    expect(seenPhases.has('finetuning')).toBe(true);
    expect(seenPhases.has('evaluation')).toBe(true);
    expect(seenPhases.has('optimization')).toBe(true);
    expect(seenPhases.has('publication')).toBe(true);
    expect(model.logs.some((l) => l.code === 'log.epochProgress')).toBe(true);
    expect(model.logs.some((l) => l.code === 'log.checkpointSaved')).toBe(true);
    expect(model.logs.some((l) => l.code === 'log.trainingCompleted')).toBe(true);
    expect(state.servers[0].workload).toBe('idle');

    // Publish model
    const published = applyAction(state, {
      type: 'PUBLISH_MODEL',
      modelId: model.id,
      priceTier: 'standard',
    });
    expect(published.ok).toBe(true);
    expect(published.state.models[0].status).toBe('published');
    expect(published.state.flags.firstModelPublished).toBe(true);
    expect(published.state.playerMarketSharePct).toBeGreaterThan(0);
  });

  it('discards unused models, clears server and employee references, and blocks discarding models in active contracts', () => {
    let state = createInitialGameState({ seed: 79 });
    state = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'S1',
      spec: STARTER_TOWER_2GPU,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    }).state;
    const srvId = state.servers[0].id;

    state = applyAction(state, {
      type: 'START_TRAINING',
      name: 'DISC-1',
      size: '1B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      serverIds: [srvId],
    }).state;
    const modelId = state.models[0].id;

    // Assign an employee to this model
    state = {
      ...state,
      employees: [
        {
          id: 'emp_1',
          name: 'Ana AI',
          role: 'ai_eng',
          seniority: 'mid',
          stars: 3,
          experience: 30,
          productivity: 80,
          monthlySalaryEur: 3000,
          motivation: 80,
          loyalty: 80,
          assignedFacilityId: 'garage',
          assignedProjectId: modelId,
          trainingCourseDaysLeft: 0,
          resignationWarningDays: 0,
          avatarSeed: 1,
          hiredAtDay: 1,
        },
      ],
    };

    // Missing model
    expect(discardModel(state, 'missing_model').errorCode).toBe('error.modelNotFound');

    // Discard training model cleans server + employee references and notifies
    const discarded = discardModel(state, modelId);
    expect(discarded.ok).toBe(true);
    expect(discarded.state.models).toHaveLength(0);
    expect(discarded.state.servers[0].workload).toBe('idle');
    expect(discarded.state.servers[0].assignedProjectId).toBeNull();
    expect(discarded.state.employees[0].assignedProjectId).toBeNull();
    expect(discarded.state.notifications.some((n) => n.code === 'notif.modelDiscarded')).toBe(true);

    // Build + publish a model and attach an active contract -> discard must be blocked
    state = discarded.state;
    const startedKeep = applyAction(state, {
      type: 'START_TRAINING',
      name: 'KEEP-1',
      size: '1B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      serverIds: [srvId],
    });
    expect(startedKeep.ok).toBe(true);
    state = startedKeep.state;
    for (let i = 0; i < 60; i++) {
      state = trainingEngine.stepTraining(state);
    }
    const keepModelId = state.models[0].id;
    const publishedKeep = applyAction(state, {
      type: 'PUBLISH_MODEL',
      modelId: keepModelId,
      priceTier: 'standard',
    });
    expect(publishedKeep.ok).toBe(true);
    state = publishedKeep.state;
    const keepModelQuality =
      state.models[0].finalQuality?.overall ?? state.models[0].estimatedQuality.overall;
    const chatOffer = state.availableOffers.find(
      (o) =>
        o.requiredSpecialty === 'conversational' &&
        keepModelQuality >= o.minQuality &&
        !o.requiresResearchId,
    )!;
    const accepted = applyAction(state, {
      type: 'ACCEPT_CONTRACT',
      offerId: chatOffer.offerId,
      modelId: keepModelId,
    });
    expect(accepted.ok).toBe(true);
    state = accepted.state;

    const blocked = discardModel(state, keepModelId);
    expect(blocked.ok).toBe(false);
    expect(blocked.errorCode).toBe('error.modelInUseByContract');
    expect(blocked.errorParams?.client).toBe(chatOffer.clientName);
    expect(blocked.state.models).toHaveLength(1);
  });
});
