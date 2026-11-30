import { NEAR_TARGET_THRESHOLD, ROPE_INITIAL, clamp } from './constants';
import { nextRandom, nextRandomRange } from './rng';
import { movePair } from './transfers';
import type {
  AlignmentFlags,
  Gate,
  GateDriftSpec,
  GateTwist,
  LaneIndex,
  Mode,
  RopeLengths,
} from './types';

export function computeDifficulty(_mode: Mode, clears: number): number {
  const safeClears = Math.max(0, Math.floor(clears));
  return Math.min(18, safeClears * 0.45);
}

export function computeBand(difficulty: number): number {
  return Math.max(6, 23 - difficulty * 0.95);
}

export function computePeriod(difficulty: number): number {
  return Math.max(1.75, 5.4 - difficulty * 0.205);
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

export function applyGateDrift(gate: Gate, dt: number): Gate {
  if (!gate.drift || !Number.isFinite(dt) || dt <= 0) {
    return gate;
  }

  const phase = gate.drift.phase + gate.drift.speed * dt;
  const offset = Math.sin(phase) * gate.drift.amplitude;
  const nextTarget: [number, number, number] = [
    gate.baseTarget[0],
    gate.baseTarget[1],
    gate.baseTarget[2],
  ];
  const { laneA, laneB } = gate.drift;
  nextTarget[laneA] = gate.baseTarget[laneA] + offset;
  nextTarget[laneB] = gate.baseTarget[laneB] - offset;

  return {
    ...gate,
    target: nextTarget,
    drift: {
      ...gate.drift,
      phase,
    },
  };
}

export interface GenerateGateInput {
  readonly currentLengths: RopeLengths;
  readonly prevTarget: RopeLengths;
  readonly prevGateNumber: number;
  readonly mode: Mode;
  readonly clears: number;
  readonly seed: number;
  readonly prevTwist?: GateTwist;
}

export interface GenerateGateOutput {
  readonly gate: Gate;
  readonly seed: number;
}

function buildDriftSpec(
  target: RopeLengths,
  seedIn: number,
  difficulty: number,
): { target: RopeLengths; drift: GateDriftSpec; seed: number } {
  const pairRoll = nextRandom(seedIn);
  let seed = pairRoll.seed;
  const laneA: LaneIndex = pairRoll.value < 0.5 ? 0 : 1;
  const laneB: LaneIndex = (laneA + 1) as LaneIndex;

  let base: [number, number, number] = [target[0], target[1], target[2]];
  let maxAmp = Math.min(
    base[laneA] - 48,
    152 - base[laneA],
    base[laneB] - 48,
    152 - base[laneB],
    18,
  );

  // Recenter the drifting pair smoothly toward 100 if near rope extremes so it has room to glide
  if (maxAmp < 10) {
    const recentered = movePair(base, laneA, laneB, (100 - base[laneA]) * 0.55).lengths;
    base = [recentered[0], recentered[1], recentered[2]];
    maxAmp = Math.min(
      base[laneA] - 48,
      152 - base[laneA],
      base[laneB] - 48,
      152 - base[laneB],
      18,
    );
  }

  const amplitude = clamp(maxAmp, 8, 16);
  const phaseRoll = nextRandom(seed);
  seed = phaseRoll.seed;
  const dir = phaseRoll.value < 0.5 ? 1 : -1;
  const speed = dir * (1.25 + difficulty * 0.045);

  return {
    target: base,
    drift: {
      laneA,
      laneB,
      amplitude,
      speed,
      phase: 0,
    },
    seed,
  };
}

/**
 * Generates the next deterministic gate using the PRNG draw order and gradual
 * mechanical twists unlocked at Gates 5, 8, and 12+.
 */
export function generateGate(input: GenerateGateInput): GenerateGateOutput {
  const d = computeDifficulty(input.mode, input.clears);
  let target: RopeLengths = [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]];
  let seed = input.seed >>> 0;
  const steps = 2 + Math.floor(d / 3);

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

  const gateNumber = input.prevGateNumber + 1;
  const band = computeBand(d);
  const period = computePeriod(d);

  // Determine gradual twist (guaranteed debuts at Gates 5, 8, 12; deterministic mix thereafter)
  let twist: GateTwist = 'none';
  if (gateNumber === 5) {
    twist = 'golden';
  } else if (gateNumber === 8) {
    twist = 'clamped';
  } else if (gateNumber === 12) {
    twist = 'drifting';
  } else if (gateNumber > 5) {
    const pool: GateTwist[] = ['golden'];
    if (gateNumber > 8) pool.push('clamped');
    if (gateNumber > 12) pool.push('drifting');

    const roll = nextRandom(seed);
    seed = roll.seed;
    const twistChance = gateNumber >= 12 ? 0.45 : 0.36;
    if (roll.value < twistChance) {
      const filtered = pool.filter((t) => t !== input.prevTwist);
      const candidates = filtered.length > 0 ? filtered : pool;
      const pick = nextRandom(seed);
      seed = pick.seed;
      twist = candidates[Math.floor(pick.value * candidates.length)] ?? 'golden';
    }
  }

  let goldenLane: LaneIndex | null = null;
  let clampedLane: LaneIndex | null = null;
  let drift: GateDriftSpec | null = null;

  if (twist === 'golden') {
    const laneRoll = nextRandom(seed);
    seed = laneRoll.seed;
    goldenLane = Math.floor(laneRoll.value * 3) as LaneIndex;
  } else if (twist === 'clamped') {
    const laneRoll = nextRandom(seed);
    seed = laneRoll.seed;
    clampedLane = Math.floor(laneRoll.value * 3) as LaneIndex;
  } else if (twist === 'drifting') {
    const built = buildDriftSpec(target, seed, d);
    target = built.target;
    drift = built.drift;
    seed = built.seed;
  }

  return {
    seed,
    gate: {
      number: gateNumber,
      target,
      baseTarget: target,
      prevTarget: input.prevTarget,
      band,
      period,
      timer: period,
      lockHold: 0,
      aligned: [false, false, false],
      twist,
      goldenLane,
      clampedLane,
      drift,
    },
  };
}
