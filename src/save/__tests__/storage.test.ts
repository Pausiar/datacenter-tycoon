import { describe, expect, it } from 'vitest';
import { createInitialGameState } from '@/sim/initialState';
import {
  SAVE_STORAGE_KEY,
  SCHEMA_VERSION,
  autosaveGameState,
  clearAutosave,
  exportSaveJson,
  importSaveJson,
  loadAutosavedGameState,
  migrateSaveEnvelope,
  type StorageLike,
} from '../index';

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

describe('save/storage', () => {
  it('round-trips GameState through exportSaveJson and importSaveJson', () => {
    const initial = createInitialGameState({ companyName: 'Test Labs', seed: 42 });
    const json = exportSaveJson(initial);
    const imported = importSaveJson(json);

    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.value.schemaVersion).toBe(SCHEMA_VERSION);
    expect(imported.value.state).toEqual(initial);
    expect(imported.value.state.companyName).toBe('Test Labs');
  });

  it('autosaves, loads, and clears using a StorageLike backend', () => {
    const storage = createMemoryStorage();
    const initial = createInitialGameState({ seed: 1234 });

    const saveRes = autosaveGameState(initial, storage);
    expect(saveRes.ok).toBe(true);
    expect(storage.store.has(SAVE_STORAGE_KEY)).toBe(true);

    const loadRes = loadAutosavedGameState(storage);
    expect(loadRes.ok).toBe(true);
    if (loadRes.ok) {
      expect(loadRes.value.state).toEqual(initial);
    }

    expect(clearAutosave(storage)).toBe(true);
    const afterClear = loadAutosavedGameState(storage);
    expect(afterClear.ok).toBe(false);
  });

  it('handles unavailable storage safely', () => {
    const initial = createInitialGameState();
    expect(autosaveGameState(initial, null).ok).toBe(false);
    expect(loadAutosavedGameState(null).ok).toBe(false);
    expect(clearAutosave(null)).toBe(false);
  });

  it('rejects empty or malformed JSON', () => {
    expect(importSaveJson('').ok).toBe(false);
    expect(importSaveJson('not-json{').ok).toBe(false);
  });

  it('rejects future schema versions and corrupt structures', () => {
    const initial = createInitialGameState();

    const future = migrateSaveEnvelope({
      schemaVersion: SCHEMA_VERSION + 5,
      appVersion: '9.9.9',
      savedAtIso: new Date().toISOString(),
      state: initial,
    });
    expect(future.ok).toBe(false);

    const missingFacilities = migrateSaveEnvelope({
      schemaVersion: SCHEMA_VERSION,
      appVersion: '0.1.0',
      savedAtIso: new Date().toISOString(),
      state: { ...initial, facilities: {} },
    });
    expect(missingFacilities.ok).toBe(false);

    const badBalance = migrateSaveEnvelope({
      schemaVersion: SCHEMA_VERSION,
      appVersion: '0.1.0',
      savedAtIso: new Date().toISOString(),
      state: { ...initial, economy: { ...initial.economy, balanceEur: Number.NaN } },
    });
    expect(badBalance.ok).toBe(false);
  });
});
