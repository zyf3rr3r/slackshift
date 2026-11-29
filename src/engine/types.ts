export type Mode = 'normal' | 'expert' | 'practice';

export type LaneIndex = 0 | 1 | 2;

export type PairIndex = 0 | 1;

export type RopeLengths = readonly [number, number, number];

export type AlignmentFlags = readonly [boolean, boolean, boolean];

export type GameStatus =
  | 'home'
  | 'playing'
  | 'paused'
  | 'over'
  | 'tutorial'
  | 'lessonDone';

export interface Gate {
  readonly number: number;
  readonly target: RopeLengths;
  readonly prevTarget: RopeLengths;
  readonly band: number;
  readonly period: number;
  readonly timer: number;
  readonly aligned: AlignmentFlags;
}

export interface FlashFeedback {
  readonly text: string;
  readonly good: boolean;
  readonly remaining: number;
}

export interface RunState {
  readonly status: GameStatus;
  readonly resumeStatus: 'playing' | 'tutorial' | null;
  readonly mode: Mode;
  readonly seed: number;
  readonly lengths: RopeLengths;
  readonly gate: Gate;
  readonly score: number;
  readonly clears: number;
  readonly misses: number;
  readonly combo: number;
  readonly lives: number;
  readonly elapsed: number;
  readonly tutorialStep: number;
  readonly flash: FlashFeedback | null;
  readonly runId: number;
  readonly isRetry: boolean;
}

export interface PairTransferResult {
  readonly lengths: RopeLengths;
  readonly actual: number;
}

export interface BobTransferResult {
  readonly lengths: RopeLengths;
  readonly consumed: number;
}

export type GameCommand =
  | { readonly type: 'startRun'; readonly mode: Mode; readonly seed: number; readonly isRetry?: boolean }
  | { readonly type: 'startTutorial' }
  | { readonly type: 'moveBob'; readonly lane: LaneIndex; readonly targetLength: number }
  | { readonly type: 'movePair'; readonly from: LaneIndex; readonly to: LaneIndex; readonly delta: number }
  | { readonly type: 'tick'; readonly dt: number }
  | { readonly type: 'pause' }
  | { readonly type: 'resume' }
  | { readonly type: 'goHome' };

export type EngineEvent =
  | { readonly type: 'runStarted'; readonly mode: Mode; readonly isRetry: boolean; readonly seed: number; readonly runId: number }
  | { readonly type: 'ropeMoved'; readonly consumed: number }
  | { readonly type: 'laneAligned'; readonly lane: LaneIndex }
  | {
      readonly type: 'gateCleared';
      readonly gate: number;
      readonly points: number;
      readonly quality: number;
      readonly perfect: boolean;
      readonly combo: number;
      readonly clears: number;
    }
  | {
      readonly type: 'gateMissed';
      readonly gate: number;
      readonly livesRemaining: number;
      readonly misses: number;
    }
  | {
      readonly type: 'runEnded';
      readonly mode: Mode;
      readonly score: number;
      readonly clears: number;
      readonly misses: number;
      readonly elapsed: number;
      readonly runId: number;
      readonly reason: 'out_of_lives' | 'abandoned';
    }
  | {
      readonly type: 'tutorialStepCompleted';
      readonly completedStep: number;
      readonly done: boolean;
    };

export interface StepResult {
  readonly state: RunState;
  readonly events: readonly EngineEvent[];
}

export interface BoardViewport {
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly logicalWidth: number;
  readonly logicalHeight: number;
  readonly scale: number;
  readonly fittedWidth: number;
  readonly fittedHeight: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

export type BoardHitTarget =
  | { readonly kind: 'bob'; readonly lane: LaneIndex; readonly offset: number }
  | { readonly kind: 'pair'; readonly pairIndex: PairIndex };
