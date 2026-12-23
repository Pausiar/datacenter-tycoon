import { describe, expect, it } from 'vitest';
import { getModelInferenceVramGb } from '../availability';
import {
  applyAction,
  createInitialGameState,
  inferenceEngine,
  physicsEngine,
  trainingEngine,
} from '../index';
import {
  allocateServerWorkload,
  setServerInferenceAssignments,
  validateServerInferenceAssignments,
} from '../inference';
import { getFacilityCoolingProfile, getFacilityUpsTotals } from '../physics';
import { recalculateMarketShares } from '../rivals';
import {
  computeTrainingEfficiencyBreakdown,
  resolveTrainingDataset,
  startTraining,
  validateTrainingAssignment,
} from '../training';
import type {
  AIModelProject,
  DatasetDefinition,
  GameState,
  ServerBuildSpec,
  ServerInstance,
} from '../types';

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

function assembleStarter(seed: number, name = 'INF-01'): { state: GameState; srvId: string } {
  let state = createInitialGameState({ seed });
  state = applyAction(state, {
    type: 'ASSEMBLE_SERVER',
    name,
    spec: TOWER_2GPU,
    rackId: 'rack_1',
    facilityId: 'garage',
    buyMissingParts: true,
  }).state;
  return { state, srvId: state.servers[0].id };
}

function makePublishedModel(
  partial: Partial<AIModelProject> & Pick<AIModelProject, 'id' | 'name' | 'specialty' | 'size'>,
): AIModelProject {
  const quality = partial.finalQuality?.overall ?? partial.estimatedQuality?.overall ?? 70;
  return {
    datasetId: 'dataset_web_public',
    status: 'published',
    phase: 'publication',
    progressPct: 100,
    workCompletedTflopsH: 900,
    requiredWorkTflopsH: 900,
    lastLogProgressPct: 100,
    estimatedQuality: {
      overall: quality,
      reasoning: quality,
      coding: quality,
      knowledge: quality,
      efficiency: quality,
    },
    finalQuality: {
      overall: quality,
      reasoning: quality,
      coding: quality,
      knowledge: quality,
      efficiency: quality,
    },
    priceTier: 'standard',
    pricePerMillionTokensEur: 1.25,
    assignedTrainingServerIds: [],
    assignedInferenceServerIds: [],
    inferenceCapacityUnits: 0,
    inferenceDemandUnits: 0,
    inferenceUtilization: 0.5,
    slaRatio: 1,
    organicDailyRevenueEur: 0,
    logs: [],
    createdAtDay: 1,
    completedAtDay: 1,
    publishedAtDay: 1,
    ...partial,
  };
}

function withBoostedVram(server: ServerInstance, vramGb: number): ServerInstance {
  return {
    ...server,
    stats: { ...server.stats, vramGb },
  };
}

