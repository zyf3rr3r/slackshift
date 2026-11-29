import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  computeBand,
  computeDifficulty,
  computePeriod,
  createInitialState,
  generateGate,
  moveBob,
  movePair,
  stepGame,
  type LaneIndex,
  type Mode,
  type RopeLengths,
} from '../src/engine';

interface PairVector {
  before: [number, number, number];
  i: LaneIndex;
  j: LaneIndex;
  delta: number;
  after: [number, number, number];
  actual: number;
}

interface BobVector {
  before: [number, number, number];
  i: LaneIndex;
  target: number;
  after: [number, number, number];
}

interface GateVector {
  mode: Mode;
  clears: number;
  seed: number;
  before: [number, number, number];
  target: [number, number, number];
  band: number;
  period: number;
  seedAfter: number;
}

interface ParityFixtures {
  pair: PairVector[];
  bob: BobVector[];
  gates: GateVector[];
}

const REFERENCE_DIR = path.resolve(__dirname, '../reference');
const FIXTURES: ParityFixtures = JSON.parse(
  fs.readFileSync(path.join(REFERENCE_DIR, 'parity-fixtures.json'), 'utf8'),
);

describe('Reference integrity (SHA-256)', () => {
  test('all immutable reference artifacts match reference/SHA256SUMS.txt', () => {
    const sums = fs
      .readFileSync(path.join(REFERENCE_DIR, 'SHA256SUMS.txt'), 'utf8')
      .trim()
      .split(/\r?\n/);

    expect(sums.length).toBe(3);
    for (const line of sums) {
      const match = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
      expect(match).not.toBeNull();
      const expected = match![1]!.toLowerCase();
      const file = match![2]!.trim();
      const actual = crypto
        .createHash('sha256')
        .update(fs.readFileSync(path.join(REFERENCE_DIR, file)))
        .digest('hex')
        .toLowerCase();
      expect(actual).toBe(expected);
    }
  });
});

describe('Parity fixtures (all 189 vectors from reference/parity-fixtures.json)', () => {
  test('fixture counts match specification (60 pair, 84 bob, 45 gates)', () => {
    expect(FIXTURES.pair).toHaveLength(60);
    expect(FIXTURES.bob).toHaveLength(84);
    expect(FIXTURES.gates).toHaveLength(45);
  });

  test('all 60 movePair vectors match within 1e-8', () => {
    for (const v of FIXTURES.pair) {
      const res = movePair(v.before, v.i, v.j, v.delta);
      expect(Math.abs(res.actual - v.actual)).toBeLessThanOrEqual(1e-8);
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(res.lengths[k]! - v.after[k]!)).toBeLessThanOrEqual(1e-8);
      }
    }
  });

  test('all 84 moveBob vectors match within 1e-8 (exact asymmetric redistribution)', () => {
    for (const v of FIXTURES.bob) {
      const res = moveBob(v.before, v.i, v.target);
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(res.lengths[k]! - v.after[k]!)).toBeLessThanOrEqual(1e-8);
      }
    }
  });

  test('all 45 gate generation vectors match target, band, period, and exact seedAfter', () => {
    for (const v of FIXTURES.gates) {
      const res = generateGate({
        currentLengths: v.before,
        prevTarget: [100, 100, 100],
        prevGateNumber: 0,
        mode: v.mode,
        clears: v.clears,
        seed: v.seed,
      });

      expect(res.seed).toBe(v.seedAfter);
      expect(Math.abs(res.gate.band - v.band)).toBeLessThanOrEqual(1e-8);
      expect(Math.abs(res.gate.period - v.period)).toBeLessThanOrEqual(1e-8);
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(res.gate.target[k]! - v.target[k]!)).toBeLessThanOrEqual(1e-8);
      }
    }
  });
});

