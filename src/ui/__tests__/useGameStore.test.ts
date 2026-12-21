import { describe, expect, it } from 'vitest';
import type { SimEngineApi } from '@/sim/contracts';
import { createInitialGameState } from '@/sim/initialState';
import { createGameStore } from '../store/useGameStore';
import { evaluateServerBuildPreview } from '../utils/simHelpers';

function createMockEngine(): SimEngineApi {
  return {
    stepTick: (state) => ({
      ...state,
      clock: {
        ...state.clock,
        tickInDay: state.clock.tickInDay + 1,
        totalTicks: state.clock.totalTicks + 1,
      },
    }),
    stepTicks: (state, count) => ({
      ...state,
      clock: {
        ...state.clock,
        tickInDay: state.clock.tickInDay + count,
        totalTicks: state.clock.totalTicks + count,
      },
    }),
    applyAction: (state, action) => {
      if (action.type === 'SET_LOCALE') {
        return { ok: true, state: { ...state, locale: action.locale } };
      }
      if (action.type === 'SET_COMPANY_NAME') {
        return { ok: true, state: { ...state, companyName: action.name } };
      }
      if (action.type === 'BUY_DATASET') {
        return { ok: false, state, errorCode: 'error.insufficientFunds' };
      }
      return { ok: true, state };
    },
  };
}

describe('useGameStore & UI helpers', () => {
  it('manages speed, sections, modals, build tools, overlays, and ticks', () => {
    const store = createGameStore(createMockEngine(), {
      initialState: createInitialGameState({ seed: 42 }),
      autosaveEnabled: false,
    });

    expect(store.getState().speed).toBe(1);
    store.getState().setSpeed(4);
    expect(store.getState().speed).toBe(4);

    store.getState().tick(5);
    expect(store.getState().game.clock.totalTicks).toBe(5);

    store.getState().setActiveSection('build');
    expect(store.getState().buildMode).toBe(true);
    expect(store.getState().activeModal).toBe('none');

    store.getState().rotateBuildObject();
    expect(store.getState().buildRotation).toBe(90);

    store.getState().setOverlayMode('thermal');
    expect(store.getState().overlayMode).toBe('thermal');

    store.getState().setActiveSection('ai');
    expect(store.getState().buildMode).toBe(false);
    expect(store.getState().activeModal).toBe('ai');

    const failed = store.getState().dispatch({
      type: 'BUY_DATASET',
      datasetId: 'dataset_open_code',
    });
    expect(failed).toBe(false);
    expect(store.getState().lastErrorCode).toBe('error.insufficientFunds');
    expect(store.getState().toasts.length).toBeGreaterThan(0);

    const json = store.getState().exportSave();
    const res = store.getState().importSave(json);
    expect(res.ok).toBe(true);
  });

  it('evaluates valid and invalid 9-slot server builds in preview helper', () => {
    const valid = evaluateServerBuildPreview({
      chassisId: 'chassis_tower_dev',
      motherboardId: 'mb_xserver_m100',
      cpuId: 'cpu_vertex_7600',
      cpuCount: 1,
      ramId: 'ram_hyperbit_64',
      ramCount: 2,
      gpuId: 'gpu_vorta_9080',
      gpuCount: 1,
      storageId: 'ssd_flashvolt_2tb',
      storageCount: 1,
      psuId: 'psu_voltcore_850',
      psuCount: 1,
      coolingId: 'cool_cryoflow_air',
      networkId: null,
    });
    expect(valid.valid).toBe(true);
    expect(valid.stats.vramGb).toBe(24);

    const badSocket = evaluateServerBuildPreview({
      chassisId: 'chassis_tower_dev',
      motherboardId: 'mb_xserver_m100',
      cpuId: 'cpu_xeonix_6240',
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
      networkId: null,
    });
    expect(badSocket.valid).toBe(false);
    expect(badSocket.issues.some((i) => i.code === 'compat.socketMismatch')).toBe(true);
  });
});
