import type { RngState } from './types';

const DEFAULT_SEED = 20261221;

export function createRngState(seed: number = DEFAULT_SEED): RngState {
  return { seed: seed >>> 0 };
}

/**
 * Deterministic Mulberry32 PRNG step.
 * Returns a float in [0, 1) and the next serializable RNG state.
 */
export function nextRandom(rng: RngState): { value: number; next: RngState } {
  const nextSeed = (rng.seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(nextSeed ^ (nextSeed >>> 15), 1 | nextSeed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return { value, next: { seed: nextSeed } };
}

export function randomRange(
  rng: RngState,
  min: number,
  max: number,
): { value: number; next: RngState } {
  const { value, next } = nextRandom(rng);
  return { value: min + value * (max - min), next };
}

export function randomInt(
  rng: RngState,
  minInclusive: number,
  maxInclusive: number,
): { value: number; next: RngState } {
  const { value, next } = nextRandom(rng);
  const span = maxInclusive - minInclusive + 1;
  return { value: minInclusive + Math.floor(value * span), next };
}

export function pickOne<T>(
  rng: RngState,
  items: readonly T[],
): { value: T; next: RngState } {
  if (items.length === 0) {
    throw new Error('Cannot pick from an empty array');
  }
  const { value: index, next } = randomInt(rng, 0, items.length - 1);
  return { value: items[index], next };
}
