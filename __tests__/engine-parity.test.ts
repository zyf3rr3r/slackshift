import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ROPE_MAX,
  ROPE_MIN,
  ROPE_TOTAL,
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

describe('Rope transfer parity (144 move vectors from reference/parity-fixtures.json)', () => {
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
});

describe('Unified single-mode escalating curve & deterministic gate generation', () => {
  test('starts calm and slow at clear 0 and ramps smoothly to peak speed and tight bands', () => {
    const d0 = computeDifficulty('normal', 0);
    expect(d0).toBe(0);
    expect(computeBand(d0)).toBeCloseTo(23.0, 8);
    expect(computePeriod(d0)).toBeCloseTo(5.4, 8);

    const d20 = computeDifficulty('normal', 20);
    expect(d20).toBeCloseTo(9.0, 8);
    expect(computeBand(d20)).toBeCloseTo(14.45, 8);
    expect(computePeriod(d20)).toBeCloseTo(3.555, 8);
    expect(computePeriod(d20)).toBeLessThan(computePeriod(d0));
    expect(computeBand(d20)).toBeLessThan(computeBand(d0));

    const d40 = computeDifficulty('normal', 40);
    const d99 = computeDifficulty('normal', 99);
    expect(d40).toBe(18);
    expect(d99).toBe(18);
    expect(computeBand(d40)).toBeCloseTo(6.0, 8);
    expect(computePeriod(d40)).toBeCloseTo(1.75, 8);
  });

  test('gate generation is deterministic and preserves valid rope invariants across clears', () => {
    const a = generateGate({
      currentLengths: [100, 100, 100],
      prevTarget: [100, 100, 100],
      prevGateNumber: 0,
      mode: 'normal',
      clears: 10,
      seed: 1337,
    });
    const b = generateGate({
      currentLengths: [100, 100, 100],
      prevTarget: [100, 100, 100],
      prevGateNumber: 0,
      mode: 'normal',
      clears: 10,
      seed: 1337,
    });

    expect(a).toEqual(b);
    const sum = a.gate.target[0] + a.gate.target[1] + a.gate.target[2];
    expect(Math.abs(sum - ROPE_TOTAL)).toBeLessThan(1e-8);
    for (const len of a.gate.target) {
      expect(len).toBeGreaterThanOrEqual(ROPE_MIN - 1e-12);
      expect(len).toBeLessThanOrEqual(ROPE_MAX + 1e-12);
    }

    const startState = stepGame(createInitialState('normal'), {
      type: 'startRun',
      mode: 'normal',
      seed: 42,
    }).state;
    expect(startState.gate.period).toBeCloseTo(5.4, 8);
    expect(startState.gate.band).toBeCloseTo(23.0, 8);
  });
});
