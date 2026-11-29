import { NEAR_TARGET_THRESHOLD, ROPE_INITIAL } from './constants';
import { nextRandom, nextRandomRange } from './rng';
import { movePair } from './transfers';
import type { AlignmentFlags, Gate, LaneIndex, Mode, RopeLengths } from './types';

export function computeDifficulty(mode: Mode, clears: number): number {
  const safeClears = Math.max(0, Math.floor(clears));
  return (mode === 'expert' ? 3 : 0) + Math.min(12, Math.floor(safeClears / 3));
}

export function computeBand(difficulty: number): number {
  return Math.max(6, 21 - difficulty * 1.05);
}

export function computePeriod(difficulty: number): number {
  return Math.max(1.75, 4.35 - difficulty * 0.18);
}

export function computeAligned(
  lengths: RopeLengths,
  target: RopeLengths,
  band: number,
): AlignmentFlags {
  'worklet';
  return [
    Math.abs(lengths[0] - target[0]) <= band,
    Math.abs(lengths[1] - target[1]) <= band,
    Math.abs(lengths[2] - target[2]) <= band,
  ];
}

export interface GenerateGateInput {
  readonly currentLengths: RopeLengths;
  readonly prevTarget: RopeLengths;
  readonly prevGateNumber: number;
  readonly mode: Mode;
  readonly clears: number;
  readonly seed: number;
}

export interface GenerateGateOutput {
  readonly gate: Gate;
  readonly seed: number;
}

/**
 * Generates the next deterministic gate using the exact PRNG draw order and fallback
 * from reference/slackshift-2.html.
 */
export function generateGate(input: GenerateGateInput): GenerateGateOutput {
  const d = computeDifficulty(input.mode, input.clears);
  let target: RopeLengths = [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]];
  let seed = input.seed >>> 0;
  const steps = 2 + Math.floor(d / 2);

  for (let step = 0; step < steps; step++) {
    const laneDraw = nextRandom(seed);
    seed = laneDraw.seed;
    const j = Math.floor(laneDraw.value * 3) as LaneIndex;
    const k = ((j + 1) % 3) as LaneIndex;

    const deltaDraw = nextRandomRange(seed, -52 - d * 2, 52 + d * 2);
    seed = deltaDraw.seed;

    target = movePair(target, j, k, deltaDraw.value).lengths;
  }

  const tooClose =
    Math.abs(target[0] - input.currentLengths[0]) < NEAR_TARGET_THRESHOLD &&
    Math.abs(target[1] - input.currentLengths[1]) < NEAR_TARGET_THRESHOLD &&
    Math.abs(target[2] - input.currentLengths[2]) < NEAR_TARGET_THRESHOLD;

  if (tooClose) {
    target = movePair(target, 0, 1, target[0] < 105 ? 35 : -35).lengths;
  }

  const band = computeBand(d);
  const period = computePeriod(d);

  return {
    seed,
    gate: {
      number: input.prevGateNumber + 1,
      target,
      prevTarget: input.prevTarget,
      band,
      period,
      timer: period,
      aligned: [false, false, false],
    },
  };
}
