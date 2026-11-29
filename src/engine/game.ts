import {
  FLASH_DURATION_SECONDS,
  INITIAL_LIVES,
  MAX_DT_SECONDS,
  PERFECT_QUALITY_THRESHOLD,
  ROPE_INITIAL,
  TUTORIAL_BAND,
  TUTORIAL_TARGETS,
  clamp,
} from './constants';
import { computeAligned, generateGate } from './gates';
import { normalizeSeed } from './rng';
import { moveBob, movePair } from './transfers';
import type {
  EngineEvent,
  FlashFeedback,
  GameCommand,
  Gate,
  LaneIndex,
  Mode,
  RopeLengths,
  RunState,
  StepResult,
} from './types';

function createIdleGate(): Gate {
  return {
    number: 0,
    target: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    prevTarget: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    band: 16,
    period: 3,
    timer: 3,
    aligned: [false, false, false],
  };
}

export function createInitialState(mode: Mode = 'normal'): RunState {
  return {
    status: 'home',
    resumeStatus: null,
    mode,
    seed: 1,
    lengths: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    gate: createIdleGate(),
    score: 0,
    clears: 0,
    misses: 0,
    combo: 0,
    lives: INITIAL_LIVES,
    elapsed: 0,
    tutorialStep: 0,
    flash: null,
    runId: 0,
    isRetry: false,
  };
}

function isActiveRun(state: RunState): boolean {
  return (
    state.status === 'playing' ||
    (state.status === 'paused' && state.resumeStatus === 'playing')
  );
}

function maybeAbandonEvent(state: RunState): EngineEvent | null {
  if (!isActiveRun(state)) {
    return null;
  }
  return {
    type: 'runEnded',
    mode: state.mode,
    score: state.score,
    clears: state.clears,
    misses: state.misses,
    elapsed: state.elapsed,
    runId: state.runId,
    reason: 'abandoned',
  };
}

function applyMovement(
  state: RunState,
  nextLengths: RopeLengths,
  movedAmount: number,
): StepResult {
  const events: EngineEvent[] = [];
  if (Math.abs(movedAmount) > 0) {
    events.push({ type: 'ropeMoved', consumed: Math.abs(movedAmount) });
  }

  const nextAligned = computeAligned(nextLengths, state.gate.target, state.gate.band);
  for (let i = 0; i < 3; i++) {
    const lane = i as LaneIndex;
    if (nextAligned[lane] && !state.gate.aligned[lane]) {
      events.push({ type: 'laneAligned', lane });
    }
  }

  let nextState: RunState = {
    ...state,
    lengths: nextLengths,
    gate: {
      ...state.gate,
      aligned: nextAligned,
    },
  };

  if (nextState.status === 'tutorial') {
    const step = nextState.tutorialStep;
    const completed =
      (step === 0 && nextAligned[0]) ||
      (step === 1 && nextAligned[2]) ||
      (step === 2 && nextAligned[0] && nextAligned[1] && nextAligned[2]);

    if (completed) {
      const nextStep = step + 1;
      const done = nextStep >= TUTORIAL_TARGETS.length;
      events.push({
        type: 'tutorialStepCompleted',
        completedStep: step,
        done,
      });

      if (done) {
        nextState = {
          ...nextState,
          status: 'lessonDone',
          tutorialStep: TUTORIAL_TARGETS.length,
        };
      } else {
        const nextTarget = TUTORIAL_TARGETS[nextStep] ?? TUTORIAL_TARGETS[2];
        nextState = {
          ...nextState,
          tutorialStep: nextStep,
          gate: {
            ...nextState.gate,
            number: nextStep + 1,
            prevTarget: nextState.gate.target,
            target: nextTarget,
            aligned: [false, false, false],
          },
        };
      }
    }
  }

  return { state: nextState, events };
}

