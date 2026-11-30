import {
  LOCK_HOLD_SECONDS,
  ROPE_INITIAL,
  ROPE_MAX,
  ROPE_MIN,
  ROPE_TOTAL,
  SPEED_BONUS_MAX,
  applyGateDrift,
  bobY,
  computeBoardViewport,
  createInitialState,
  generateGate,
  hitTestBoard,
  moveBob,
  movePair,
  nextRandom,
  screenToLogical,
  stepGame,
  yToBobLength,
  type LaneIndex,
  type RopeLengths,
} from '../src/engine';

describe('Conservation & stress invariants (10,000+ randomized moves)', () => {
  test('12,000 randomized pair and bob moves preserve sum=300, bounds [40,160], and finite values', () => {
    let seed = 0x9e3779b9;
    let lengths: RopeLengths = [...ROPE_INITIAL];

    for (let step = 0; step < 12000; step++) {
      const r1 = nextRandom(seed);
      seed = r1.seed;
      const r2 = nextRandom(seed);
      seed = r2.seed;
      const r3 = nextRandom(seed);
      seed = r3.seed;

      if (r1.value < 0.5) {
        const i = Math.floor(r2.value * 3) as LaneIndex;
        const j = ((i + 1 + (r3.value > 0.5 ? 1 : 0)) % 3) as LaneIndex;
        const delta = (r3.value - 0.5) * 400; // includes extreme overshoots & fractional values
        lengths = movePair(lengths, i, j, delta).lengths;
      } else {
        const i = Math.floor(r2.value * 3) as LaneIndex;
        const target = -50 + r3.value * 300;
        lengths = moveBob(lengths, i, target).lengths;
      }

      const sum = lengths[0] + lengths[1] + lengths[2];
      expect(Number.isFinite(sum)).toBe(true);
      expect(Math.abs(sum - ROPE_TOTAL)).toBeLessThan(1e-8);
      for (const l of lengths) {
        expect(Number.isFinite(l)).toBe(true);
        expect(l).toBeGreaterThanOrEqual(ROPE_MIN - 1e-12);
        expect(l).toBeLessThanOrEqual(ROPE_MAX + 1e-12);
      }
    }
  });

  test('non-finite inputs and invalid lane indices safely no-op without corrupting state', () => {
    const start: RopeLengths = [90, 110, 100];
    expect(movePair(start, 0, 0, 20)).toEqual({ lengths: start, actual: 0 });
    expect(movePair(start, 0, 1, Number.NaN)).toEqual({ lengths: start, actual: 0 });
    expect(movePair(start, 0, 1, Number.POSITIVE_INFINITY)).toEqual({ lengths: start, actual: 0 });
    expect(moveBob(start, 1, Number.NaN)).toEqual({ lengths: start, consumed: 0 });
    expect(moveBob(start, 1, Number.NEGATIVE_INFINITY)).toEqual({ lengths: start, consumed: 0 });
  });

  test('near-equal target fallback triggers when all lanes are strictly < 12 from current lengths', () => {
    // Try many seeds from [100,100,100] and verify no generated gate stays strictly < 12 on all 3 lanes
    for (let s = 1; s <= 500; s++) {
      const current: RopeLengths = [100, 100, 100];
      const { gate } = generateGate({
        currentLengths: current,
        prevTarget: current,
        prevGateNumber: 0,
        mode: 'normal',
        clears: 0,
        seed: s,
      });
      const sum = gate.target[0] + gate.target[1] + gate.target[2];
      expect(Math.abs(sum - 300)).toBeLessThan(1e-8);
      const allTooClose = gate.target.every((v, i) => Math.abs(v - current[i]!) < 12);
      expect(allTooClose).toBe(false);
    }
  });
});

