import { describe, expect, it } from 'vitest';
import { getComponentById } from '@/data/components';
import { createSaveEnvelope, migrateSaveEnvelope } from '@/save/migrations';
import { getEffectiveComponentPrice } from '../availability';
import { createServerTemplateRecord, getSpecPartList } from '../compatibility';
import {
  applyAction,
  cloneRack,
  createInitialGameState,
  evaluateBuildReadiness,
  resolveTrainingDataset,
  stepAutoBuildQueue,
} from '../index';
import type {
  AIModelProject,
  EmployeeInstance,
  GameState,
  ServerBuildSpec,
  ServerInstance,
} from '../types';

const TOWER_SPEC: ServerBuildSpec = {
  chassisId: 'chassis_tower_dev',
  motherboardId: 'mb_xserver_m100',
  cpuId: 'cpu_vertex_7600',
  cpuCount: 1,
  ramId: 'ram_hyperbit_64',
  ramCount: 1,
  gpuId: 'gpu_vorta_4080',
  gpuCount: 1,
  storageId: 'ssd_flashvolt_2tb',
  storageCount: 1,
  psuId: 'psu_voltcore_850',
  psuCount: 1,
  coolingId: 'cool_cryoflow_air',
  networkId: 'nic_netpulse_10g',
};

const LOCKED_4U_SPEC: ServerBuildSpec = {
  chassisId: 'chassis_rack_4u',
  motherboardId: 'mb_xserver_pro_4u',
  cpuId: 'cpu_xeonix_9480',
  cpuCount: 2,
  ramId: 'ram_hyperbit_256_ecc',
  ramCount: 2,
  gpuId: 'gpu_compucore_a700',
  gpuCount: 4,
  storageId: 'ssd_flashvolt_8tb_pro',
  storageCount: 1,
  psuId: 'psu_voltcore_2000_red',
  psuCount: 2,
  coolingId: 'cool_cryoflow_liquid',
  networkId: 'nic_netpulse_10g',
};

function withCash(state: GameState, balanceEur: number): GameState {
  return { ...state, economy: { ...state.economy, balanceEur } };
}

