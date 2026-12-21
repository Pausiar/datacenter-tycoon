import { describe, expect, it } from 'vitest';
import { getComponentById } from '@/data/components';
import {
  applyAction,
  computeDailyPayrollEur,
  createInitialGameState,
  getSpecPartList,
  simEngine,
  spawnEvent,
} from '../index';
import type { GameState, ServerBuildSpec } from '../types';

const STARTER_SERVER: ServerBuildSpec = {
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

function runEtapa2Rollout60Days(seed: number): GameState {
  let state = createInitialGameState({ seed });
  state = {
    ...state,
    economy: {
      ...state.economy,
      balanceEur: 80000,
    },
    research: {
      ...state.research,
      pointsRp: 60,
    },
  };

  // Assemble starter server and save template
  const build1 = applyAction(state, {
    type: 'ASSEMBLE_SERVER',
    name: 'AI-NODE-001',
    spec: STARTER_SERVER,
    rackId: 'rack_1',
    facilityId: 'garage',
    saveAsTemplate: true,
    templateName: 'Starter-Node',
    buyMissingParts: true,
  });
  expect(build1.ok).toBe(true);
  state = build1.state;

  // Start training JAMBO-1 (1B)
  const train1 = applyAction(state, {
    type: 'START_TRAINING',
    name: 'JAMBO-1',
    size: '1B',
    specialty: 'conversational',
    datasetId: 'dataset_web_public',
    serverIds: [state.servers[0].id],
  });
  expect(train1.ok).toBe(true);
  state = train1.state;

  // Hire first available researcher or candidate from pool
  const preferredCand =
    state.candidatePool.find((c) => c.role === 'researcher') ?? state.candidatePool[0];
  const hired = applyAction(state, {
    type: 'HIRE_EMPLOYEE',
    candidateId: preferredCand.id,
    assignedFacilityId: 'garage',
  });
  expect(hired.ok).toBe(true);
  state = hired.state;

  // Start R&D node hw_pcie5_backplane
  const rdStart = applyAction(state, {
    type: 'START_RESEARCH',
    nodeId: 'hw_pcie5_backplane',
  });
  expect(rdStart.ok).toBe(true);
  state = rdStart.state;

  // Run 60 full game days
  for (let day = 1; day <= 60; day++) {
    state = simEngine.stepTicks(state, 144);

    // Ensure no events fired during the 5-day grace period
    if (day <= 5) {
      expect(state.events.activeEvents.length).toBe(0);
    }

    // Resolve any pending event modals using free/affordable options
    for (const ev of state.events.activeEvents) {
      if (!ev.resolved) {
        const freeChoice = ev.choices.find((c) => !c.costEur || c.costEur === 0);
        const choice = freeChoice ?? ev.choices[0];
        if (choice && (!choice.costEur || state.economy.balanceEur >= choice.costEur)) {
          const res = applyAction(state, {
            type: 'RESOLVE_EVENT',
            eventId: ev.id,
            choiceId: choice.id,
          });
          if (res.ok) state = res.state;
        }
      }
    }

    // Publish ready models
    for (const m of state.models) {
      if (m.status === 'ready') {
        const pub = applyAction(state, {
          type: 'PUBLISH_MODEL',
          modelId: m.id,
          priceTier: 'standard',
        });
        if (pub.ok) state = pub.state;
      }
    }
  }

  return state;
}

describe('Etapa 2 full integration suite', () => {
  it('runs a deterministic 60-day rollout with payroll, research unlocks, and JSON safety', () => {
    const runA = runEtapa2Rollout60Days(20260402);
    const runB = runEtapa2Rollout60Days(20260402);

    expect(runA).toEqual(runB);
    expect(JSON.parse(JSON.stringify(runA))).toEqual(runA);

    expect(runA.clock.day).toBe(61);
    expect(runA.employees.length).toBeGreaterThanOrEqual(1);
    expect(runA.research.unlockedNodeIds).toContain('hw_pcie5_backplane');
    expect(runA.research.pointsRp).toBeGreaterThan(0);

    // Finance history tracks both salaryCostEur and researchCostEur
    expect(runA.economy.financeHistory.length).toBe(60);
    expect(runA.economy.financeHistory.some((d) => d.salaryCostEur > 0)).toBe(true);
    expect(runA.economy.financeHistory.some((d) => d.researchCostEur > 0)).toBe(true);
    expect(computeDailyPayrollEur(runA)).toBeGreaterThan(0);
  });

  it('respects 5-day event grace period and SET_EVENTS_ENABLED = false', () => {
    let state = createInitialGameState({ seed: 77 });
    state = simEngine.stepTicks(state, 5 * 144);
    expect(state.clock.day).toBe(6);
    expect(state.events.activeEvents.length).toBe(0);

    const disabled = applyAction(state, { type: 'SET_EVENTS_ENABLED', enabled: false });
    expect(disabled.ok).toBe(true);
    state = disabled.state;
    expect(state.events.enabled).toBe(false);

    // Advance 30 more days with events disabled — zero events should trigger
    state = simEngine.stepTicks(state, 30 * 144);
    expect(state.events.activeEvents.length).toBe(0);
    expect(state.events.history.length).toBe(0);
  });

  it('mitigates power outages via placed UPS objects and exposes ups telemetry', () => {
    let state = createInitialGameState({ seed: 88 });
    state = { ...state, economy: { ...state.economy, balanceEur: 100000 } };

    // Assemble a server in Garage
    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'UPS-TEST-01',
      spec: STARTER_SERVER,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;

    // Without UPS: outage causes blackout (powerCapFactor = 0, powerOutageActive = true)
    let noUpsState = spawnEvent(state, 'power_outage', 'garage');
    const noUpsStep = simEngine.stepTick(noUpsState);
    expect(noUpsStep.facilities.garage.telemetry.powerOutageActive).toBe(true);
    expect(noUpsStep.facilities.garage.telemetry.powerCapFactor).toBe(0);

    // With ups_basic (15 kW, 8h): physics updates telemetry and mitigates outage
    const placeUps = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'ups_basic',
      gridX: 0,
      gridY: 0,
    });
    expect(placeUps.ok).toBe(true);
    state = simEngine.stepTick(placeUps.state);
    expect(state.facilities.garage.telemetry.upsBackupKw).toBe(15);
    expect(state.facilities.garage.telemetry.upsAutonomyHours).toBe(8);

    // Force an active outage bypassing spawn auto-absorption to test physics mitigation directly
    const outageState: GameState = {
      ...state,
      events: {
        ...state.events,
        activeEvents: [
          {
            id: 'event_manual_outage',
            kind: 'power_outage',
            severity: 'danger',
            titleKey: 'event.power_outage.title',
            descriptionKey: 'event.power_outage.desc',
            targetFacilityId: 'garage',
            startedAtDay: state.clock.day,
            remainingTicks: 10,
            resolved: false,
            chosenOptionId: null,
            choices: [],
          },
        ],
      },
    };
    const withUpsOutage = simEngine.stepTick(outageState);
    expect(withUpsOutage.facilities.garage.telemetry.powerOutageActive).toBe(true);
    // Load is ~0.5 kW << 15 kW UPS backup, so powerCapFactor stays at 1.0
    expect(withUpsOutage.facilities.garage.telemetry.powerCapFactor).toBe(1);
    expect(withUpsOutage.facilities.garage.telemetry.powerOverloaded).toBe(false);
  });

  it('supports MOVE_SERVER_TO_RACK, DISASSEMBLE_SERVER (100% parts return), and localized datasetKey', () => {
    let state = createInitialGameState({ seed: 99 });
    state = { ...state, economy: { ...state.economy, balanceEur: 120000 } };

    // Place a second rack (12U) in Garage
    const r2 = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'garage',
      objectType: 'rack_12u',
      gridX: 4,
      gridY: 4,
    });
    expect(r2.ok).toBe(true);
    state = r2.state;
    const rack12u = state.racks.find((r) => r.objectType === 'rack_12u')!;

    // Snapshot inventory before assembly
    const initialInventory = { ...state.inventory };

    const asm = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'MOVE-ME-01',
      spec: STARTER_SERVER,
      rackId: 'rack_1',
      facilityId: 'garage',
      buyMissingParts: true,
    });
    expect(asm.ok).toBe(true);
    state = asm.state;
    const srvId = state.servers[0].id;

    // Start training and verify datasetKey is localized in log.trainingStarted
    const train = applyAction(state, {
      type: 'START_TRAINING',
      name: 'LOCAL-LOG-1B',
      size: '1B',
      specialty: 'conversational',
      datasetId: 'dataset_web_public',
      serverIds: [srvId],
    });
    expect(train.ok).toBe(true);
    state = train.state;
    const startLog = state.models[0].logs.find((l) => l.code === 'log.trainingStarted');
    expect(startLog?.params?.dataset).toBe('dataset_web_public');
    expect(startLog?.params?.datasetKey).toBe('dataset.webPublic.name');

    // Move server from rack_1 to rack_12u
    const moved = applyAction(state, {
      type: 'MOVE_SERVER_TO_RACK',
      serverId: srvId,
      targetFacilityId: 'garage',
      targetRackId: rack12u.id,
    });
    expect(moved.ok).toBe(true);
    state = moved.state;
    expect(state.servers[0].rackId).toBe(rack12u.id);
    expect(state.racks.find((r) => r.id === 'rack_1')!.serverIds).not.toContain(srvId);
    expect(state.racks.find((r) => r.id === rack12u.id)!.serverIds).toContain(srvId);
    expect(state.notifications.some((n) => n.code === 'notif.serverMoved')).toBe(true);

    // Disassemble server and verify exact 100% parts returned intact
    const invBeforeDisassemble = { ...state.inventory };
    const dis = applyAction(state, {
      type: 'DISASSEMBLE_SERVER',
      serverId: srvId,
    });
    expect(dis.ok).toBe(true);
    state = dis.state;

    expect(state.servers.length).toBe(0);
    expect(state.racks.find((r) => r.id === rack12u.id)!.serverIds).toEqual([]);
    expect(state.models[0].assignedTrainingServerIds).toEqual([]);
    expect(state.notifications.some((n) => n.code === 'notif.serverDisassembled')).toBe(true);

    for (const part of getSpecPartList(STARTER_SERVER)) {
      const expectedCount = (invBeforeDisassemble[part.componentId] ?? 0) + part.quantity;
      expect(state.inventory[part.componentId]).toBe(expectedCount);
    }
    // At least all parts returned even if initial inventory was empty
    expect(Object.keys(state.inventory).length).toBeGreaterThanOrEqual(
      Object.keys(initialInventory).length,
    );
  });

  it('gates research-locked components, objects, models, and unlocks office-c properly', () => {
    let state = createInitialGameState({ seed: 101 });
    state = { ...state, economy: { ...state.economy, balanceEur: 200000 } };

    // Unlock office-c
    const buyOffice = applyAction(state, {
      type: 'BUY_FACILITY',
      facilityId: 'office-c',
    });
    expect(buyOffice.ok).toBe(true);
    state = buyOffice.state;
    expect(state.facilities['office-c'].unlocked).toBe(true);
    expect(state.flags.thirdFacilityUnlocked).toBe(true);

    const switched = applyAction(state, {
      type: 'SWITCH_FACILITY',
      facilityId: 'office-c',
    });
    expect(switched.ok).toBe(true);
    state = switched.state;
    expect(state.activeFacilityId).toBe('office-c');

    // Locked component before research
    const lockedGpu = applyAction(state, {
      type: 'BUY_COMPONENT',
      componentId: 'gpu_compucore_h900',
      quantity: 1,
    });
    expect(lockedGpu.ok).toBe(false);
    expect(lockedGpu.errorCode).toBe('error.researchLocked');

    // Locked object before research
    const lockedRack = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'office-c',
      objectType: 'rack_42u',
      gridX: 2,
      gridY: 2,
    });
    expect(lockedRack.ok).toBe(false);
    expect(lockedRack.errorCode).toBe('error.researchLocked');

    // Locked 30B model size before research
    const lockedModel = applyAction(state, {
      type: 'START_TRAINING',
      name: 'LOCKED-30B',
      size: '30B',
      specialty: 'reasoning',
      datasetId: 'dataset_web_public',
      serverIds: [],
    });
    expect(lockedModel.ok).toBe(false);
    expect(lockedModel.errorCode).toBe('error.researchLocked');

    // Unlock relevant R&D nodes and verify actions succeed
    state = {
      ...state,
      research: {
        ...state.research,
        unlockedNodeIds: [
          'hw_pcie5_backplane',
          'hw_rack_42u',
          'power_smart_ups',
          'cool_liquid_rack',
        ],
      },
    };

    expect(
      applyAction(state, { type: 'BUY_COMPONENT', componentId: 'gpu_compucore_h900', quantity: 1 })
        .ok,
    ).toBe(true);
    const placeRack = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'office-c',
      objectType: 'rack_42u',
      gridX: 2,
      gridY: 2,
    });
    expect(placeRack.ok).toBe(true);
    state = placeRack.state;
    expect(state.racks.find((r) => r.objectType === 'rack_42u')?.label).toContain('Rack 42U');

    const placeUps = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'office-c',
      objectType: 'ups_industrial',
      gridX: 4,
      gridY: 2,
    });
    expect(placeUps.ok).toBe(true);
    state = placeUps.state;

    const placeLiquid = applyAction(state, {
      type: 'PLACE_OBJECT',
      facilityId: 'office-c',
      objectType: 'liquid_cooling_unit',
      gridX: 7,
      gridY: 2,
    });
    expect(placeLiquid.ok).toBe(true);
    state = simEngine.stepTick(placeLiquid.state);

    expect(state.facilities['office-c'].telemetry.upsBackupKw).toBe(80);
    expect(state.facilities['office-c'].telemetry.coolingCapacityKw).toBeGreaterThanOrEqual(57);
  });

  it('applies gpu_shortage price multiplier to BUY_COMPONENT', () => {
    let state = createInitialGameState({ seed: 112 });
    state = { ...state, economy: { ...state.economy, balanceEur: 50000 } };
    const gpuPrice = getComponentById('gpu_vorta_4080')!.priceEur;

    state = spawnEvent(state, 'gpu_shortage');
    const balBefore = state.economy.balanceEur;
    const buy = applyAction(state, {
      type: 'BUY_COMPONENT',
      componentId: 'gpu_vorta_4080',
      quantity: 1,
    });
    expect(buy.ok).toBe(true);
    const spent = balBefore - buy.state.economy.balanceEur;
    expect(spent).toBeCloseTo(gpuPrice * 1.35, 1);
  });

  it('runs auto-repair and auto-build queue when staffed', () => {
    let state = createInitialGameState({ seed: 123 });
    state = {
      ...state,
      economy: { ...state.economy, balanceEur: 150000 },
      research: {
        ...state.research,
        unlockedNodeIds: ['auto_batch_assembly'],
      },
      employees: [
        {
          id: 'emp_tech_1',
          name: 'Marta Tech',
          role: 'maintenance_tech',
          seniority: 'senior',
          stars: 4,
          experience: 70,
          productivity: 1.2,
          monthlySalaryEur: 3200,
          motivation: 85,
          loyalty: 85,
          assignedFacilityId: 'garage',
          assignedProjectId: null,
          trainingCourseDaysLeft: 0,
          resignationWarningDays: 0,
          avatarSeed: 1,
          hiredAtDay: 1,
        },
        {
          id: 'emp_hw_1',
          name: 'Diego HW',
          role: 'hardware_eng',
          seniority: 'senior',
          stars: 4,
          experience: 75,
          productivity: 1.25,
          monthlySalaryEur: 3800,
          motivation: 85,
          loyalty: 85,
          assignedFacilityId: 'garage',
          assignedProjectId: null,
          trainingCourseDaysLeft: 0,
          resignationWarningDays: 0,
          avatarSeed: 2,
          hiredAtDay: 1,
        },
      ],
    };

    // Assemble a server + save template
    const built = applyAction(state, {
      type: 'ASSEMBLE_SERVER',
      name: 'AUTO-BASE',
      spec: STARTER_SERVER,
      rackId: 'rack_1',
      facilityId: 'garage',
      saveAsTemplate: true,
      templateName: 'AutoTpl',
      buyMissingParts: true,
    });
    expect(built.ok).toBe(true);
    state = built.state;

    // Fault the server and verify auto-repair runs in stepTick
    state = {
      ...state,
      servers: state.servers.map((s) => ({ ...s, wear: 100, status: 'faulted' as const })),
    };
    const autoCfg = applyAction(state, {
      type: 'SET_AUTOMATION_SETTINGS',
      settings: {
        autoRepairEnabled: true,
        autoMaintainThreshold: 60,
        dailyAutoBudgetEur: 20000,
      },
    });
    expect(autoCfg.ok).toBe(true);
    state = simEngine.stepTick(autoCfg.state);
    expect(state.servers[0].status).toBe('ok');
    expect(state.servers[0].wear).toBeLessThan(1);
    expect(state.notifications.some((n) => n.code === 'notif.autoRepairDone')).toBe(true);

    // Enqueue auto-build order and verify it builds on daily rollover
    const enqueue = applyAction(state, {
      type: 'ENQUEUE_AUTO_BUILD',
      templateId: state.templates[0].id,
      facilityId: 'garage',
      targetRackId: 'rack_1',
      quantity: 1,
      buyMissingParts: true,
    });
    expect(enqueue.ok).toBe(true);
    state = enqueue.state;
    expect(state.automation.buildQueue.length).toBe(1);

    // Step through 1 full day rollover
    state = simEngine.stepTicks(state, 144);
    expect(state.servers.length).toBe(2);
    expect(state.automation.buildQueue.length).toBe(0);
    expect(state.notifications.some((n) => n.code === 'notif.autoBuildCompleted')).toBe(true);
  });
});
