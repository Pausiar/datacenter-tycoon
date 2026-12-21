import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createInitialGameState,
  simEngine,
  trainingEngine,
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

function assertNoInvalidNumbers(state: GameState) {
  expect(Number.isFinite(state.economy.balanceEur)).toBe(true);
  expect(Number.isFinite(state.reputation)).toBe(true);
  expect(Number.isFinite(state.playerMarketSharePct)).toBe(true);

  const shareSum =
    state.playerMarketSharePct +
    state.rivals.reduce((acc, r) => acc + r.marketSharePct, 0);
  expect(Math.abs(shareSum - 100)).toBeLessThan(0.01);

  for (const fac of Object.values(state.facilities)) {
    const t = fac.telemetry;
    expect(Number.isFinite(t.itPowerKw)).toBe(true);
    expect(Number.isFinite(t.totalPowerKw)).toBe(true);
    expect(Number.isFinite(t.pue)).toBe(true);
    expect(Number.isFinite(t.temperatureC)).toBe(true);
    expect(Number.isFinite(t.throttleFactor)).toBe(true);
    expect(t.pue).toBeGreaterThanOrEqual(1.1);
  }
}

function runPlaythrough(seed: number): GameState {
  let state = createInitialGameState({ seed });
  let purchasedNave = false;
  let builtSecondServer = false;
  let startedJambo2 = false;

  // Day 1 setup: assemble starter server + save template
  const build1 = applyAction(state, {
    type: 'ASSEMBLE_SERVER',
    name: 'AI-TRAIN-001',
    spec: STARTER_SERVER,
    rackId: 'rack_1',
    facilityId: 'garage',
    saveAsTemplate: true,
    templateName: 'Garage-4080x2',
    buyMissingParts: true,
  });
  expect(build1.ok).toBe(true);
  state = build1.state;

  // Train JAMBO-1 (1B conversational) on free starter dataset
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

  const totalTicks = 30 * 144; // 30 full game days
  for (let tick = 0; tick < totalTicks; tick++) {
    state = simEngine.stepTick(state);

    // Publish any ready models and immediately allocate idle servers to inference
    for (const model of state.models) {
      if (model.status === 'ready') {
        const pub = applyAction(state, {
          type: 'PUBLISH_MODEL',
          modelId: model.id,
          priceTier: 'standard',
        });
        expect(pub.ok).toBe(true);
        state = pub.state;
      }
    }

    const published = state.models.filter((m) => m.status === 'published');
    if (published.length > 0) {
      const flagship = published.reduce((best, cur) =>
        (cur.finalQuality?.overall ?? 0) > (best.finalQuality?.overall ?? 0) ? cur : best,
      );

      for (const srv of state.servers) {
        if (srv.status === 'faulted') {
          const rep = applyAction(state, { type: 'REPAIR_SERVER', serverId: srv.id });
          if (rep.ok) state = rep.state;
        }
        if (srv.workload === 'idle' && srv.status !== 'faulted') {
          const assign = applyAction(state, {
            type: 'ASSIGN_SERVER_WORKLOAD',
            serverId: srv.id,
            workload: 'inference',
            projectId: flagship.id,
          });
          if (assign.ok) state = assign.state;
        }
      }

      // Accept matching contracts if capacity allows
      for (const offer of [...state.availableOffers]) {
        const match = published.find(
          (m) =>
            m.specialty === offer.requiredSpecialty &&
            (m.finalQuality?.overall ?? m.estimatedQuality.overall) >= offer.minQuality,
        );
        if (match && state.activeContracts.length < 3) {
          const acc = applyAction(state, {
            type: 'ACCEPT_CONTRACT',
            offerId: offer.offerId,
            modelId: match.id,
          });
          if (acc.ok) state = acc.state;
        }
      }
    }

    // Buy cooling + Rack 12U + 2nd server once cash allows
    if (!builtSecondServer && state.economy.balanceEur > 12000 && published.length >= 1) {
      const ac = applyAction(state, {
        type: 'PLACE_OBJECT',
        facilityId: 'garage',
        objectType: 'split_ac',
        gridX: 0,
        gridY: 0,
      });
      if (ac.ok) state = ac.state;

      const rack = applyAction(state, {
        type: 'PLACE_OBJECT',
        facilityId: 'garage',
        objectType: 'rack_12u',
        gridX: 4,
        gridY: 4,
      });
      if (rack.ok) state = rack.state;

      const dup = applyAction(state, {
        type: 'DUPLICATE_FROM_TEMPLATE',
        templateId: state.templates[0].id,
        rackId: 'rack_1',
        facilityId: 'garage',
        buyMissingParts: true,
      });
      if (dup.ok) {
        state = dup.state;
        builtSecondServer = true;
      }
    }

    // Upgrade dataset and train JAMBO-2 (3B conversational) on 2nd server while 1st serves inference
    if (
      builtSecondServer &&
      !startedJambo2 &&
      state.economy.balanceEur > 8000 &&
      state.servers.length >= 2
    ) {
      const ds = applyAction(state, {
        type: 'BUY_DATASET',
        datasetId: 'dataset_curated_dialogues',
      });
      if (ds.ok) state = ds.state;

      const t2 = applyAction(state, {
        type: 'START_TRAINING',
        name: 'JAMBO-2',
        size: '3B',
        specialty: 'conversational',
        datasetId: 'dataset_curated_dialogues',
        serverIds: [state.servers[1].id],
      });
      if (t2.ok) {
        state = t2.state;
        startedJambo2 = true;
      }
    }

    // Expand to Nave B-1 once we have comfortable cash reserves (> €16,000)
    if (!purchasedNave && state.economy.balanceEur > 16000) {
      const buyFac = applyAction(state, {
        type: 'BUY_FACILITY',
        facilityId: 'nave-b1',
      });
      if (buyFac.ok) {
        state = buyFac.state;
        purchasedNave = true;
      }
    }

    // Spot-check invariants at each day boundary
    if ((tick + 1) % 144 === 0) {
      assertNoInvalidNumbers(state);
    }
  }

  return state;
}

describe('30-day deterministic integration playthrough', () => {
  it('completes 30 days profitably from €25,000 Garage through training, publishing, contracts, and Nave B-1', () => {
    const runA = runPlaythrough(20261221);
    const runB = runPlaythrough(20261221);

    // Strictly deterministic
    expect(runA).toEqual(runB);

    // Pure JSON-serializable
    expect(JSON.parse(JSON.stringify(runA))).toEqual(runA);

    // Key progression milestones achieved within 30 days
    expect(runA.clock.day).toBe(31);
    expect(runA.flags.firstServerBuilt).toBe(true);
    expect(runA.flags.firstModelPublished).toBe(true);
    expect(runA.flags.secondFacilityUnlocked).toBe(true);
    expect(runA.facilities['nave-b1'].unlocked).toBe(true);
    expect(runA.models.length).toBeGreaterThanOrEqual(2);
    expect(runA.models.every((m) => m.status === 'published')).toBe(true);
    expect(runA.playerMarketSharePct).toBeGreaterThan(0);
    expect(runA.economy.financeHistory).toHaveLength(30);
    expect(runA.economy.balanceEur).toBeGreaterThan(0);
    expect(runA.economy.lifetimeRevenueEur).toBeGreaterThan(runA.economy.lifetimeExpensesEur * 0.5);
    expect(trainingEngine.getActiveTrainingEtaTicks(runA, runA.models[0])).toBeNull();
    expect(runA.flags.liquidityCrisisActive).toBe(false);
  });
});
