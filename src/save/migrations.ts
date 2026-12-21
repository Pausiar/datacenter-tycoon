import { SIM_SCHEMA_VERSION } from '@/sim/contracts';
import type { GameState, SaveEnvelope } from '@/sim/types';

export const SCHEMA_VERSION = SIM_SCHEMA_VERSION;
export const APP_VERSION = '0.1.0';

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

type MigrationFn = (rawState: Record<string, unknown>) => Record<string, unknown>;

const MIGRATIONS: Record<number, MigrationFn> = {
  // Future migrations go here, e.g.:
  // 1: (state) => ({ ...state, schemaVersion: 2, ... }),
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function validateGameState(value: unknown): ValidationResult<GameState> {
  if (!isPlainObject(value)) {
    return { ok: false, error: 'GameState must be a plain object' };
  }

  if (!isFiniteNumber(value.schemaVersion)) {
    return { ok: false, error: 'Missing or invalid schemaVersion' };
  }

  if (typeof value.companyName !== 'string' || value.companyName.trim().length === 0) {
    return { ok: false, error: 'Missing or invalid companyName' };
  }

  if (value.locale !== 'es' && value.locale !== 'en') {
    return { ok: false, error: 'Invalid locale' };
  }

  if (!isPlainObject(value.rng) || !isFiniteNumber(value.rng.seed)) {
    return { ok: false, error: 'Invalid rng state' };
  }

  if (
    !isPlainObject(value.clock) ||
    !isFiniteNumber(value.clock.day) ||
    value.clock.day < 1 ||
    !isFiniteNumber(value.clock.tickInDay) ||
    value.clock.tickInDay < 0 ||
    !isFiniteNumber(value.clock.totalTicks) ||
    value.clock.totalTicks < 0 ||
    !isFiniteNumber(value.clock.minutesPerTick) ||
    value.clock.minutesPerTick <= 0
  ) {
    return { ok: false, error: 'Invalid clock state' };
  }

  if (value.activeFacilityId !== 'garage' && value.activeFacilityId !== 'nave-b1') {
    return { ok: false, error: 'Invalid activeFacilityId' };
  }

  if (!isPlainObject(value.facilities)) {
    return { ok: false, error: 'Invalid facilities object' };
  }

  if (!isPlainObject(value.facilities.garage) || !isPlainObject(value.facilities['nave-b1'])) {
    return { ok: false, error: 'Missing required facilities (garage, nave-b1)' };
  }

  if (!isPlainObject(value.economy) || !isFiniteNumber(value.economy.balanceEur)) {
    return { ok: false, error: 'Invalid economy state' };
  }

  if (!Array.isArray(value.servers) || !Array.isArray(value.templates) || !Array.isArray(value.racks)) {
    return { ok: false, error: 'Invalid hardware arrays (servers, templates, racks)' };
  }

  if (!Array.isArray(value.models) || !Array.isArray(value.ownedDatasetIds)) {
    return { ok: false, error: 'Invalid AI arrays (models, ownedDatasetIds)' };
  }

  if (!Array.isArray(value.rivals) || !Array.isArray(value.marketHistory)) {
    return { ok: false, error: 'Invalid market arrays (rivals, marketHistory)' };
  }

  if (!Array.isArray(value.availableOffers) || !Array.isArray(value.activeContracts)) {
    return { ok: false, error: 'Invalid contract arrays' };
  }

  if (!Array.isArray(value.notifications) || !isPlainObject(value.nextIds)) {
    return { ok: false, error: 'Invalid notifications or nextIds' };
  }

  if (!isPlainObject(value.inventory) || !isPlainObject(value.flags)) {
    return { ok: false, error: 'Invalid inventory or flags' };
  }

  if (!isFiniteNumber(value.reputation) || !isFiniteNumber(value.playerMarketSharePct)) {
    return { ok: false, error: 'Invalid reputation or playerMarketSharePct' };
  }

  return { ok: true, value: value as unknown as GameState };
}

export function migrateSaveEnvelope(raw: unknown): ValidationResult<SaveEnvelope> {
  if (!isPlainObject(raw)) {
    return { ok: false, error: 'Save payload must be a JSON object' };
  }

  const version = raw.schemaVersion;
  if (!isFiniteNumber(version) || !Number.isInteger(version) || version < 1) {
    return { ok: false, error: 'Invalid or missing save schemaVersion' };
  }

  if (version > SCHEMA_VERSION) {
    return {
      ok: false,
      error: `Save schemaVersion ${version} is newer than supported version ${SCHEMA_VERSION}`,
    };
  }

  if (!isPlainObject(raw.state)) {
    return { ok: false, error: 'Missing or invalid save state object' };
  }

  let currentVersion = version;
  let currentState: Record<string, unknown> = structuredClone(raw.state);

  while (currentVersion < SCHEMA_VERSION) {
    const migrate = MIGRATIONS[currentVersion];
    if (!migrate) {
      return {
        ok: false,
        error: `No migration path from schemaVersion ${currentVersion} to ${SCHEMA_VERSION}`,
      };
    }
    currentState = migrate(currentState);
    currentVersion += 1;
  }

  currentState.schemaVersion = SCHEMA_VERSION;

  const validatedState = validateGameState(currentState);
  if (!validatedState.ok) {
    return validatedState;
  }

  return {
    ok: true,
    value: {
      schemaVersion: SCHEMA_VERSION,
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : APP_VERSION,
      savedAtIso:
        typeof raw.savedAtIso === 'string' ? raw.savedAtIso : new Date().toISOString(),
      state: validatedState.value,
    },
  };
}

export function createSaveEnvelope(state: GameState): SaveEnvelope {
  return {
    schemaVersion: SCHEMA_VERSION,
    appVersion: APP_VERSION,
    savedAtIso: new Date().toISOString(),
    state: structuredClone(state),
  };
}
