import type { RopeLengths } from './types';

export const ROPE_MIN = 40;
export const ROPE_MAX = 160;
export const ROPE_TOTAL = 300;
export const ROPE_INITIAL: RopeLengths = [100, 100, 100];
export const DEMO_INITIAL: RopeLengths = [77, 125, 98];

export const BOARD_WIDTH = 360;
export const BOARD_HEIGHT = 510;
export const DEMO_WIDTH = 360;
export const DEMO_HEIGHT = 240;

export const LANE_X: readonly [number, number, number] = [67, 180, 293];
export const LANE_LABELS: readonly ['A', 'B', 'C'] = ['A', 'B', 'C'];

export const BOB_Y_OFFSET = 91;
export const BOB_Y_SCALE = 2.02;

export const DEMO_BOB_Y_OFFSET = 64;
export const DEMO_BOB_Y_SCALE = 0.85;

export const TRANSFER_STRIP_Y_MIN = 445;
export const TRANSFER_STRIP_X_MID = 180;
export const TRANSFER_STRIP_SENSITIVITY = 0.9;

export const INITIAL_LIVES = 3;
export const MAX_REVIVES_PER_RUN = 1;
export const REFERRAL_MIN_CLEARS_PROOF = 2;
export const MAX_DT_SECONDS = 0.05;
export const FLASH_DURATION_SECONDS = 1.15;
export const PERFECT_QUALITY_THRESHOLD = 0.85;
export const NEAR_TARGET_THRESHOLD = 12;

export const LOCK_HOLD_SECONDS = 0.4;
export const SPEED_BONUS_MAX = 8;
export const OVERDRIVE_COMBO_THRESHOLD = 5;
export const GOLDEN_PIN_FRACTION = 0.42;
export const TWIST_BANNER_SECONDS = 2.4;

export const TUTORIAL_BAND = 15;
export const TUTORIAL_TIMED_PERIOD = 8.0;
export const TUTORIAL_TARGETS: readonly [RopeLengths, RopeLengths, RopeLengths, RopeLengths] = [
  [142, 79, 79],
  [142, 56, 102],
  [74, 138, 88],
  [128, 72, 100],
];

export interface TutorialStepCopy {
  readonly title: string;
  readonly body: string;
}

export const TUTORIAL_STEPS: readonly [
  TutorialStepCopy,
  TutorialStepCopy,
  TutorialStepCopy,
  TutorialStepCopy,
] = [
  {
    title: 'Pull weight A down',
    body: 'Watch B and C rise — all three share one rope.',
  },
  {
    title: 'Slide the B ↔ C strip',
    body: 'Trade rope between B and C without moving A.',
  },
  {
    title: 'Align all three weights',
    body: 'Drag any weight or strip until all three turn green.',
  },
  {
    title: 'Beat the clock',
    body: 'Hold all three green for a moment to snap-clear early.',
  },
];

export const TUTORIAL_HINTS: readonly [string, string, string, string] = [
  TUTORIAL_STEPS[0].body,
  TUTORIAL_STEPS[1].body,
  TUTORIAL_STEPS[2].body,
  TUTORIAL_STEPS[3].body,
];

export const MODE_HINTS: Record<'normal' | 'expert' | 'practice', string> = {
  normal: 'Starts calm. Lock all 3 to snap-clear; pulley twists unlock as you climb.',
  expert: 'Starts calm. Lock all 3 to snap-clear; pulley twists unlock as you climb.',
  practice: 'Starts calm. Lock all 3 to snap-clear; pulley twists unlock as you climb.',
};

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  'worklet';
  return a + (b - a) * t;
}
