import {
  ROPE_INITIAL,
  ROPE_MAX,
  ROPE_MIN,
  ROPE_TOTAL,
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
    let s = stepGame(state, { type: 'moveBob', lane: 0, targetLength: t[0] }).state;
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

  test('exact scoring milestones: 1st perfect=20, 2nd perfect=21, 11th perfect=30 (combo cap)', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 42,
    }).state;

    const pointsPerGate: number[] = [];
    for (let g = 0; g < 12; g++) {
      state = alignExactly(state);
      const res = expireGate(state);
      state = res.state;
      const cleared = res.events.find((e) => e.type === 'gateCleared');
      expect(cleared).toBeDefined();
      if (cleared && cleared.type === 'gateCleared') {
        expect(cleared.perfect).toBe(true);
        pointsPerGate.push(cleared.points);
      }
    }

    expect(pointsPerGate[0]).toBe(20); // 10 + 10 + 0
    expect(pointsPerGate[1]).toBe(21); // 10 + 10 + 1
    expect(pointsPerGate[10]).toBe(30); // 10 + 10 + 10 (cap)
    expect(pointsPerGate[11]).toBe(30); // remains capped at 30
  });

  test('exact band boundary succeeds with 10 points (not perfect) and just outside band misses', () => {
    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 100,
    }).state;

    // Place lane 0 at exact band boundary (target[0] + band), lane 1 at target[1] - band, lane 2 exact
    // Pick a safe direction inside [40, 160]
    const t = state.gate.target;
    const band = state.gate.band;
    const sign = t[0] + band <= 160 && t[1] - band >= 40 ? 1 : -1;
    state = alignExactly(state);
    state = stepGame(state, { type: 'movePair', from: 0, to: 1, delta: sign * band }).state;

    const res = expireGate(state);
    const cleared = res.events.find((e) => e.type === 'gateCleared');
    expect(cleared).toBeDefined();
    if (cleared && cleared.type === 'gateCleared') {
      expect(cleared.points).toBe(10);
      expect(cleared.perfect).toBe(false);
    }

    // Now test slightly outside band -> miss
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

  test('tutorial transitions preserve lengths across lessons and emit no run records', () => {
    let state = stepGame(createInitialState('normal'), { type: 'startTutorial' }).state;
    expect(state.status).toBe('tutorial');
    expect(state.tutorialStep).toBe(0);
    expect(state.gate.target).toEqual([140, 80, 80]);

    // Lesson 1: align A (140)
    const step1 = stepGame(state, { type: 'moveBob', lane: 0, targetLength: 140 });
    expect(step1.events.some((e) => e.type === 'tutorialStepCompleted')).toBe(true);
    expect(step1.state.tutorialStep).toBe(1);
    expect(step1.state.lengths[0]).toBeCloseTo(140, 8); // Lengths preserved!
    expect(step1.state.gate.target).toEqual([100, 60, 140]);

    // Lesson 2: align C (140)
    const step2 = stepGame(step1.state, { type: 'moveBob', lane: 2, targetLength: 140 });
    expect(step2.state.tutorialStep).toBe(2);
    expect(step2.state.gate.target).toEqual([65, 150, 85]);

    // Lesson 3: align all three [65, 150, 85]
    let s3 = stepGame(step2.state, { type: 'moveBob', lane: 0, targetLength: 65 }).state;
    const step3 = stepGame(s3, {
      type: 'movePair',
      from: 1,
      to: 2,
      delta: 150 - s3.lengths[1],
    });
    expect(step3.state.status).toBe('lessonDone');
    expect(step3.events.some((e) => e.type === 'runEnded')).toBe(false);
    expect(step3.events.some((e) => e.type === 'runStarted')).toBe(false);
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
