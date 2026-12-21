import type { GameState, SaveEnvelope } from '@/sim/types';
import {
  type ValidationResult,
  createSaveEnvelope,
  migrateSaveEnvelope,
} from './migrations';

export const SAVE_STORAGE_KEY = 'datacenter-tycoon:autosave:v1';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function exportSaveJson(state: GameState, pretty: boolean = true): string {
  const envelope = createSaveEnvelope(state);
  return JSON.stringify(envelope, null, pretty ? 2 : undefined);
}

export function importSaveJson(rawJson: string): ValidationResult<SaveEnvelope> {
  if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
    return { ok: false, error: 'Empty save JSON payload' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Malformed JSON';
    return { ok: false, error: `Invalid JSON: ${message}` };
  }

  return migrateSaveEnvelope(parsed);
}

export function autosaveGameState(
  state: GameState,
  storage: StorageLike | null = getDefaultStorage(),
  key: string = SAVE_STORAGE_KEY,
): { ok: true; bytes: number } | { ok: false; error: string } {
  if (!storage) {
    return { ok: false, error: 'Storage unavailable' };
  }

  try {
    const json = exportSaveJson(state, false);
    storage.setItem(key, json);
    return { ok: true, bytes: json.length };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to write autosave';
    return { ok: false, error: message };
  }
}

export function loadAutosavedGameState(
  storage: StorageLike | null = getDefaultStorage(),
  key: string = SAVE_STORAGE_KEY,
): ValidationResult<SaveEnvelope> {
  if (!storage) {
    return { ok: false, error: 'Storage unavailable' };
  }

  let raw: string | null;
  try {
    raw = storage.getItem(key);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to read autosave';
    return { ok: false, error: message };
  }

  if (!raw) {
    return { ok: false, error: 'No autosave found' };
  }

  return importSaveJson(raw);
}

export function clearAutosave(
  storage: StorageLike | null = getDefaultStorage(),
  key: string = SAVE_STORAGE_KEY,
): boolean {
  if (!storage) {
    return false;
  }
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}
