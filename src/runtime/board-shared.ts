import { makeMutable, type SharedValue } from 'react-native-reanimated';
import { LOCK_HOLD_SECONDS, ROPE_INITIAL, clamp, type RunState } from '../engine';

export interface BoardSharedValues {
  readonly len0: SharedValue<number>;
  readonly len1: SharedValue<number>;
  readonly len2: SharedValue<number>;
  readonly target0: SharedValue<number>;
  readonly target1: SharedValue<number>;
  readonly target2: SharedValue<number>;
  readonly band: SharedValue<number>;
  readonly aligned0: SharedValue<number>;
  readonly aligned1: SharedValue<number>;
  readonly aligned2: SharedValue<number>;
  readonly activeLane: SharedValue<number>;
  readonly activePair: SharedValue<number>;
  readonly pairDragOffset: SharedValue<number>;
  readonly timerFraction: SharedValue<number>;
  readonly lockProgress: SharedValue<number>;
  readonly goldenLane: SharedValue<number>;
  readonly clampedLane: SharedValue<number>;
  readonly driftLaneA: SharedValue<number>;
  readonly driftLaneB: SharedValue<number>;
  readonly overdrive: SharedValue<number>;
  readonly tutorialStep: SharedValue<number>;
  readonly reducedMotion: SharedValue<number>;
  readonly interactive: SharedValue<number>;
  readonly stripsEnabled: SharedValue<number>;
}

export interface DemoSharedValues {
  readonly len0: SharedValue<number>;
  readonly len1: SharedValue<number>;
  readonly len2: SharedValue<number>;
  readonly activeLane: SharedValue<number>;
  readonly reducedMotion: SharedValue<number>;
}

export function createBoardSharedValues(): BoardSharedValues {
  return {
    len0: makeMutable(ROPE_INITIAL[0]),
    len1: makeMutable(ROPE_INITIAL[1]),
    len2: makeMutable(ROPE_INITIAL[2]),
    target0: makeMutable(ROPE_INITIAL[0]),
    target1: makeMutable(ROPE_INITIAL[1]),
    target2: makeMutable(ROPE_INITIAL[2]),
    band: makeMutable(16),
    aligned0: makeMutable(0),
    aligned1: makeMutable(0),
    aligned2: makeMutable(0),
    activeLane: makeMutable(-1),
    activePair: makeMutable(-1),
    pairDragOffset: makeMutable(0),
    timerFraction: makeMutable(1),
    lockProgress: makeMutable(0),
    goldenLane: makeMutable(-1),
    clampedLane: makeMutable(-1),
    driftLaneA: makeMutable(-1),
    driftLaneB: makeMutable(-1),
    overdrive: makeMutable(0),
    tutorialStep: makeMutable(-1),
    reducedMotion: makeMutable(0),
    interactive: makeMutable(0),
    stripsEnabled: makeMutable(1),
  };
}

function syncTwistMeta(shared: BoardSharedValues, s: RunState): void {
  shared.goldenLane.value = s.gate.goldenLane ?? -1;
  shared.clampedLane.value = s.gate.clampedLane ?? -1;
  shared.driftLaneA.value = s.gate.drift ? s.gate.drift.laneA : -1;
  shared.driftLaneB.value = s.gate.drift ? s.gate.drift.laneB : -1;
  shared.overdrive.value = s.overdrive ? 1 : 0;
  shared.tutorialStep.value = s.status === 'tutorial' ? s.tutorialStep : -1;
}

export function syncBoardSharedFromState(shared: BoardSharedValues, s: RunState): void {
  shared.len0.value = s.lengths[0];
  shared.len1.value = s.lengths[1];
  shared.len2.value = s.lengths[2];
  shared.target0.value = s.gate.target[0];
  shared.target1.value = s.gate.target[1];
  shared.target2.value = s.gate.target[2];
  shared.band.value = s.gate.band;
  shared.aligned0.value = s.gate.aligned[0] ? 1 : 0;
  shared.aligned1.value = s.gate.aligned[1] ? 1 : 0;
  shared.aligned2.value = s.gate.aligned[2] ? 1 : 0;
  shared.lockProgress.value = clamp(s.gate.lockHold / LOCK_HOLD_SECONDS, 0, 1);
  shared.timerFraction.value =
    (s.status === 'tutorial' && s.tutorialStep < 3) || s.status === 'lessonDone'
      ? 1
      : clamp(s.gate.timer / Math.max(0.001, s.gate.period), 0, 1);
  shared.interactive.value = s.status === 'playing' || s.status === 'tutorial' ? 1 : 0;
  syncTwistMeta(shared, s);
}

export function syncBoardGateOnly(shared: BoardSharedValues, s: RunState): void {
  shared.target0.value = s.gate.target[0];
  shared.target1.value = s.gate.target[1];
  shared.target2.value = s.gate.target[2];
  shared.band.value = s.gate.band;
  shared.aligned0.value = s.gate.aligned[0] ? 1 : 0;
  shared.aligned1.value = s.gate.aligned[1] ? 1 : 0;
  shared.aligned2.value = s.gate.aligned[2] ? 1 : 0;
  shared.lockProgress.value = clamp(s.gate.lockHold / LOCK_HOLD_SECONDS, 0, 1);
  syncTwistMeta(shared, s);
}

export function syncBoardDynamicFrame(shared: BoardSharedValues, s: RunState): void {
  shared.target0.value = s.gate.target[0];
  shared.target1.value = s.gate.target[1];
  shared.target2.value = s.gate.target[2];
  shared.aligned0.value = s.gate.aligned[0] ? 1 : 0;
  shared.aligned1.value = s.gate.aligned[1] ? 1 : 0;
  shared.aligned2.value = s.gate.aligned[2] ? 1 : 0;
  shared.lockProgress.value = clamp(s.gate.lockHold / LOCK_HOLD_SECONDS, 0, 1);
  shared.timerFraction.value =
    s.status === 'tutorial' && s.tutorialStep < 3
      ? 1
      : clamp(s.gate.timer / Math.max(0.001, s.gate.period), 0, 1);
}

export function syncBoardPrefs(
  shared: BoardSharedValues,
  reducedMotion: boolean,
  stripsEnabled: boolean,
  interactive: boolean,
): void {
  shared.reducedMotion.value = reducedMotion ? 1 : 0;
  shared.stripsEnabled.value = stripsEnabled ? 1 : 0;
  shared.interactive.value = interactive ? 1 : 0;
}

export function setBoardTimerFraction(shared: BoardSharedValues, fraction: number): void {
  shared.timerFraction.value = fraction;
}
