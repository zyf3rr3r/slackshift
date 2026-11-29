import { lerp } from './constants';

export interface RandomDraw {
  readonly seed: number;
  readonly value: number;
}

/**
 * Deterministic LCG matching reference/slackshift-2.html:
 * seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
 * return seed / 4294967296;
 */
export function normalizeSeed(seed: number): number {
  if (!Number.isFinite(seed)) {
    return 1;
  }
  return seed >>> 0;
}

export function nextRandom(seed: number): RandomDraw {
  const next = (Math.imul(seed >>> 0, 1664525) + 1013904223) >>> 0;
  return {
    seed: next,
    value: next / 4294967296,
  };
}

export function nextRandomRange(seed: number, min: number, max: number): RandomDraw {
  const draw = nextRandom(seed);
  return {
    seed: draw.seed,
    value: lerp(min, max, draw.value),
  };
}

export function createRuntimeSeed(nowMs: number, entropyFloat: number): number {
  const safeNow = Number.isFinite(nowMs) ? Math.floor(nowMs) : 1;
  const safeEntropy = Number.isFinite(entropyFloat)
    ? Math.floor(Math.max(0, Math.min(0.999999999, entropyFloat)) * 4294967296)
    : 0;
  return (safeNow ^ safeEntropy) >>> 0;
}