describe('Wave 1B multi-model inference and realism', () => {
  it('partitions one server across two models by VRAM and TFLOPS weight', () => {
    const { state: base, srvId } = assembleStarter(401);
    const chat = makePublishedModel({
      id: 'model_chat',
      name: 'CHAT',
      specialty: 'conversational',
      size: '1B',
    });
    const code = makePublishedModel({
      id: 'model_code',
      name: 'CODE',
      specialty: 'coding',
      size: '1B',
    });
    let state: GameState = {
      ...base,
      models: [chat, code],
      servers: [withBoostedVram(base.servers[0], 32)],
    };

    const assigned = setServerInferenceAssignments(state, srvId, [
      { modelId: 'model_chat', weightPct: 60 },
      { modelId: 'model_code', weightPct: 40 },
    ]);
    expect(assigned.ok).toBe(true);
    state = assigned.state;
    expect(state.servers[0].workload).toBe('inference');
    expect(state.servers[0].assignedProjectId).toBe('model_chat');
    expect(state.servers[0].inferenceAssignments).toHaveLength(2);
    expect(state.servers[0].inferenceAssignments[0].vramGb).toBe(
      getModelInferenceVramGb(state, '1B'),
    );

    state = inferenceEngine.stepInference(state);
    const chatCap = state.models.find((m) => m.id === 'model_chat')!.inferenceCapacityUnits;
    const codeCap = state.models.find((m) => m.id === 'model_code')!.inferenceCapacityUnits;
    expect(chatCap).toBeGreaterThan(codeCap);
    expect(chatCap / codeCap).toBeGreaterThan(1.3);
    expect(chatCap / codeCap).toBeLessThan(1.7);
    expect(state.models.find((m) => m.id === 'model_chat')!.assignedInferenceServerIds).toContain(
      srvId,
    );
  });

  it('rejects inference assignments that overflow server VRAM', () => {
    const { state: base, srvId } = assembleStarter(402);
    const big = makePublishedModel({
      id: 'model_30b',
      name: 'BIG',
      specialty: 'reasoning',
      size: '30B',
    });
    const state: GameState = {
      ...base,
      models: [big],
    };
    const server = state.servers[0];
    const validation = validateServerInferenceAssignments(state, server, [
      { modelId: 'model_30b', weightPct: 100 },
    ]);
    expect(validation.ok).toBe(false);
    expect(validation.requiredVramGb).toBeGreaterThan(validation.availableVramGb);
    expect(validation.errorCode).toBe('error.insufficientVram');

    const assigned = setServerInferenceAssignments(state, srvId, [
      { modelId: 'model_30b', weightPct: 100 },
    ]);
    expect(assigned.ok).toBe(false);
    expect(assigned.errorCode).toBe('error.insufficientVram');
    expect(assigned.state.servers[0].workload).toBe('idle');
  });

  it('splits organic demand only among models that share a specialty', () => {
    const { state: base, srvId } = assembleStarter(403);
    const chatA = makePublishedModel({
      id: 'chat_a',
      name: 'CHAT-A',
      specialty: 'conversational',
      size: '1B',
    });
    const chatB = makePublishedModel({
      id: 'chat_b',
      name: 'CHAT-B',
      specialty: 'conversational',
      size: '1B',
    });
    const code = makePublishedModel({
      id: 'code_a',
      name: 'CODE-A',
      specialty: 'coding',
      size: '1B',
    });

    let mixed: GameState = {
      ...base,
      models: [chatA, code],
      servers: [
        {
          ...base.servers[0],
          workload: 'inference',
          assignedProjectId: 'chat_a',
          inferenceAssignments: [
            { modelId: 'chat_a', vramGb: 4, weightPct: 50 },
            { modelId: 'code_a', vramGb: 4, weightPct: 50 },
          ],
        },
      ],
    };
    mixed = inferenceEngine.stepInference(mixed);
    const mixedChatDemand = mixed.models.find((m) => m.id === 'chat_a')!.inferenceDemandUnits;
    const mixedCodeDemand = mixed.models.find((m) => m.id === 'code_a')!.inferenceDemandUnits;

    let cannibal: GameState = {
      ...base,
      models: [chatA, chatB],
      servers: [
        {
          ...base.servers[0],
          workload: 'inference',
          assignedProjectId: 'chat_a',
          inferenceAssignments: [
            { modelId: 'chat_a', vramGb: 4, weightPct: 50 },
            { modelId: 'chat_b', vramGb: 4, weightPct: 50 },
          ],
        },
      ],
    };
    cannibal = inferenceEngine.stepInference(cannibal);
    const splitChatDemand = cannibal.models.find((m) => m.id === 'chat_a')!.inferenceDemandUnits;

    expect(mixedChatDemand).toBeGreaterThan(splitChatDemand * 1.2);
    expect(mixedCodeDemand).toBeGreaterThan(splitChatDemand * 1.2);
    expect(srvId).toBe(base.servers[0].id);
  });

  it('boosts market share when the player publishes a specialty portfolio', () => {
    const { state: base } = assembleStarter(404);
    const chat = makePublishedModel({
      id: 'chat',
      name: 'CHAT',
      specialty: 'conversational',
      size: '7B',
      slaRatio: 0.95,
      finalQuality: {
        overall: 78,
        reasoning: 74,
        coding: 70,
        knowledge: 80,
        efficiency: 72,
      },
    });
    const code = makePublishedModel({
      id: 'code',
      name: 'CODE',
      specialty: 'coding',
      size: '7B',
      slaRatio: 0.95,
      finalQuality: {
        overall: 76,
        reasoning: 74,
        coding: 82,
        knowledge: 72,
        efficiency: 70,
      },
    });
    const reason = makePublishedModel({
      id: 'reason',
      name: 'REASON',
      specialty: 'reasoning',
      size: '7B',
      slaRatio: 0.95,
      finalQuality: {
        overall: 77,
        reasoning: 83,
        coding: 72,
        knowledge: 76,
        efficiency: 70,
      },
    });

    const single = recalculateMarketShares({ ...base, models: [chat] });
    const portfolio = recalculateMarketShares({ ...base, models: [chat, code, reason] });
    expect(portfolio.playerMarketSharePct).toBeGreaterThan(single.playerMarketSharePct);
  });

  it('applies NIC, NVMe, and host RAM soft training bottlenecks', () => {
    const { state } = assembleStarter(405);
    const healthy = state.servers[0];
    const dataset = resolveTrainingDataset(state, 'dataset_web_public')!;

    const ok = computeTrainingEfficiencyBreakdown(state, [healthy], dataset);
    expect(ok.combinedFactor).toBe(1);
    expect(ok.warnings).toHaveLength(0);

    const slowNic: ServerInstance = {
      ...healthy,
      stats: { ...healthy.stats, networkGbps: 1 },
    };
    const nic = computeTrainingEfficiencyBreakdown(state, [slowNic, { ...slowNic, id: 'srv_b' }], dataset);
    expect(nic.nicAllReduceFactor).toBe(0.78);
    expect(nic.warnings).toContain('lowNicForMultiNode');

    const tinyDisk: ServerInstance = {
      ...healthy,
      stats: { ...healthy.stats, storageTb: 0.2 },
    };
    const nvme = computeTrainingEfficiencyBreakdown(state, [tinyDisk], {
      ...dataset,
      sizeTb: 2,
    });
    expect(nvme.nvmeStagingFactor).toBe(0.85);
    expect(nvme.warnings).toContain('lowStorageForDataset');

    const lowRam: ServerInstance = {
      ...healthy,
      stats: { ...healthy.stats, ramGb: 8, vramGb: 32 },
    };
    const ram = computeTrainingEfficiencyBreakdown(state, [lowRam], dataset);
    expect(ram.hostRamFactor).toBe(0.92);
    expect(ram.warnings).toContain('ramBelowHalfVram');
  });

  it('validates and starts 70B and 120B training once research and VRAM are available', () => {
    const { state: base, srvId } = assembleStarter(406);
    let state: GameState = {
      ...base,
      economy: { ...base.economy, balanceEur: 500000 },
      research: {
        ...base.research,
        unlockedNodeIds: [...base.research.unlockedNodeIds, 'ai_distributed_70b', 'ai_frontier_120b'],
      },
      servers: [
        {
          ...base.servers[0],
          stats: { ...base.servers[0].stats, vramGb: 800, computeTflops: 4000 },
        },
      ],
    };

    expect(validateTrainingAssignment(state, '70B', 'dataset_web_public', [srvId]).ok).toBe(true);
    expect(validateTrainingAssignment(state, '120B', 'dataset_web_public', [srvId]).ok).toBe(true);

    const started70 = startTraining(
      state,
      'FRONTIER-70',
      '70B',
      'reasoning',
      'dataset_web_public',
      [srvId],
    );
    expect(started70.ok).toBe(true);
    expect(started70.state.models[0].size).toBe('70B');
    expect(started70.state.models[0].estimatedQuality.efficiency).toBeLessThan(
      started70.state.models[0].estimatedQuality.overall,
    );

    const quality120 = trainingEngine.estimateModelQuality('120B', 'coding', 'dataset_web_public');
    expect(quality120.overall).toBeGreaterThan(quality120.efficiency);
  });

  it('resolves synthetic datasets from owned IDs and optional state.syntheticDatasets', () => {
    const { state: base, srvId } = assembleStarter(407);
    const synthetic: DatasetDefinition = {
      id: 'dataset_synth_custom',
      nameKey: 'dataset.synthetic.coding.name',
      descriptionKey: 'dataset.synthetic.coding.desc',
      priceEur: 2000,
      sizeTb: 1.8,
      quality: 91,
      specialtyBonus: 'coding',
      specialtyBonusPoints: 6,
      isSynthetic: true,
    };
    const state = {
      ...base,
      ownedDatasetIds: [...base.ownedDatasetIds, synthetic.id, 'dataset_synthetic_reasoning'],
      syntheticDatasets: [synthetic],
    } as GameState & { syntheticDatasets: DatasetDefinition[] };

    expect(resolveTrainingDataset(state, synthetic.id)?.quality).toBe(91);
    expect(resolveTrainingDataset(state, 'dataset_synthetic_reasoning')?.isSynthetic).toBe(true);
    expect(validateTrainingAssignment(state, '1B', synthetic.id, [srvId]).ok).toBe(true);

    const started = startTraining(state, 'SYN-1', '1B', 'coding', synthetic.id, [srvId]);
    expect(started.ok).toBe(true);
    expect(started.state.models[0].datasetId).toBe(synthetic.id);
    expect(started.state.models[0].estimatedQuality.coding).toBeGreaterThan(
      started.state.models[0].estimatedQuality.knowledge,
    );
  });

  it('improves thermal headroom with liquid/immersion cooling and counts CDU/UPS/HD racks', () => {
    const { state: base } = assembleStarter(408);
    const airServer: ServerInstance = {
      ...base.servers[0],
      spec: { ...base.servers[0].spec, coolingId: 'cool_cryoflow_high' },
      workload: 'training',
    };
    const immersionServer: ServerInstance = {
      ...airServer,
      spec: { ...airServer.spec, coolingId: 'cool_cryoflow_immersion' },
    };

    const airState: GameState = {
      ...base,
      servers: [airServer],
    };
    const immersionState: GameState = {
      ...base,
      servers: [immersionServer],
    };

    let airNext = airState;
    let immersionNext = immersionState;
    for (let i = 0; i < 12; i++) {
      airNext = physicsEngine.stepFacilityPhysics(airNext, 'garage').state;
      immersionNext = physicsEngine.stepFacilityPhysics(immersionNext, 'garage').state;
    }
    expect(immersionNext.facilities.garage.telemetry.temperatureC).toBeLessThan(
      airNext.facilities.garage.telemetry.temperatureC,
    );
    expect(getFacilityCoolingProfile(immersionNext, 'garage').immersionShare).toBe(1);

    const metroUnlocked: GameState = {
      ...base,
      facilities: {
        ...base.facilities,
        'metro-dc': {
          ...base.facilities['metro-dc'],
          unlocked: true,
          gridItems: [
            {
              id: 'item_cdu',
              facilityId: 'metro-dc',
              objectType: 'cdu_cooling_unit',
              gridX: 0,
              gridY: 0,
              width: 2,
              height: 2,
              rotation: 0,
              wallMounted: false,
              fixed: false,
            },
            {
              id: 'item_ups',
              facilityId: 'metro-dc',
              objectType: 'ups_megawatt_bank',
              gridX: 3,
              gridY: 0,
              width: 2,
              height: 2,
              rotation: 0,
              wallMounted: false,
              fixed: false,
            },
            {
              id: 'item_hd',
              facilityId: 'metro-dc',
              objectType: 'rack_48u_hd',
              gridX: 6,
              gridY: 0,
              width: 1,
              height: 1,
              rotation: 0,
              wallMounted: false,
              fixed: false,
            },
          ],
        },
      },
    };

    const profile = getFacilityCoolingProfile(metroUnlocked, 'metro-dc');
    expect(profile.cduCount).toBe(1);
    expect(profile.hdRackCount).toBe(1);
    const ups = getFacilityUpsTotals(metroUnlocked, 'metro-dc');
    expect(ups.upsBackupKw).toBe(350);
    expect(ups.upsAutonomyHours).toBe(24);

    const metroStep = physicsEngine.stepFacilityPhysics(metroUnlocked, 'metro-dc');
    expect(metroStep.telemetry.coolingCapacityKw).toBeGreaterThan(24);
    expect(metroStep.telemetry.upsBackupKw).toBe(350);
    expect(metroStep.telemetry.fiberUtilizationPct).toBeGreaterThanOrEqual(0);
  });

  it('flags garage fiber throttle when served inference load exceeds connectivity', () => {
    const { state: base } = assembleStarter(409);
    const model = makePublishedModel({
      id: 'chat',
      name: 'CHAT',
      specialty: 'conversational',
      size: '1B',
    });
    let state: GameState = {
      ...base,
      playerMarketSharePct: 40,
      models: [model],
      servers: [
        {
          ...base.servers[0],
          workload: 'inference',
          assignedProjectId: 'chat',
          inferenceAssignments: [{ modelId: 'chat', vramGb: 4, weightPct: 100 }],
        },
      ],
      activeContracts: [
        {
          id: 'contract_fiber',
          templateId: 'contract_pyme_chat',
          clientName: 'Fiber Load',
          tier: 1,
          requiredSpecialty: 'conversational',
          minQuality: 35,
          assignedModelId: 'chat',
          demandUnits: 400,
          dailyPayoutEur: 420,
          penaltyRate: 0.25,
          reputationReward: 3,
          startedAtDay: 1,
          endsAtDay: 10,
          daysRemaining: 9,
          strikes: 0,
          maxStrikes: 5,
          graceDaysRemaining: 2,
          lastSlaRatio: 1,
          lastPaidEur: 0,
          totalEarnedEur: 0,
        },
      ],
    };
    state = inferenceEngine.stepInference(state);
    expect(state.facilities.garage.telemetry.fiberUtilizationPct).toBeGreaterThan(100);
    expect(state.facilities.garage.telemetry.fiberThrottled).toBe(true);
    expect(state.models[0].slaRatio).toBeLessThan(1);
  });

  it('keeps allocateServerWorkload inferenceAssignments in sync for legacy callers', () => {
    const { state: base, srvId } = assembleStarter(410);
    const model = makePublishedModel({
      id: 'chat',
      name: 'CHAT',
      specialty: 'conversational',
      size: '1B',
    });
    const state: GameState = { ...base, models: [model] };
    const assigned = allocateServerWorkload(state, srvId, 'inference', 'chat');
    expect(assigned.ok).toBe(true);
    expect(assigned.state.servers[0].inferenceAssignments[0]?.modelId).toBe('chat');
    const idle = allocateServerWorkload(assigned.state, srvId, 'idle', null);
    expect(idle.state.servers[0].inferenceAssignments).toEqual([]);
    expect(idle.state.servers[0].assignedProjectId).toBeNull();
  });
});
