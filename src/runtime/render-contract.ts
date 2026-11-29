import type { AlignmentFlags, FlashFeedback, LaneIndex, PairIndex, RopeLengths } from '../engine';
import type { ThemeId } from '../theme';

export interface Particle {
  readonly x: number;
  readonly y: number;
  readonly vx: number;
  readonly vy: number;
  readonly remaining: number;
  readonly good: boolean;
}

export interface BoardRenderSnapshot {
  readonly lengths: RopeLengths;
  readonly target: RopeLengths;
  readonly band: number;
  readonly aligned: AlignmentFlags;
  readonly activeLane: LaneIndex | null;
  readonly activePair: PairIndex | null;
  readonly pairDragOffset: number;
  readonly stripsEnabled: boolean;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly themeId: ThemeId;
  readonly flash: FlashFeedback | null;
  readonly isTutorial: boolean;
  readonly particles: readonly Particle[];
}

export interface DemoRenderSnapshot {
  readonly lengths: RopeLengths;
  readonly activeLane: LaneIndex | null;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly themeId: ThemeId;
}
