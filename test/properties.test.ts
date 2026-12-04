import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Candle, CandleStream, resample, type Trade } from '../src/index.ts';
import { random, reference, trades } from './helpers.ts';

const M = 60_000;

// Delays each trade by up to `lateness`, so every trade still arrives in time.
function shuffleWithin(next: () => number, input: readonly Trade[], lateness: number): Trade[] {
  return input
    .map((t, i) => ({ t, i, at: t.time + Math.floor(next() * (lateness + 1)) }))
    .sort((a, b) => a.at - b.at || a.i - b.i)
    .map((x) => x.t);
}

function run(arrivals: readonly Trade[], options: { lateness: number; fillGaps?: boolean }): CandleStream {
  const s = new CandleStream({ intervals: ['1m', '5m', '1h'], capacity: 100_000, ...options });
  for (const t of arrivals) assert.equal(s.add(t), 'accepted');
  // End on a whole hour, so every interval has closed exactly the same span of time.
  const newest = arrivals.reduce((m, t) => Math.max(m, t.time), 0);
  s.advance((Math.floor(newest / 3_600_000) + 2) * 3_600_000 + options.lateness);
  return s;
}

test('out-of-order arrival within lateness gives the same candles as sorted input', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const next = random(seed);
    const lateness = [0, 1_000, 30_000, 120_000][seed % 4]!;
    const arrivals = shuffleWithin(next, trades(next, 3_000), lateness);
    const s = run(arrivals, { lateness });
    for (const interval of [M, 5 * M, 60 * M]) {
      assert.deepEqual(s.candles(interval), reference(arrivals, interval), `seed ${seed}, interval ${interval}`);
    }
  }
});

test('resampled short candles equal candles built directly', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const next = random(seed);
    const fillGaps = seed % 2 === 0;
    const arrivals = shuffleWithin(next, trades(next, 3_000), 10_000);
    const s = run(arrivals, { lateness: 10_000, fillGaps });
    const direct: Candle[] = s.candles('1h');
    assert.deepEqual(resample(s.candles('1m'), '1h'), direct, `seed ${seed}`);
    assert.deepEqual(resample(s.candles('5m'), '1h'), direct, `seed ${seed}`);
  }
});

test('a trade is accepted exactly when it is within lateness of the newest', () => {
  const next = random(99);
  const s = new CandleStream({ intervals: ['1m'], lateness: 5_000 });
  let newest = -Infinity;
  for (let i = 0; i < 20_000; i++) {
    const time = 1_000_000 + Math.floor(next() * 600_000);
    const expected = time >= newest - 5_000 ? 'accepted' : 'late';
    assert.equal(s.add({ time, price: 1, size: 1 }), expected);
    if (expected === 'accepted') newest = Math.max(newest, time);
  }
});

test('with fractional amounts, resampled prices and counts are identical and volumes agree', () => {
  const close = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
  for (let seed = 1; seed <= 10; seed++) {
    const next = random(seed);
    const arrivals = trades(next, 3_000).map((t) => ({ ...t, price: t.price / 7, size: t.size / 3 }));
    const s = run(arrivals, { lateness: 0 });
    const direct = s.candles('1h');
    const resampled = resample(s.candles('1m'), '1h');
    assert.equal(resampled.length, direct.length, `seed ${seed}`);
    resampled.forEach((r, i) => {
      const { volume, quoteVolume, ...rest } = r;
      const { volume: dv, quoteVolume: dq, ...drest } = direct[i]!;
      assert.deepEqual(rest, drest, `seed ${seed}, candle ${i}`);
      assert.ok(close(volume, dv) && close(quoteVolume, dq), `seed ${seed}, candle ${i}: volumes ${volume}/${dv}, ${quoteVolume}/${dq}`);
    });
  }
});

test('resample checks its input order', () => {
  const c = { start: 0, open: 1, high: 1, low: 1, close: 1, volume: 1, quoteVolume: 1, trades: 1 };
  assert.throws(() => resample([c, c], '1h'), RangeError);
  assert.throws(() => resample([{ ...c, start: M }, c], '1h'), RangeError);
  assert.deepEqual(resample([], '1h'), []);
});
