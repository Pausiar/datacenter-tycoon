import { describe, expect, it } from 'vitest';
import {
  EMPLOYEE_ROLE_DEFS,
  EMPLOYEE_SENIORITY_DEFS,
  GAME_EVENT_DEFS,
  RESEARCH_NODES,
} from '@/data';
import enDict from '@/i18n/en.json';
import esDict from '@/i18n/es.json';
import { SAVE_STORAGE_KEY } from '@/save/storage';
import type { SimEngineApi } from '@/sim/contracts';
import { createInitialGameState } from '@/sim/initialState';
import { RESEARCH_BRANCHES } from '@/sim/types';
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
      if (action.type === 'SET_EVENTS_ENABLED') {
        return {
          ok: true,
          state: { ...state, events: { ...state.events, enabled: action.enabled } },
        };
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

    // Etapa 2 sections & event modal
    store.getState().setActiveSection('staff');
    expect(store.getState().activeModal).toBe('staff');
    expect(store.getState().activeSection).toBe('staff');

    store.getState().setActiveSection('research');
    expect(store.getState().activeModal).toBe('research');
    expect(store.getState().activeSection).toBe('research');

    store.getState().openEventModal('evt_1');
    expect(store.getState().activeModal).toBe('event');
    expect(store.getState().inspectedEventId).toBe('evt_1');

    store.getState().closeModal();
    expect(store.getState().activeModal).toBe('none');
    expect(store.getState().inspectedEventId).toBeNull();

    // Events toggle action
    expect(store.getState().dispatch({ type: 'SET_EVENTS_ENABLED', enabled: false })).toBe(true);
    expect(store.getState().game.events.enabled).toBe(false);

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

  it('flushes autosave silently on tab close without pushing toasts', () => {
    const storeMap = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => storeMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          storeMap.set(k, v);
        },
        removeItem: (k: string) => {
          storeMap.delete(k);
        },
      },
    });

    try {
      const store = createGameStore(createMockEngine(), {
        initialState: createInitialGameState({ seed: 99, companyName: 'FlushLabs' }),
        autosaveEnabled: true,
      });
      store.getState().tick(3);
      const toastCountBefore = store.getState().toasts.length;
      const ok = store.getState().flushAutosave();
      expect(ok).toBe(true);
      expect(store.getState().toasts.length).toBe(toastCountBefore);
      expect(storeMap.has(SAVE_STORAGE_KEY)).toBe(true);
      expect(storeMap.get(SAVE_STORAGE_KEY)).toContain('FlushLabs');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it('has exact ES/EN i18n parity and covers all Etapa 2 catalog keys', () => {
    const esKeys = Object.keys(esDict).sort();
    const enKeys = Object.keys(enDict).sort();
    expect(esKeys).toEqual(enKeys);

    const dictSet = new Set(esKeys);
    const requiredKeys: string[] = [
      'nav.staff',
      'nav.research',
      'settings.eventsEnabled',
      'settings.eventsEnabledDesc',
      'hardware.moveToRack',
      'hardware.disassemble',
      'facilities.upsBackup',
      'facilities.powerOutage',
      'facilities.unlockOfficeC',
      'research.synthetic.button',
    ];

    for (const role of EMPLOYEE_ROLE_DEFS) {
      requiredKeys.push(role.nameKey, role.descriptionKey);
    }
    for (const sen of EMPLOYEE_SENIORITY_DEFS) {
      requiredKeys.push(sen.nameKey);
    }
    for (const branch of RESEARCH_BRANCHES) {
      requiredKeys.push(`research.branch.${branch}`);
    }
    for (const node of RESEARCH_NODES) {
      requiredKeys.push(node.nameKey, node.descriptionKey);
    }
    for (const ev of GAME_EVENT_DEFS) {
      requiredKeys.push(ev.titleKey, ev.descriptionKey);
      for (const ch of ev.choices) {
        requiredKeys.push(ch.labelKey, ch.descriptionKey);
      }
    }

    const missing = requiredKeys.filter((k) => !dictSet.has(k));
    expect(missing).toEqual([]);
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