export function stepGame(state: RunState, command: GameCommand): StepResult {
  switch (command.type) {
    case 'startRun': {
      const events: EngineEvent[] = [];
      const abandoned = maybeAbandonEvent(state);
      if (abandoned) {
        events.push(abandoned);
      }

      const initialSeed = normalizeSeed(command.seed);
      const runId = state.runId + 1;
      const isRetry = Boolean(command.isRetry);
      const lengths: RopeLengths = [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]];
      const generated = generateGate({
        currentLengths: lengths,
        prevTarget: lengths,
        prevGateNumber: 0,
        mode: command.mode,
        clears: 0,
        seed: initialSeed,
      });

      events.push({
        type: 'runStarted',
        mode: command.mode,
        isRetry,
        seed: initialSeed,
        runId,
      });

      return {
        state: {
          status: 'playing',
          resumeStatus: null,
          mode: command.mode,
          seed: generated.seed,
          lengths,
          gate: generated.gate,
          score: 0,
          clears: 0,
          misses: 0,
          combo: 0,
          lives: INITIAL_LIVES,
          elapsed: 0,
          tutorialStep: 0,
          flash: null,
          runId,
          isRetry,
        },
        events,
      };
    }

    case 'startTutorial': {
      const events: EngineEvent[] = [];
      const abandoned = maybeAbandonEvent(state);
      if (abandoned) {
        events.push(abandoned);
      }

      const lengths: RopeLengths = [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]];
      return {
        state: {
          ...state,
          status: 'tutorial',
          resumeStatus: null,
          lengths,
          gate: {
            number: 1,
            target: TUTORIAL_TARGETS[0],
            prevTarget: lengths,
            band: TUTORIAL_BAND,
            period: 1,
            timer: 1,
            aligned: [false, false, false],
          },
          score: 0,
          clears: 0,
          misses: 0,
          combo: 0,
          lives: INITIAL_LIVES,
          elapsed: 0,
          tutorialStep: 0,
          flash: null,
          isRetry: false,
        },
        events,
      };
    }

    case 'moveBob': {
      if (state.status !== 'playing' && state.status !== 'tutorial') {
        return { state, events: [] };
      }
      const moved = moveBob(state.lengths, command.lane, command.targetLength);
      return applyMovement(state, moved.lengths, moved.consumed);
    }

    case 'movePair': {
      if (state.status !== 'playing' && state.status !== 'tutorial') {
        return { state, events: [] };
      }
      const moved = movePair(state.lengths, command.from, command.to, command.delta);
      return applyMovement(state, moved.lengths, moved.actual);
    }

    case 'tick': {
      if (state.status !== 'playing') {
        return { state, events: [] };
      }
      if (!Number.isFinite(command.dt) || command.dt <= 0) {
        return { state, events: [] };
      }

      const dt = clamp(command.dt, 0, MAX_DT_SECONDS);
      const elapsed = state.elapsed + dt;
      const nextFlash: FlashFeedback | null =
        state.flash && state.flash.remaining - dt > 0
          ? { ...state.flash, remaining: state.flash.remaining - dt }
          : null;

      const nextTimer = state.gate.timer - dt;
      if (nextTimer > 0) {
        return {
          state: {
            ...state,
            elapsed,
            flash: nextFlash,
            gate: {
              ...state.gate,
              timer: nextTimer,
            },
          },
          events: [],
        };
      }

      // Gate deadline reached: evaluate exactly once, no carry-over to next gate.
      const errors: readonly [number, number, number] = [
        Math.abs(state.lengths[0] - state.gate.target[0]),
        Math.abs(state.lengths[1] - state.gate.target[1]),
        Math.abs(state.lengths[2] - state.gate.target[2]),
      ];
      const ok =
        errors[0] <= state.gate.band &&
        errors[1] <= state.gate.band &&
        errors[2] <= state.gate.band;
      const maxErr = Math.max(errors[0], errors[1], errors[2]);
      const quality = clamp(1 - maxErr / state.gate.band, 0, 1);

      const events: EngineEvent[] = [];

      if (ok) {
        const clears = state.clears + 1;
        const combo = state.combo + 1;
        const points = 10 + Math.round(quality * 10) + Math.min(10, combo - 1);
        const score = state.score + points;
        const perfect = quality > PERFECT_QUALITY_THRESHOLD;
        const flash: FlashFeedback = {
          text: `${perfect ? 'Perfect' : 'Clear'}  +${points}`,
          good: true,
          remaining: FLASH_DURATION_SECONDS,
        };

        events.push({
          type: 'gateCleared',
          gate: state.gate.number,
          points,
          quality,
          perfect,
          combo,
          clears,
        });

        const nextGate = generateGate({
          currentLengths: state.lengths,
          prevTarget: state.gate.target,
          prevGateNumber: state.gate.number,
          mode: state.mode,
          clears,
          seed: state.seed,
        });

        return {
          state: {
            ...state,
            elapsed,
            score,
            clears,
            combo,
            seed: nextGate.seed,
            gate: nextGate.gate,
            flash,
          },
          events,
        };
      }

      const misses = state.misses + 1;
      const combo = 0;
      const lives = state.mode === 'practice' ? state.lives : Math.max(0, state.lives - 1);
      const flash: FlashFeedback = {
        text: 'Missed alignment',
        good: false,
        remaining: FLASH_DURATION_SECONDS,
      };

      events.push({
        type: 'gateMissed',
        gate: state.gate.number,
        livesRemaining: lives,
        misses,
      });

      if (lives <= 0 && state.mode !== 'practice') {
        events.push({
          type: 'runEnded',
          mode: state.mode,
          score: state.score,
          clears: state.clears,
          misses,
          elapsed,
          runId: state.runId,
          reason: 'out_of_lives',
        });

        return {
          state: {
            ...state,
            status: 'over',
            elapsed,
            misses,
            combo,
            lives,
            flash,
            gate: {
              ...state.gate,
              timer: 0,
            },
          },
          events,
        };
      }

      const nextGate = generateGate({
        currentLengths: state.lengths,
        prevTarget: state.gate.target,
        prevGateNumber: state.gate.number,
        mode: state.mode,
        clears: state.clears,
        seed: state.seed,
      });

      return {
        state: {
          ...state,
          elapsed,
          misses,
          combo,
          lives,
          seed: nextGate.seed,
          gate: nextGate.gate,
          flash,
        },
        events,
      };
    }

    case 'pause': {
      if (state.status !== 'playing' && state.status !== 'tutorial') {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          status: 'paused',
          resumeStatus: state.status,
        },
        events: [],
      };
    }

    case 'resume': {
      if (state.status !== 'paused' || state.resumeStatus === null) {
        return { state, events: [] };
      }
      return {
        state: {
          ...state,
          status: state.resumeStatus,
          resumeStatus: null,
        },
        events: [],
      };
    }

    case 'goHome': {
      const events: EngineEvent[] = [];
      const abandoned = maybeAbandonEvent(state);
      if (abandoned) {
        events.push(abandoned);
      }
      return {
        state: {
          ...state,
          status: 'home',
          resumeStatus: null,
          flash: null,
        },
        events,
      };
    }
  }
}

export function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
