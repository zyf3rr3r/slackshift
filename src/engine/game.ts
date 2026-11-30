import {
  FLASH_DURATION_SECONDS,
  GOLDEN_PIN_FRACTION,
  INITIAL_LIVES,
  LOCK_HOLD_SECONDS,
  MAX_DT_SECONDS,
  MAX_REVIVES_PER_RUN,
  OVERDRIVE_COMBO_THRESHOLD,
  PERFECT_QUALITY_THRESHOLD,
  ROPE_INITIAL,
  ROPE_MAX,
  ROPE_MIN,
  ROPE_TOTAL,
  SPEED_BONUS_MAX,
  TUTORIAL_BAND,
  TUTORIAL_TARGETS,
  TUTORIAL_TIMED_PERIOD,
  TWIST_BANNER_SECONDS,
  clamp,
} from './constants';
import { applyGateDrift, computeAligned, generateGate } from './gates';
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
  SeenTwists,
  StepResult,
  TwistBanner,
  TwistKind,
} from './types';

function createEmptySeenTwists(): SeenTwists {
  return {
    golden: false,
    clamped: false,
    drifting: false,
    overdrive: false,
  };
}

function createIdleGate(): Gate {
  return {
    number: 0,
    target: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    baseTarget: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    prevTarget: [ROPE_INITIAL[0], ROPE_INITIAL[1], ROPE_INITIAL[2]],
    band: 16,
    period: 3,
    timer: 3,
    lockHold: 0,
    aligned: [false, false, false],
    twist: 'none',
    goldenLane: null,
    clampedLane: null,
    drift: null,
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
    overdrive: false,
    lives: INITIAL_LIVES,
    elapsed: 0,
    revivesUsed: 0,
    tutorialStep: 0,
    flash: null,
    twistBanner: null,
    seenTwists: createEmptySeenTwists(),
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

function buildStep1PairTarget(lengths: RopeLengths): RopeLengths {
  const a = clamp(Math.round(lengths[0]), 125, 155);
  const rem = ROPE_TOTAL - a;
  const lowB = clamp(Math.round(rem * 0.34), ROPE_MIN + 6, ROPE_MAX - 6);
  const highB = clamp(Math.round(rem * 0.66), ROPE_MIN + 6, ROPE_MAX - 6);
  const b = Math.abs(lowB - lengths[1]) >= Math.abs(highB - lengths[1]) ? lowB : highB;
  const c = ROPE_TOTAL - a - b;
  return [a, b, c];
}

function twistBannerCopy(twist: TwistKind): { title: string; subtitle: string } {
  switch (twist) {
    case 'golden':
      return {
        title: 'GOLDEN PIN UNLOCKED',
        subtitle: 'Hit the inner gold center for 2× points & +1 life.',
      };
    case 'clamped':
      return {
        title: 'CLAMPED PULLEY UNLOCKED',
        subtitle: 'Locked pulleys cannot be dragged — pull other lanes.',
      };
    case 'drifting':
      return {
        title: 'DRIFTING GATES UNLOCKED',
        subtitle: 'Track the sliding zones and hold steady to lock.',
      };
    case 'overdrive':
      return {
        title: 'OVERDRIVE ×2',
        subtitle: '5+ combo streak doubles every gate clear.',
      };
  }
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

  const allAligned = nextAligned[0] && nextAligned[1] && nextAligned[2];
  let nextState: RunState = {
    ...state,
    lengths: nextLengths,
    gate: {
      ...state.gate,
      lockHold: allAligned ? state.gate.lockHold : 0,
      aligned: nextAligned,
    },
  };

  if (nextState.status === 'tutorial') {
    const step = nextState.tutorialStep;
    const completed =
      (step === 0 && nextAligned[0]) ||
      (step === 1 && allAligned) ||
      (step === 2 && allAligned);

    if (completed) {
      const nextStep = step + 1;
      events.push({
        type: 'tutorialStepCompleted',
        completedStep: step,
        done: false,
      });

      let nextTarget: RopeLengths = TUTORIAL_TARGETS[nextStep] ?? TUTORIAL_TARGETS[3];
      if (nextStep === 1) {
        nextTarget = buildStep1PairTarget(nextLengths);
      }

      const isTimedStep = nextStep === 3;
      const period = isTimedStep ? TUTORIAL_TIMED_PERIOD : 1;

      nextState = {
        ...nextState,
        tutorialStep: nextStep,
        flash: null,
        gate: {
          ...nextState.gate,
          number: nextStep + 1,
          prevTarget: nextState.gate.target,
          target: nextTarget,
          baseTarget: nextTarget,
          period,
          timer: period,
          lockHold: 0,
          aligned: computeAligned(nextLengths, nextTarget, TUTORIAL_BAND),
        },
      };
    }
  }

  return { state: nextState, events };
}

function finalizeGateClear(
  state: RunState,
  gate: Gate,
  elapsed: number,
  remainingTimer: number,
  lockedEarly: boolean,
  decayedBanner: TwistBanner | null,
  decayedSeen: SeenTwists,
): StepResult {
  const errors: readonly [number, number, number] = [
    Math.abs(state.lengths[0] - gate.target[0]),
    Math.abs(state.lengths[1] - gate.target[1]),
    Math.abs(state.lengths[2] - gate.target[2]),
  ];
  const maxErr = Math.max(errors[0], errors[1], errors[2]);
  const quality = clamp(1 - maxErr / gate.band, 0, 1);

  const clears = state.clears + 1;
  const combo = state.combo + 1;
  const overdrive = combo >= OVERDRIVE_COMBO_THRESHOLD;
  const speedBonus = lockedEarly
    ? Math.round(clamp(remainingTimer / Math.max(0.001, gate.period), 0, 1) * SPEED_BONUS_MAX)
    : 0;

  const goldenHit =
    gate.twist === 'golden' &&
    gate.goldenLane !== null &&
    Math.abs(state.lengths[gate.goldenLane] - gate.target[gate.goldenLane]) <=
      Math.max(4, gate.band * GOLDEN_PIN_FRACTION);

  const multiplier = (overdrive ? 2 : 1) * (goldenHit ? 2 : 1);
  const basePoints = 10 + Math.round(quality * 10) + Math.min(10, combo - 1) + speedBonus;
  const points = basePoints * multiplier;
  const perfect = quality > PERFECT_QUALITY_THRESHOLD;

  const lifeRestored = goldenHit && state.lives < INITIAL_LIVES;
  const lives = lifeRestored ? Math.min(INITIAL_LIVES, state.lives + 1) : state.lives;

  let flashLabel = 'Clear';
  if (lifeRestored) flashLabel = 'Golden +1 Life';
  else if (goldenHit) flashLabel = 'Golden ×2';
  else if (overdrive) flashLabel = 'Overdrive';
  else if (lockedEarly) flashLabel = 'Snap Clear';
  else if (perfect) flashLabel = 'Perfect';

  const flash: FlashFeedback = {
    text: `${flashLabel}  +${points}`,
    good: true,
    remaining: FLASH_DURATION_SECONDS,
  };

  const events: EngineEvent[] = [
    {
      type: 'gateCleared',
      gate: gate.number,
      points,
      quality,
      perfect,
      combo,
      clears,
      lockedEarly,
      speedBonus,
      goldenHit,
      lifeRestored,
      overdrive,
    },
  ];

  const nextGateOut = generateGate({
    currentLengths: state.lengths,
    prevTarget: gate.target,
    prevGateNumber: gate.number,
    mode: state.mode,
    clears,
    seed: state.seed,
    prevTwist: gate.twist,
  });

  let seenTwists = decayedSeen;
  let twistBanner = decayedBanner;

  const nextTwist = nextGateOut.gate.twist;
  if (nextTwist !== 'none' && !seenTwists[nextTwist]) {
    seenTwists = { ...seenTwists, [nextTwist]: true };
    const copy = twistBannerCopy(nextTwist);
    twistBanner = { ...copy, remaining: TWIST_BANNER_SECONDS };
    events.push({ type: 'twistIntroduced', twist: nextTwist });
  } else if (overdrive && !seenTwists.overdrive) {
    seenTwists = { ...seenTwists, overdrive: true };
    const copy = twistBannerCopy('overdrive');
    twistBanner = { ...copy, remaining: TWIST_BANNER_SECONDS };
    events.push({ type: 'twistIntroduced', twist: 'overdrive' });
  }

  return {
    state: {
      ...state,
      elapsed,
      score: state.score + points,
      clears,
      combo,
      overdrive,
      lives,
      seed: nextGateOut.seed,
      gate: nextGateOut.gate,
      flash,
      twistBanner,
      seenTwists,
    },
    events,
  };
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
          overdrive: false,
          lives: INITIAL_LIVES,
          elapsed: 0,
          revivesUsed: 0,
          tutorialStep: 0,
          flash: null,
          twistBanner: null,
          seenTwists: createEmptySeenTwists(),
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
      const target = TUTORIAL_TARGETS[0];
      return {
        state: {
          ...state,
          status: 'tutorial',
          resumeStatus: null,
          lengths,
          gate: {
            number: 1,
            target,
            baseTarget: target,
            prevTarget: lengths,
            band: TUTORIAL_BAND,
            period: 1,
            timer: 1,
            lockHold: 0,
            aligned: [false, false, false],
            twist: 'none',
            goldenLane: null,
            clampedLane: null,
            drift: null,
          },
          score: 0,
          clears: 0,
          misses: 0,
          combo: 0,
          overdrive: false,
          lives: INITIAL_LIVES,
          elapsed: 0,
          revivesUsed: 0,
          tutorialStep: 0,
          flash: null,
          twistBanner: null,
          seenTwists: createEmptySeenTwists(),
          isRetry: false,
        },
        events,
      };
    }

    case 'syncLengths': {
      if (state.status !== 'playing' && state.status !== 'tutorial') {
        return { state, events: [] };
      }
      const next = command.lengths;
      if (
        !Number.isFinite(next[0]) ||
        !Number.isFinite(next[1]) ||
        !Number.isFinite(next[2])
      ) {
        return { state, events: [] };
      }
      const clamped: RopeLengths = [
        clamp(next[0], ROPE_MIN, ROPE_MAX),
        clamp(next[1], ROPE_MIN, ROPE_MAX),
        clamp(next[2], ROPE_MIN, ROPE_MAX),
      ];
      if (Math.abs(clamped[0] + clamped[1] + clamped[2] - ROPE_TOTAL) > 0.5) {
        return { state, events: [] };
      }
      const moved =
        Math.abs(clamped[0] - state.lengths[0]) +
        Math.abs(clamped[1] - state.lengths[1]) +
        Math.abs(clamped[2] - state.lengths[2]);
      return applyMovement(state, clamped, moved);
    }

    case 'moveBob': {
      if (state.status !== 'playing' && state.status !== 'tutorial') {
        return { state, events: [] };
      }
      if (state.status === 'playing' && state.gate.clampedLane === command.lane) {
        return {
          state,
          events: [{ type: 'clampedBlocked', lane: command.lane }],
        };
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
      if (!Number.isFinite(command.dt) || command.dt <= 0) {
        return { state, events: [] };
      }
      const dt = clamp(command.dt, 0, MAX_DT_SECONDS);

      // Step 4 of interactive tutorial: timed practice gate with 0.4s early lock-in & retry safety
      if (state.status === 'tutorial') {
        if (state.tutorialStep !== 3) {
          return { state, events: [] };
        }

        const nextFlash: FlashFeedback | null =
          state.flash && state.flash.remaining - dt > 0
            ? { ...state.flash, remaining: state.flash.remaining - dt }
            : null;
        const aligned = computeAligned(state.lengths, state.gate.target, state.gate.band);
        const allAligned = aligned[0] && aligned[1] && aligned[2];
        const nextLockHold = allAligned
          ? state.gate.lockHold + dt
          : Math.max(0, state.gate.lockHold - dt * 2.5);
        const nextTimer = state.gate.timer - dt;

        if (nextLockHold >= LOCK_HOLD_SECONDS || (nextTimer <= 0 && allAligned)) {
          return {
            state: {
              ...state,
              status: 'lessonDone',
              tutorialStep: TUTORIAL_TARGETS.length,
              flash: null,
              gate: {
                ...state.gate,
                timer: Math.max(0, nextTimer),
                lockHold: LOCK_HOLD_SECONDS,
                aligned,
              },
            },
            events: [{ type: 'tutorialStepCompleted', completedStep: 3, done: true }],
          };
        }

        if (nextTimer <= 0) {
          return {
            state: {
              ...state,
              flash: {
                text: 'Almost! Hold all three green.',
                good: false,
                remaining: FLASH_DURATION_SECONDS,
              },
              gate: {
                ...state.gate,
                timer: TUTORIAL_TIMED_PERIOD,
                lockHold: 0,
                aligned,
              },
            },
            events: [],
          };
        }

        return {
          state: {
            ...state,
            flash: nextFlash,
            gate: {
              ...state.gate,
              timer: nextTimer,
              lockHold: nextLockHold,
              aligned,
            },
          },
          events: [],
        };
      }

      if (state.status !== 'playing') {
        return { state, events: [] };
      }

      const elapsed = state.elapsed + dt;
      const nextFlash: FlashFeedback | null =
        state.flash && state.flash.remaining - dt > 0
          ? { ...state.flash, remaining: state.flash.remaining - dt }
          : null;
      const nextBanner: TwistBanner | null =
        state.twistBanner && state.twistBanner.remaining - dt > 0
          ? { ...state.twistBanner, remaining: state.twistBanner.remaining - dt }
          : null;

      const driftedGate = applyGateDrift(state.gate, dt);
      const nextAligned = computeAligned(state.lengths, driftedGate.target, driftedGate.band);
      const allAligned = nextAligned[0] && nextAligned[1] && nextAligned[2];
      const nextLockHold = allAligned
        ? driftedGate.lockHold + dt
        : Math.max(0, driftedGate.lockHold - dt * 2.5);

      const nextTimer = driftedGate.timer - dt;
      const updatedGate: Gate = {
        ...driftedGate,
        timer: nextTimer,
        lockHold: nextLockHold,
        aligned: nextAligned,
      };

      // Instant 0.40s lock-in clear!
      if (nextLockHold >= LOCK_HOLD_SECONDS) {
        return finalizeGateClear(
          state,
          updatedGate,
          elapsed,
          Math.max(0, nextTimer),
          true,
          nextBanner,
          state.seenTwists,
        );
      }

      if (nextTimer > 0) {
        return {
          state: {
            ...state,
            elapsed,
            flash: nextFlash,
            twistBanner: nextBanner,
            gate: updatedGate,
          },
          events: [],
        };
      }

      // Gate deadline reached: evaluate once cleanly
      if (allAligned) {
        return finalizeGateClear(
          state,
          updatedGate,
          elapsed,
          0,
          false,
          nextBanner,
          state.seenTwists,
        );
      }

      const misses = state.misses + 1;
      const combo = 0;
      const overdrive = false;
      const lives = state.mode === 'practice' ? state.lives : Math.max(0, state.lives - 1);
      const flash: FlashFeedback = {
        text: 'Missed alignment',
        good: false,
        remaining: FLASH_DURATION_SECONDS,
      };

      const events: EngineEvent[] = [
        {
          type: 'gateMissed',
          gate: state.gate.number,
          livesRemaining: lives,
          misses,
        },
      ];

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
            overdrive,
            lives,
            flash,
            twistBanner: null,
            gate: {
              ...updatedGate,
              timer: 0,
              lockHold: 0,
            },
          },
          events,
        };
      }

      const nextGateOut = generateGate({
        currentLengths: state.lengths,
        prevTarget: updatedGate.target,
        prevGateNumber: updatedGate.number,
        mode: state.mode,
        clears: state.clears,
        seed: state.seed,
        prevTwist: updatedGate.twist,
      });

      return {
        state: {
          ...state,
          elapsed,
          misses,
          combo,
          overdrive,
          lives,
          seed: nextGateOut.seed,
          gate: nextGateOut.gate,
          flash,
          twistBanner: nextBanner,
        },
        events,
      };
    }

    case 'revive': {
      if (state.status !== 'over' || state.revivesUsed >= MAX_REVIVES_PER_RUN) {
        return { state, events: [] };
      }
      const nextRevives = state.revivesUsed + 1;
      const nextGateOut = generateGate({
        currentLengths: state.lengths,
        prevTarget: state.gate.target,
        prevGateNumber: state.gate.number,
        mode: state.mode,
        clears: state.clears,
        seed: state.seed,
        prevTwist: state.gate.twist,
      });

      return {
        state: {
          ...state,
          status: 'playing',
          resumeStatus: null,
          lives: 1,
          combo: 0,
          overdrive: false,
          revivesUsed: nextRevives,
          seed: nextGateOut.seed,
          gate: nextGateOut.gate,
          flash: {
            text: 'Revived! +1 Life',
            good: true,
            remaining: FLASH_DURATION_SECONDS,
          },
          twistBanner: null,
        },
        events: [
          {
            type: 'runRevived',
            runId: state.runId,
            revivesUsed: nextRevives,
          },
        ],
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
          twistBanner: null,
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
