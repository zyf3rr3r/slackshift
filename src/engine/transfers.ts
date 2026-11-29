import { ROPE_MAX, ROPE_MIN, clamp } from './constants';
import type { BobTransferResult, LaneIndex, PairTransferResult, RopeLengths } from './types';

export function isValidLaneIndex(index: number): index is LaneIndex {
  'worklet';
  return index === 0 || index === 1 || index === 2;
}

export function isValidRopeLengths(lengths: readonly number[]): lengths is RopeLengths {
  return (
    lengths.length === 3 &&
    Number.isFinite(lengths[0]) &&
    Number.isFinite(lengths[1]) &&
    Number.isFinite(lengths[2])
  );
}

/**
 * Signed, conservative pair transfer between distinct lanes i and j.
 * Exact formula from reference/slackshift-2.html:
 * d = clamp(delta, max(40 - a, b - 160), min(160 - a, b - 40))
 * len[i] += d; len[j] -= d; return d
 */
export function movePair(
  lengths: RopeLengths,
  i: LaneIndex,
  j: LaneIndex,
  delta: number,
): PairTransferResult {
  'worklet';
  if (!isValidLaneIndex(i) || !isValidLaneIndex(j) || i === j || !Number.isFinite(delta)) {
    return { lengths: [lengths[0], lengths[1], lengths[2]], actual: 0 };
  }

  const a = lengths[i];
  const b = lengths[j];
  const minDelta = Math.max(ROPE_MIN - a, b - ROPE_MAX);
  const maxDelta = Math.min(ROPE_MAX - a, b - ROPE_MIN);
  const d = clamp(delta, minDelta, maxDelta);

  const next: [number, number, number] = [lengths[0], lengths[1], lengths[2]];
  next[i] = a + d;
  next[j] = b - d;

  return { lengths: next, actual: d };
}

/**
 * Direct bob drag with exact asymmetric redistribution order from reference/slackshift-2.html:
 * delta = clamp(target, 40, 160) - len[i]
 * j = (i + 1) % 3; k = (i + 2) % 3
 * d = movePair(i, j, delta / 2)
 * d += movePair(i, k, delta - d)
 * movePair(i, j, delta - d)
 */
export function moveBob(
  lengths: RopeLengths,
  i: LaneIndex,
  target: number,
): BobTransferResult {
  'worklet';
  if (!isValidLaneIndex(i) || !Number.isFinite(target)) {
    return { lengths: [lengths[0], lengths[1], lengths[2]], consumed: 0 };
  }

  const delta = clamp(target, ROPE_MIN, ROPE_MAX) - lengths[i];
  const j = ((i + 1) % 3) as LaneIndex;
  const k = ((i + 2) % 3) as LaneIndex;

  const first = movePair(lengths, i, j, delta / 2);
  const second = movePair(first.lengths, i, k, delta - first.actual);
  const d = first.actual + second.actual;
  const third = movePair(second.lengths, i, j, delta - d);

  return {
    lengths: third.lengths,
    consumed: d + third.actual,
  };
}
