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
export const MAX_DT_SECONDS = 0.05;
export const FLASH_DURATION_SECONDS = 1.05;
export const PERFECT_QUALITY_THRESHOLD = 0.85;
export const NEAR_TARGET_THRESHOLD = 12;

export const TUTORIAL_BAND = 8;
export const TUTORIAL_TARGETS: readonly [RopeLengths, RopeLengths, RopeLengths] = [
  [140, 80, 80],
  [100, 60, 140],
  [65, 150, 85],
];

export const TUTORIAL_HINTS: readonly [string, string, string] = [
  'Drag A down into its marked zone.',
  'Drag C down; notice the other weights move.',
  'Now align all three. Use the transfer strips if needed.',
];

export const MODE_HINTS: Record<'normal' | 'expert' | 'practice', string> = {
  normal: 'Starts calm. Builds speed and tighter gates every clear.',
  expert: 'Starts calm. Builds speed and tighter gates every clear.',
  practice: 'Starts calm. Builds speed and tighter gates every clear.',
};

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.max(min, Math.min(max, value));
}

export function lerp(a: number, b: number, t: number): number {
  'worklet';
  return a + (b - a) * t;
}