describe('Multi-gate sequence parity against reference/slackshift-2.html', () => {
  test('15-gate seeded run matches HTML reference engine gate-for-gate and score-for-score', () => {
    const htmlLines = fs
      .readFileSync(path.join(REFERENCE_DIR, 'slackshift-2.html'), 'utf8')
      .split('\n');

    const ctx = vm.createContext({ Math });
    vm.runInContext(
      `const clamp=(v,a,b)=>Math.max(a,Math.min(b,v)),lerp=(a,b,t)=>a+(b-a)*t,SL={min:40,max:160,total:300};
       let seed=1337,mode='normal',clears=0,misses=0,combo=0,score=0,lives=3,state='playing';
       ${htmlLines.slice(11, 14).join('\n')}
       this.runSequence = () => {
         const s = initSlack();
         const log = [];
         for (let step = 0; step < 15; step++) {
           if (step % 5 !== 4) {
             // Align near target with deterministic small offset
             const target = s.target;
             moveBob(s, 0, target[0]);
             movePair(s, 1, 2, target[1] - s.len[1]);
           } else {
             // Deliberate miss
             moveBob(s, 0, s.target[0] > 100 ? 40 : 160);
           }
           const errors = s.len.map((x,i) => Math.abs(x - s.target[i]));
           const ok = errors.every(x => x <= s.band);
           const quality = clamp(1 - Math.max(...errors) / s.band, 0, 1);
           if (ok) {
             clears++; combo++;
             score += 10 + Math.round(quality * 10) + Math.min(10, combo - 1);
           } else {
             misses++; combo = 0; lives--;
           }
           log.push({
             gate: s.gate,
             target: [...s.target],
             band: s.band,
             period: s.period,
             score, clears, misses, combo, lives, seed
           });
           if (lives <= 0) break;
           makeGate(s);
         }
         return log;
       };`,
      ctx,
    );

    const expectedLog = (ctx as unknown as {
      runSequence: () => {
        gate: number;
        target: RopeLengths;
        band: number;
        period: number;
        score: number;
        clears: number;
        misses: number;
        combo: number;
        lives: number;
        seed: number;
      }[];
    }).runSequence();

    let state = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 1337,
    }).state;

    for (let step = 0; step < expectedLog.length; step++) {
      const exp = expectedLog[step]!;
      expect(state.gate.number).toBe(exp.gate);
      for (let k = 0; k < 3; k++) {
        expect(Math.abs(state.gate.target[k]! - exp.target[k]!)).toBeLessThanOrEqual(1e-8);
      }
      expect(Math.abs(state.gate.band - exp.band)).toBeLessThanOrEqual(1e-8);
      expect(Math.abs(state.gate.period - exp.period)).toBeLessThanOrEqual(1e-8);

      if (step % 5 !== 4) {
        const target = state.gate.target;
        state = stepGame(state, { type: 'moveBob', lane: 0, targetLength: target[0] }).state;
        state = stepGame(state, {
          type: 'movePair',
          from: 1,
          to: 2,
          delta: target[1] - state.lengths[1],
        }).state;
      } else {
        state = stepGame(state, {
          type: 'moveBob',
          lane: 0,
          targetLength: state.gate.target[0] > 100 ? 40 : 160,
        }).state;
      }

      // Advance clock cleanly in <=0.05s steps until gate deadline expires
      const gateBefore = state.gate.number;
      let guard = 0;
      while (state.status === 'playing' && state.gate.number === gateBefore && guard < 300) {
        state = stepGame(state, { type: 'tick', dt: 0.05 }).state;
        guard++;
      }

      expect(state.score).toBe(exp.score);
      expect(state.clears).toBe(exp.clears);
      expect(state.misses).toBe(exp.misses);
      expect(state.combo).toBe(exp.combo);
      expect(state.lives).toBe(exp.lives);
    }

    expect(state.status).toBe('over');
    expect(state.lives).toBe(0);
    expect(state.misses).toBe(3);
  });

  test('difficulty caps match specification for Normal, Expert, and Practice', () => {
    expect(computeDifficulty('normal', 0)).toBe(0);
    expect(computeBand(0)).toBeCloseTo(21, 8);
    expect(computePeriod(0)).toBeCloseTo(4.35, 8);

    expect(computeDifficulty('normal', 36)).toBe(12);
    expect(computeDifficulty('normal', 99)).toBe(12);
    expect(computeBand(12)).toBeCloseTo(8.4, 8);
    expect(computePeriod(12)).toBeCloseTo(2.19, 8);

    expect(computeDifficulty('expert', 0)).toBe(3);
    expect(computeDifficulty('expert', 36)).toBe(15);
    expect(computeDifficulty('expert', 99)).toBe(15);
    expect(computeBand(15)).toBeCloseTo(6, 8);
    expect(computePeriod(15)).toBeCloseTo(1.75, 8);

    expect(computeDifficulty('practice', 36)).toBe(12);
  });
});