function makePublishedModel(
  partial: Partial<AIModelProject> & Pick<AIModelProject, 'id' | 'name' | 'specialty' | 'size'>,
): AIModelProject {
  const quality = 72;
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

function makeHardwareEng(id: string): EmployeeInstance {
  return {
    id,
    name: `Eng ${id}`,
    role: 'hardware_eng',
    seniority: 'lead',
    stars: 4,
    experience: 60,
    productivity: 1,
    monthlySalaryEur: 5000,
    motivation: 100,
    loyalty: 80,
    assignedFacilityId: 'garage',
    assignedProjectId: null,
    trainingCourseDaysLeft: 0,
    resignationWarningDays: 0,
    avatarSeed: 42,
    hiredAtDay: 1,
  };
}

function boostVram(server: ServerInstance, vramGb: number): ServerInstance {
  return { ...server, stats: { ...server.stats, vramGb, computeTflops: Math.max(server.stats.computeTflops, 800) } };
}

describe('v0.4 engine integration', () => {
  it('re-exports cloneRack and availability helpers from src/sim/index.ts', () => {
    expect(typeof cloneRack).toBe('function');
    expect(typeof evaluateBuildReadiness).toBe('function');
    expect(typeof resolveTrainingDataset).toBe('function');
  });

  it('assembles a bulk quantity of 3 atomically and rejects rack overflow', () => {
    let state = withCash(createInitialGameState({ seed: 401 }), 120000);
    const placed = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 5,
      gridY: 5,
      rotation: 0,
    });
    expect(placed.ok).toBe(true);
    state = placed.state;
    const rack = state.racks.find((r) => r.objectType === 'rack_12u')!;

    const bulk = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Bulk',
      spec: TOWER_SPEC,
      rackId: rack.id,
      facilityId: 'garage',
      buyMissingParts: true,
      quantity: 3,
    });
    expect(bulk.ok).toBe(true);
    expect(bulk.state.servers).toHaveLength(3);
    expect(bulk.state.racks.find((r) => r.id === rack.id)?.serverIds).toHaveLength(3);

    const overflow = applyAction(bulk.state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Overflow',
      spec: TOWER_SPEC,
      rackId: rack.id,
      facilityId: 'garage',
      buyMissingParts: true,
      quantity: 4,
    });
    expect(overflow.ok).toBe(false);
    expect(overflow.errorCode).toBe('error.noSpaceInRack');
    expect(overflow.state.servers).toHaveLength(3);
  });

  it('clones a rack with inventory reuse, missing-part purchase, inference copy toggle, and occupied-tile rejection', () => {
    let state = withCash(createInitialGameState({ seed: 402 }), 150000);
    const placed = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 5,
      gridY: 5,
      rotation: 0,
    });
    expect(placed.ok).toBe(true);
    state = placed.state;
    const sourceRack = state.racks.find((r) => r.objectType === 'rack_12u')!;

    const assembled = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'CloneSrc',
      spec: TOWER_SPEC,
      rackId: sourceRack.id,
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(assembled.ok).toBe(true);
    state = assembled.state;

    const published = makePublishedModel({
      id: 'model_clone',
      name: 'Clone-1B',
      specialty: 'conversational',
      size: '1B',
    });
    state = {
      ...state,
      models: [published],
      servers: state.servers.map((s) => ({
        ...s,
        workload: 'inference' as const,
        assignedProjectId: published.id,
        inferenceAssignments: [{ modelId: published.id, vramGb: 4, weightPct: 100 }],
      })),
      inventory: {
        ...state.inventory,
        chassis_tower_dev: 1,
        mb_xserver_m100: 1,
        cpu_vertex_7600: 1,
        ram_hyperbit_64: 1,
        gpu_vorta_4080: 1,
        ssd_flashvolt_2tb: 1,
        psu_voltcore_850: 1,
        cool_cryoflow_air: 1,
        nic_netpulse_10g: 1,
      },
    };

    const reused = applyAction(state, {
      type: 'CLONE_RACK',
      sourceRackId: sourceRack.id,
      targetFacilityId: 'garage',
      gridX: 6,
      gridY: 5,
      rotation: 0,
      buyMissingParts: true,
      copyInferenceAssignments: false,
    });
    expect(reused.ok).toBe(true);
    const idleRack = reused.state.racks.find((r) => r.id !== sourceRack.id && r.objectType === 'rack_12u')!;
    const idleClone = reused.state.servers.find((s) => s.id === idleRack.serverIds[0])!;
    expect(idleClone.workload).toBe('idle');
    expect(idleClone.inferenceAssignments).toEqual([]);
    expect(reused.state.inventory.chassis_tower_dev).toBeUndefined();
    expect(reused.state.inventory.gpu_vorta_4080).toBeUndefined();

    const bought = applyAction(state, {
      type: 'CLONE_RACK',
      sourceRackId: sourceRack.id,
      targetFacilityId: 'garage',
      gridX: 6,
      gridY: 5,
      rotation: 0,
      buyMissingParts: true,
      copyInferenceAssignments: true,
    });
    expect(bought.ok).toBe(true);
    const copyRack = bought.state.racks.find((r) => r.id !== sourceRack.id && r.objectType === 'rack_12u')!;
    const copyServer = bought.state.servers.find((s) => s.id === copyRack.serverIds[0])!;
    expect(copyServer.workload).toBe('inference');
    expect(copyServer.inferenceAssignments[0]?.modelId).toBe(published.id);
    expect(bought.state.models[0].assignedInferenceServerIds).toContain(copyServer.id);

    const occupied = applyAction(reused.state, {
      type: 'CLONE_RACK',
      sourceRackId: sourceRack.id,
      targetFacilityId: 'garage',
      gridX: 6,
      gridY: 5,
      rotation: 0,
      buyMissingParts: true,
    });
    expect(occupied.ok).toBe(false);
    expect(occupied.errorCode).toBe('error.tileOccupied');
  });

  it('sets multi-model inference assignments and rejects VRAM overflow', () => {
    let state = withCash(createInitialGameState({ seed: 403 }), 80000);
    const assembled = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Infer-1',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(assembled.ok).toBe(true);
    state = assembled.state;
    const serverId = state.servers[0].id;
    state = {
      ...state,
      models: [
        makePublishedModel({ id: 'model_a', name: 'Conv-A', specialty: 'conversational', size: '1B' }),
        makePublishedModel({ id: 'model_b', name: 'Code-B', specialty: 'coding', size: '1B' }),
        makePublishedModel({ id: 'model_c', name: 'Reason-C', specialty: 'reasoning', size: '7B' }),
      ],
    };

    const split = applyAction(state, {
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
      serverId,
      assignments: [
        { modelId: 'model_a', weightPct: 50 },
        { modelId: 'model_b', weightPct: 50 },
      ],
    });
    expect(split.ok).toBe(true);
    expect(split.state.servers[0].workload).toBe('inference');
    expect(split.state.servers[0].inferenceAssignments).toHaveLength(2);
    expect(split.state.servers[0].assignedProjectId).toBe('model_a');
    expect(split.state.models.find((m) => m.id === 'model_a')?.assignedInferenceServerIds).toContain(serverId);
    expect(split.state.models.find((m) => m.id === 'model_b')?.assignedInferenceServerIds).toContain(serverId);

    const overflow = applyAction(split.state, {
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
      serverId,
      assignments: [
        { modelId: 'model_a', weightPct: 40 },
        { modelId: 'model_c', weightPct: 60 },
      ],
    });
    expect(overflow.ok).toBe(false);
    expect(overflow.errorCode).toBe('error.insufficientVram');
    expect(overflow.state.servers[0].inferenceAssignments).toHaveLength(2);
  });

  it('batch-assigns server workloads atomically', () => {
    let state = withCash(createInitialGameState({ seed: 404 }), 80000);
    const placed = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 5,
      gridY: 5,
      rotation: 0,
    });
    state = placed.state;
    const rack = state.racks.find((r) => r.objectType === 'rack_12u')!;
    const bulk = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Batch',
      spec: TOWER_SPEC,
      rackId: rack.id,
      facilityId: 'garage',
      buyMissingParts: true,
      quantity: 2,
    });
    expect(bulk.ok).toBe(true);
    state = {
      ...bulk.state,
      models: [makePublishedModel({ id: 'model_batch', name: 'Batch-1B', specialty: 'conversational', size: '1B' })],
    };
    const ids = state.servers.map((s) => s.id);
    const assigned = applyAction(state, {
      type: 'BATCH_SET_SERVER_WORKLOAD',
      serverIds: ids,
      workload: 'inference',
      projectId: 'model_batch',
    });
    expect(assigned.ok).toBe(true);
    expect(assigned.state.servers.every((s) => s.workload === 'inference')).toBe(true);
    expect(assigned.state.models[0].assignedInferenceServerIds).toEqual(expect.arrayContaining(ids));

    const failed = applyAction(state, {
      type: 'BATCH_SET_SERVER_WORKLOAD',
      serverIds: [...ids, 'srv_missing'],
      workload: 'inference',
      projectId: 'model_batch',
    });
    expect(failed.ok).toBe(false);
    expect(failed.state.servers.every((s) => s.workload === 'idle')).toBe(true);
  });

  it('pauses auto-build on research locks and prices missing parts with effective GPU multipliers', () => {
    let state = withCash(createInitialGameState({ seed: 405 }), 200000);
    const tpl = createServerTemplateRecord('tpl_lock', 'Locked4U', LOCKED_4U_SPEC, 1);
    const placed = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 5,
      gridY: 5,
      rotation: 0,
    });
    expect(placed.ok).toBe(true);
    state = {
      ...placed.state,
      templates: [tpl],
      employees: [makeHardwareEng('h1')],
      automation: { ...placed.state.automation, dailyAutoBudgetEur: 200000 },
      research: { ...placed.state.research, unlockedNodeIds: ['auto_batch_assembly'] },
    };
    const rack = state.racks.find((r) => r.objectType === 'rack_12u')!;
    const queued = applyAction(state, {
      type: 'ENQUEUE_AUTO_BUILD',
      templateId: tpl.id,
      facilityId: 'garage',
      targetRackId: rack.id,
      quantity: 1,
      buyMissingParts: true,
    });
    expect(queued.ok).toBe(true);

    const paused = stepAutoBuildQueue(queued.state);
    expect(paused.servers).toHaveLength(0);
    expect(paused.automation.buildQueue[0]?.remainingCount).toBe(1);

    const unlocked: GameState = {
      ...paused,
      research: {
        ...paused.research,
        unlockedNodeIds: ['auto_batch_assembly', 'hw_rack_architecture'],
      },
      events: {
        ...paused.events,
        componentPriceMultipliers: { gpu: 1.35 },
        activeEvents: [
          {
            id: 'evt_gpu',
            kind: 'gpu_shortage',
            severity: 'warning',
            titleKey: 'event.gpu_shortage.title',
            descriptionKey: 'event.gpu_shortage.desc',
            startedAtDay: 1,
            remainingTicks: 20,
            resolved: false,
            chosenOptionId: null,
            choices: [],
          },
        ],
      },
    };
    const expectedCost = getSpecPartList(LOCKED_4U_SPEC).reduce((sum, part) => {
      const comp = getComponentById(part.componentId)!;
      return sum + getEffectiveComponentPrice(unlocked, comp) * part.quantity;
    }, 0);
    const built = stepAutoBuildQueue(unlocked);
    expect(built.servers).toHaveLength(1);
    expect(built.economy.balanceEur).toBeCloseTo(unlocked.economy.balanceEur - expectedCost, 2);
    const catalogGpu = getComponentById('gpu_compucore_a700')!;
    expect(getEffectiveComponentPrice(unlocked, catalogGpu)).toBeCloseTo(
      catalogGpu.priceEur * 1.35 * (1 - 0.08),
      2,
    );
  });

  it('starts 70B/120B and synthetic dataset training through engine actions', () => {
    let state = withCash(createInitialGameState({ seed: 406 }), 400000);
    const assembled = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Train-1',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(assembled.ok).toBe(true);
    state = assembled.state;
    const serverId = state.servers[0].id;
    state = {
      ...state,
      servers: [boostVram(state.servers[0], 800)],
      research: {
        ...state.research,
        unlockedNodeIds: ['ai_distributed_70b', 'ai_frontier_120b', 'data_synthetic_gen'],
      },
    };

    const locked70 = applyAction(
      { ...state, research: { ...state.research, unlockedNodeIds: [] } },
      {
        type: 'START_TRAINING',
        name: 'TooEarly70',
        size: '70B',
        specialty: 'conversational',
        datasetId: 'dataset_web_public',
        serverIds: [serverId],
      },
    );
    expect(locked70.ok).toBe(false);
    expect(locked70.errorCode).toBe('error.researchLocked');

    const train70 = applyAction(state, {
      type: 'START_TRAINING',
      name: 'Frontier-70',
      size: '70B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      serverIds: [serverId],
    });
    expect(train70.ok).toBe(true);
    expect(train70.state.models[0]?.size).toBe('70B');

    const idleAgain = applyAction(train70.state, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId,
      workload: 'idle',
      projectId: null,
    });
    expect(idleAgain.ok).toBe(true);

    const train120 = applyAction(idleAgain.state, {
      type: 'START_TRAINING',
      name: 'Frontier-120',
      size: '120B',
      specialty: 'reasoning',
      datasetId: 'dataset_web_public',
      serverIds: [serverId],
    });
    expect(train120.ok).toBe(true);
    expect(train120.state.models.some((m) => m.size === '120B')).toBe(true);

    const idleForSynth = applyAction(train120.state, {
      type: 'ASSIGN_SERVER_WORKLOAD',
      serverId,
      workload: 'idle',
      projectId: null,
    });
    const generated = applyAction(idleForSynth.state, {
      type: 'GENERATE_SYNTHETIC_DATASET',
      specialty: 'coding',
    });
    expect(generated.ok).toBe(true);
    expect(generated.state.ownedDatasetIds).toContain('dataset_synthetic_coding');
    expect(resolveTrainingDataset(generated.state, 'dataset_synthetic_coding')?.isSynthetic).toBe(true);

    const synthTrain = applyAction(generated.state, {
      type: 'START_TRAINING',
      name: 'Synth-Coder',
      size: '1B',
      specialty: 'coding',
      datasetId: 'dataset_synthetic_coding',
      serverIds: [serverId],
    });
    expect(synthTrain.ok).toBe(true);
    expect(synthTrain.state.models.some((m) => m.datasetId === 'dataset_synthetic_coding')).toBe(true);
  });

  it('unlocks all 5 facilities including metro-dc and campus-hq', () => {
    let state = withCash(createInitialGameState({ seed: 407 }), 700000);
    for (const facilityId of ['nave-b1', 'office-c', 'metro-dc', 'campus-hq'] as const) {
      const bought = applyAction(state, { type: 'BUY_FACILITY', facilityId });
      expect(bought.ok).toBe(true);
      state = bought.state;
      expect(state.facilities[facilityId].unlocked).toBe(true);
    }
    expect(state.flags.secondFacilityUnlocked).toBe(true);
    expect(state.flags.thirdFacilityUnlocked).toBe(true);
    expect(state.flags.metroDcUnlocked).toBe(true);
    expect(state.flags.campusHqUnlocked).toBe(true);

    const switched = applyAction(state, { type: 'SWITCH_FACILITY', facilityId: 'campus-hq' });
    expect(switched.ok).toBe(true);
    expect(switched.state.activeFacilityId).toBe('campus-hq');
  });

  it('loads a v3 save through the v4 migration path', () => {
    const current = createInitialGameState({ seed: 408, companyName: 'Migrate Labs' });
    const envelope = createSaveEnvelope(current);
    const v3Raw = structuredClone(envelope) as unknown as Record<string, unknown>;
    v3Raw.schemaVersion = 3;
    v3Raw.appVersion = '0.3.0';
    const v3State = v3Raw.state as Record<string, unknown>;
    v3State.schemaVersion = 3;
    const facilities = v3State.facilities as Record<string, unknown>;
    delete facilities['metro-dc'];
    delete facilities['campus-hq'];
    const flags = v3State.flags as Record<string, unknown>;
    delete flags.metroDcUnlocked;
    delete flags.campusHqUnlocked;

    const migrated = migrateSaveEnvelope(v3Raw);
    expect(migrated.ok).toBe(true);
    if (!migrated.ok) return;
    expect(migrated.value.schemaVersion).toBe(4);
    expect(migrated.value.state.facilities['metro-dc']).toBeDefined();
    expect(migrated.value.state.facilities['campus-hq']).toBeDefined();
    expect(migrated.value.state.flags.metroDcUnlocked).toBe(false);
    expect(migrated.value.state.flags.campusHqUnlocked).toBe(false);
    expect(migrated.value.state.companyName).toBe('Migrate Labs');
  });

  it('resyncs inference assignments after discard, sell, and disassemble', () => {
    let state = withCash(createInitialGameState({ seed: 409 }), 80000);
    const assembled = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'Clean-1',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    state = assembled.state;
    const serverId = state.servers[0].id;
    state = {
      ...state,
      models: [
        makePublishedModel({ id: 'model_keep', name: 'Keep', specialty: 'coding', size: '1B' }),
        makePublishedModel({ id: 'model_drop', name: 'Drop', specialty: 'conversational', size: '1B' }),
      ],
    };
    const assigned = applyAction(state, {
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
      serverId,
      assignments: [
        { modelId: 'model_drop', weightPct: 50 },
        { modelId: 'model_keep', weightPct: 50 },
      ],
    });
    expect(assigned.ok).toBe(true);

    const discarded = applyAction(assigned.state, { type: 'DISCARD_MODEL', modelId: 'model_drop' });
    expect(discarded.ok).toBe(true);
    expect(discarded.state.models.map((m) => m.id)).toEqual(['model_keep']);
    expect(discarded.state.servers[0].inferenceAssignments.map((a) => a.modelId)).toEqual(['model_keep']);
    expect(discarded.state.servers[0].assignedProjectId).toBe('model_keep');
    expect(discarded.state.models[0].assignedInferenceServerIds).toEqual([serverId]);

    const sold = applyAction(discarded.state, { type: 'SELL_SERVER', serverId });
    expect(sold.ok).toBe(true);
    expect(sold.state.servers).toHaveLength(0);
    expect(sold.state.models[0].assignedInferenceServerIds).toEqual([]);

    const rebuilt = applyAction(withCash(createInitialGameState({ seed: 410 }), 80000), {
      type: 'ASSEMBLE_SERVER',
      name: 'Clean-2',
      spec: TOWER_SPEC,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    const withModel = {
      ...rebuilt.state,
      models: [makePublishedModel({ id: 'model_dis', name: 'Dis', specialty: 'coding', size: '1B' })],
    };
    const assigned2 = applyAction(withModel, {
      type: 'SET_SERVER_INFERENCE_ASSIGNMENTS',
      serverId: withModel.servers[0].id,
      assignments: [{ modelId: 'model_dis', weightPct: 100 }],
    });
    const disassembled = applyAction(assigned2.state, {
      type: 'DISASSEMBLE_SERVER',
      serverId: withModel.servers[0].id,
    });
    expect(disassembled.ok).toBe(true);
    expect(disassembled.state.servers).toHaveLength(0);
    expect(disassembled.state.models[0].assignedInferenceServerIds).toEqual([]);
  });
});