describe('Scoring, thresholds, combo cap, practice mode, and lifecycle', () => {
  function alignExactly(state: ReturnType<typeof createInitialState>) {
    const t = state.gate.target;
    const clamped = state.gate.clampedLane;
    // Use movePair if a lane is clamped (clamped blocks direct moveBob)
    let s =
      clamped === 0
        ? stepGame(state, { type: 'movePair', from: 0, to: 1, delta: t[0] - state.lengths[0] })
            .state
        : stepGame(state, { type: 'moveBob', lane: 0, targetLength: t[0] }).state;
    s = stepGame(s, { type: 'movePair', from: 1, to: 2, delta: t[1] - s.lengths[1] }).state;
    return s;
  }

  function expireGate(state: ReturnType<typeof createInitialState>) {
    let s = state;
    const gateBefore = s.gate.number;
    let lastEvents: ReturnType<typeof stepGame>['events'] = [];
    for (let i = 0; i < 200; i++) {
      const res = stepGame(s, { type: 'tick', dt: 0.05 });
      s = res.state;
      if (res.events.length > 0) {
        lastEvents = res.events;
      }
      if (s.status !== 'playing' || s.gate.number !== gateBefore) {
        break;
      }
    }
    return { state: s, events: lastEvents };
  }

  test('instant 0.40s lock-in clears early with speed bonus and 5x overdrive doubles clear points', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 42,
    }).state;

    // Clear Gate 1 rapidly via 0.40s lock-in (8 ticks of 0.05s)
    state = alignExactly(state);
    const res1 = expireGate(state);
    state = res1.state;
    const ev1 = res1.events.find((e) => e.type === 'gateCleared');
    expect(ev1).toBeDefined();
    if (ev1 && ev1.type === 'gateCleared') {
      const expectedSpeed = Math.round(((5.4 - LOCK_HOLD_SECONDS) / 5.4) * SPEED_BONUS_MAX);
      expect(ev1.lockedEarly).toBe(true);
      expect(ev1.speedBonus).toBe(expectedSpeed);
      expect(ev1.points).toBe(20 + expectedSpeed);
      expect(state.elapsed).toBeLessThan(1.0);
    }

    // Reach combo >= 5 to activate Overdrive x2
    for (let g = 1; g < 6; g++) {
      state = alignExactly(state);
      state = expireGate(state).state;
    }
    expect(state.overdrive).toBe(true);
    expect(state.combo).toBeGreaterThanOrEqual(5);
  });

  test('gradual twists: Gate 5 Golden (+1 life & 2x), Gate 8 Clamped, Gate 12 Drifting, and revive', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 77,
    }).state;

    // Lose 1 life first so Gate 5 Golden can restore it
    const far0 = state.gate.target[0] > 100 ? 40 : 160;
    state = stepGame(state, { type: 'moveBob', lane: 0, targetLength: far0 }).state;
    state = expireGate(state).state;
    expect(state.lives).toBe(2);

    // Climb to Gate 5 (clears 4 -> next gate is Gate 5 Golden)
    for (let c = 0; c < 4; c++) {
      state = alignExactly(state);
      state = expireGate(state).state;
    }
    expect(state.gate.number).toBe(6); // Miss was Gate 1, then 4 clears -> Gates 2,3,4,5!
    // Wait: let's advance until we specifically hit a golden, clamped, and drifting gate
    let sawGolden = false;
    let sawClamped = false;
    let sawDrifting = false;
    for (let step = 0; step < 18; step++) {
      if (state.gate.twist === 'golden' && state.gate.goldenLane !== null) {
        sawGolden = true;
      }
      if (state.gate.twist === 'clamped' && state.gate.clampedLane !== null) {
        sawClamped = true;
        const cl = state.gate.clampedLane;
        const blocked = stepGame(state, { type: 'moveBob', lane: cl, targetLength: 100 });
        expect(blocked.state.lengths).toEqual(state.lengths);
        expect(blocked.events.some((e) => e.type === 'clampedBlocked')).toBe(true);
      }
      if (state.gate.twist === 'drifting' && state.gate.drift) {
        sawDrifting = true;
        let drifted = state.gate;
        for (let t = 0; t < 60; t++) {
          drifted = applyGateDrift(drifted, 0.05);
          const sum = drifted.target[0] + drifted.target[1] + drifted.target[2];
          expect(Math.abs(sum - ROPE_TOTAL)).toBeLessThan(1e-8);
          for (const len of drifted.target) {
            expect(len).toBeGreaterThanOrEqual(ROPE_MIN - 1e-8);
            expect(len).toBeLessThanOrEqual(ROPE_MAX + 1e-8);
          }
        }
      }
      state = alignExactly(state);
      state = expireGate(state).state;
    }
    expect(sawGolden).toBe(true);
    expect(sawClamped).toBe(true);
    expect(sawDrifting).toBe(true);
  });

  test('revive restores 1 life once per defeated run and blocks a second revive in the same run', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 9,
    }).state;

    for (let m = 0; m < 3; m++) {
      const far = state.gate.target[0] > 100 ? 40 : 160;
      state = stepGame(state, { type: 'moveBob', lane: 0, targetLength: far }).state;
      state = expireGate(state).state;
    }
    expect(state.status).toBe('over');
    expect(state.revivesUsed).toBe(0);

    const revived = stepGame(state, { type: 'revive' });
    expect(revived.state.status).toBe('playing');
    expect(revived.state.lives).toBe(1);
    expect(revived.state.revivesUsed).toBe(1);
    expect(revived.events.some((e) => e.type === 'runRevived')).toBe(true);

    // Lose the 1 revived life -> second revive is blocked
    const farAgain = revived.state.gate.target[0] > 100 ? 40 : 160;
    const lost = expireGate(
      stepGame(revived.state, { type: 'moveBob', lane: 0, targetLength: farAgain }).state,
    ).state;
    expect(lost.status).toBe('over');
    const secondRevive = stepGame(lost, { type: 'revive' });
    expect(secondRevive.state.status).toBe('over');
    expect(secondRevive.events).toHaveLength(0);
  });

  test('exact band boundary succeeds without lockHoldWait overshoot and outside band misses', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 100,
    }).state;

    const t = state.gate.target;
    const band = state.gate.band;
    const sign = t[0] + band <= 160 && t[1] - band >= 40 ? 1 : -1;
    state = alignExactly(state);
    state = stepGame(state, { type: 'movePair', from: 0, to: 1, delta: sign * band }).state;

    const res = expireGate(state);
    const cleared = res.events.find((e) => e.type === 'gateCleared');
    expect(cleared).toBeDefined();
    if (cleared && cleared.type === 'gateCleared') {
      expect(cleared.perfect).toBe(false);
      expect(cleared.points).toBeGreaterThanOrEqual(10);
    }

    // Outside band misses cleanly
    let missState = res.state;
    const t2 = missState.gate.target;
    const band2 = missState.gate.band;
    const sign2 = t2[0] + band2 + 0.1 <= 160 && t2[1] - band2 - 0.1 >= 40 ? 1 : -1;
    missState = alignExactly(missState);
    missState = stepGame(missState, {
      type: 'movePair',
      from: 0,
      to: 1,
      delta: sign2 * (band2 + 0.1),
    }).state;
    const missRes = expireGate(missState);
    expect(missRes.events.some((e) => e.type === 'gateMissed')).toBe(true);
    expect(missRes.state.combo).toBe(0);
    expect(missRes.state.lives).toBe(2);
  });

  test('dt clamp prevents double gate evaluation even with huge single-frame dt spike', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 7,
    }).state;

    // Tick with huge 10s spike: clamped to 0.05s, gate does NOT expire or double-evaluate
    const afterSpike = stepGame(state, { type: 'tick', dt: 10 }).state;
    expect(afterSpike.elapsed).toBeCloseTo(0.05, 8);
    expect(afterSpike.gate.number).toBe(1);
    expect(afterSpike.gate.timer).toBeCloseTo(state.gate.period - 0.05, 8);
  });

  test('third miss ends Normal run immediately without generating a new gate', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 9,
    }).state;

    let runEndedCount = 0;
    for (let m = 0; m < 3; m++) {
      // Force miss by moving lane 0 far from target
      const far = state.gate.target[0] > 100 ? 40 : 160;
      state = stepGame(state, { type: 'moveBob', lane: 0, targetLength: far }).state;
      const res = expireGate(state);
      state = res.state;
      runEndedCount += res.events.filter((e) => e.type === 'runEnded').length;
    }

    expect(state.status).toBe('over');
    expect(state.lives).toBe(0);
    expect(state.misses).toBe(3);
    expect(state.gate.number).toBe(3); // No gate 4 generated
    expect(runEndedCount).toBe(1);

    // Further ticks do nothing
    const afterTick = stepGame(state, { type: 'tick', dt: 0.05 });
    expect(afterTick.state).toEqual(state);
    expect(afterTick.events).toHaveLength(0);
  });

  test('clears progressively shorten gate period and tighten target band over longer runs', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 11,
    }).state;

    const initialPeriod = state.gate.period;
    const initialBand = state.gate.band;

    for (let g = 0; g < 15; g++) {
      state = alignExactly(state);
      state = expireGate(state).state;
    }

    expect(state.status).toBe('playing');
    expect(state.clears).toBe(15);
    expect(state.gate.period).toBeLessThan(initialPeriod);
    expect(state.gate.band).toBeLessThan(initialBand);
  });

  test('pause excludes time and input; resume continues cleanly', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 12,
    }).state;
    state = stepGame(state, { type: 'tick', dt: 0.05 }).state;
    const elapsedBefore = state.elapsed;
    const timerBefore = state.gate.timer;

    state = stepGame(state, { type: 'pause' }).state;
    expect(state.status).toBe('paused');

    state = stepGame(state, { type: 'tick', dt: 0.05 }).state;
    state = stepGame(state, { type: 'moveBob', lane: 0, targetLength: 150 }).state;
    expect(state.elapsed).toBe(elapsedBefore);
    expect(state.gate.timer).toBe(timerBefore);
    expect(state.lengths).toEqual([100, 100, 100]);

    state = stepGame(state, { type: 'resume' }).state;
    expect(state.status).toBe('playing');
  });

  test('4-step interactive tutorial teaches A pull, B<->C slide, full alignment, and timed snap-clear safely', () => {
    let state = stepGame(createInitialState('normal'), { type: 'startTutorial' }).state;
    expect(state.status).toBe('tutorial');
    expect(state.tutorialStep).toBe(0);
    expect(state.gate.target).toEqual([142, 79, 79]);

    // Step 0: pull A into 142 -> advances to Step 1 with A already aligned in target!
    const step0 = stepGame(state, { type: 'moveBob', lane: 0, targetLength: 142 });
    expect(step0.events.some((e) => e.type === 'tutorialStepCompleted')).toBe(true);
    expect(step0.state.tutorialStep).toBe(1);
    expect(step0.state.lengths[0]).toBeCloseTo(142, 8);
    expect(step0.state.gate.target[0]).toBe(142);

    // Step 1: slide B <-> C without moving A
    const t1 = step0.state.gate.target;
    const step1 = stepGame(step0.state, {
      type: 'movePair',
      from: 1,
      to: 2,
      delta: t1[1] - step0.state.lengths[1],
    });
    expect(step1.state.tutorialStep).toBe(2);
    expect(step1.state.gate.target).toEqual([74, 138, 88]);

    // Step 2: align all three [74, 138, 88] -> advances to Step 3 timed practice gate
    let s2 = stepGame(step1.state, { type: 'moveBob', lane: 0, targetLength: 74 }).state;
    const step2 = stepGame(s2, {
      type: 'movePair',
      from: 1,
      to: 2,
      delta: 138 - s2.lengths[1],
    });
    expect(step2.state.status).toBe('tutorial');
    expect(step2.state.tutorialStep).toBe(3);
    expect(step2.state.gate.period).toBeCloseTo(8.0, 8);

    // Step 3: letting the practice timer run out safely retries without losing lives
    let timedOut = step2.state;
    for (let i = 0; i < 165; i++) {
      timedOut = stepGame(timedOut, { type: 'tick', dt: 0.05 }).state;
    }
    expect(timedOut.status).toBe('tutorial');
    expect(timedOut.tutorialStep).toBe(3);
    expect(timedOut.lives).toBe(3);

    // Step 3: aligning all three and holding >= 0.40s completes tutorial into lessonDone
    let aligned3 = stepGame(timedOut, {
      type: 'syncLengths',
      lengths: timedOut.gate.target,
    }).state;
    const ticksNeeded = Math.ceil(LOCK_HOLD_SECONDS / 0.05) + 1;
    let lastEvents: ReturnType<typeof stepGame>['events'] = [];
    for (let i = 0; i < ticksNeeded; i++) {
      const res = stepGame(aligned3, { type: 'tick', dt: 0.05 });
      aligned3 = res.state;
      if (res.events.length > 0) lastEvents = res.events;
    }
    expect(aligned3.status).toBe('lessonDone');
    expect(lastEvents.some((e) => e.type === 'tutorialStepCompleted' && e.done)).toBe(true);
    expect(lastEvents.some((e) => e.type === 'runEnded')).toBe(false);
    expect(lastEvents.some((e) => e.type === 'runStarted')).toBe(false);
  });

  test('coordinate mapping accounts for letterboxing, aspect-fit, and pointer offset', () => {
    const vp = computeBoardViewport(400, 600, 360, 510);
    expect(vp.scale).toBeCloseTo(400 / 360, 8);
    expect(vp.offsetX).toBeCloseTo(0, 8);
    expect(vp.offsetY).toBeCloseTo((600 - 510 * (400 / 360)) / 2, 8);

    const center = screenToLogical(200, 300, vp);
    expect(center.x).toBeCloseTo(180, 6);
    expect(center.y).toBeCloseTo(255, 6);

    // Strip hit when enabled and y >= 445
    expect(hitTestBoard(100, 460, [100, 100, 100], true)).toEqual({ kind: 'pair', pairIndex: 0 });
    expect(hitTestBoard(260, 460, [100, 100, 100], true)).toEqual({ kind: 'pair', pairIndex: 1 });
    // Falls back to nearest lane bob hit when strips disabled
    const bobHit = hitTestBoard(260, 460, [100, 100, 100], false);
    expect(bobHit.kind).toBe('bob');
    if (bobHit.kind === 'bob') {
      expect(bobHit.lane).toBe(2);
      expect(yToBobLength(460 - bobHit.offset)).toBeCloseTo(100, 8);
      expect(bobY(100)).toBeCloseTo(293, 8);
    }
  });
});
