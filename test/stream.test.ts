import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type Candle, CandleStream } from '../src/index.ts';

const M = 60_000;
const flat = (start: number, price: number): Candle => ({
  start, open: price, high: price, low: price, close: price, volume: 0, quoteVolume: 0, trades: 0,
});

test('builds a candle from trades', () => {
  const s = new CandleStream({ intervals: ['1m'] });
  s.add({ time: 1_000, price: 10, size: 1 });
  s.add({ time: 2_000, price: 12, size: 2 });
  s.add({ time: 3_000, price: 9, size: 1 });
  s.add({ time: 4_000, price: 11, size: 4 });
  assert.deepEqual(s.candles('1m'), [
    { start: 0, open: 10, high: 12, low: 9, close: 11, volume: 8, quoteVolume: 87, trades: 4 },
  ]);
});

test('open and close follow trade time, not arrival order', () => {
  const s = new CandleStream({ intervals: ['1m'], lateness: 10_000 });
  s.add({ time: 5_000, price: 50, size: 1 });
  s.add({ time: 1_000, price: 10, size: 1 }); // earlier, so it opens
  s.add({ time: 9_000, price: 90, size: 1 });
  s.add({ time: 7_000, price: 70, size: 1 }); // not the latest, so it does not close
  const [c] = s.candles('1m');
  assert.equal(c?.open, 10);
  assert.equal(c?.close, 90);
});

test('among trades at the same time, the first opens and the last closes', () => {
  const s = new CandleStream({ intervals: ['1m'] });
  for (const price of [3, 1, 2]) s.add({ time: 1_000, price, size: 1 });
  const [c] = s.candles('1m');
  assert.equal(c?.open, 3);
  assert.equal(c?.close, 2);
});

test('rejects late and invalid trades and counts them', () => {
  const s = new CandleStream({ intervals: ['1m'], lateness: 5_000 });
  assert.equal(s.add({ time: 100_000, price: 1, size: 1 }), 'accepted');
  assert.equal(s.add({ time: 95_000, price: 1, size: 1 }), 'accepted'); // exactly at the limit
  assert.equal(s.add({ time: 94_999, price: 1, size: 1 }), 'late');
  for (const bad of [
    { time: Number.NaN, price: 1, size: 1 },
    { time: 100_000, price: 0, size: 1 },
    { time: 100_000, price: -1, size: 1 },
    { time: 100_000, price: Number.POSITIVE_INFINITY, size: 1 },
    { time: 100_000, price: 1, size: -1 },
  ]) {
    assert.equal(s.add(bad), 'invalid');
  }
  assert.equal(s.add({ time: 100_000, price: 1, size: 0 }), 'accepted'); // zero size is allowed
  assert.deepEqual(s.stats, { accepted: 3, late: 1, invalid: 5 });
});

test('closes a candle once its interval has passed, plus lateness', () => {
  const closed: Candle[] = [];
  const s = new CandleStream({ intervals: ['1m'], lateness: 2_000, onClose: (c) => closed.push(c) });
  s.add({ time: 10_000, price: 5, size: 1 });
  s.add({ time: M + 1_000, price: 6, size: 1 }); // in the next interval, but within lateness
  assert.equal(closed.length, 0);
  s.add({ time: 59_500, price: 4, size: 1 }); // within lateness: still joins the first candle
  s.add({ time: M + 2_000, price: 7, size: 1 }); // now the first interval is over by 2 s
  assert.equal(closed.length, 1);
  assert.equal(closed[0]?.close, 4);
  assert.equal(s.add({ time: 59_999, price: 1, size: 1 }), 'late');
});

test('advance closes candles when no trades arrive', () => {
  const closed: number[] = [];
  const s = new CandleStream({ intervals: ['1m', '5m'], onClose: (c, interval) => closed.push(interval) });
  s.add({ time: 1_000, price: 1, size: 1 });
  s.advance(M - 1);
  assert.deepEqual(closed, []);
  s.advance(M);
  assert.deepEqual(closed, [M]);
  s.advance(5 * M);
  assert.deepEqual(closed, [M, 5 * M]);
  s.advance(1); // time never goes back
  assert.equal(s.watermark, 5 * M);
});

test('fills gaps with flat candles at the previous close', () => {
  const s = new CandleStream({ intervals: ['1m'], fillGaps: true });
  s.advance(10 * M); // nothing before the first trade
  s.add({ time: 10 * M + 1, price: 3, size: 1 });
  s.add({ time: 13 * M + 1, price: 4, size: 1 });
  s.advance(15 * M);
  const candles = s.candles('1m');
  assert.deepEqual(candles.slice(1, 3), [flat(11 * M, 3), flat(12 * M, 3)]);
  assert.equal(candles[3]?.trades, 1);
  assert.deepEqual(candles[4], flat(14 * M, 4));
  assert.equal(candles.length, 5);
});

test('a long gap is filled only up to the capacity', () => {
  const s = new CandleStream({ intervals: ['1s'], fillGaps: true, capacity: 3 });
  s.add({ time: 0, price: 2, size: 1 });
  s.advance(365 * 24 * 3_600_000); // a year of seconds
  assert.deepEqual(s.candles('1s').map((c) => c.start), [365 * 24 * 3_600_000 - 3_000, 365 * 24 * 3_600_000 - 2_000, 365 * 24 * 3_600_000 - 1_000]);
});

test('keeps at most capacity closed candles per interval', () => {
  const s = new CandleStream({ intervals: ['1m'], capacity: 2 });
  for (let i = 0; i < 5; i++) s.add({ time: i * M, price: i + 1, size: 1 });
  // three closed are trimmed to two; the open one comes after them
  assert.deepEqual(s.candles('1m').map((c) => c.close), [3, 4, 5]);
});

test('returns frozen snapshots', () => {
  const s = new CandleStream({ intervals: ['1m'] });
  s.add({ time: 0, price: 1, size: 1 });
  const before = s.current('1m');
  s.add({ time: 1, price: 2, size: 1 });
  assert.equal(before?.close, 1);
  assert.equal(s.current('1m')?.close, 2);
  assert.ok(Object.isFrozen(before));
});

test('validates options and lookups', () => {
  assert.throws(() => new CandleStream({ intervals: [] }), RangeError);
  assert.throws(() => new CandleStream({ intervals: ['1m', 60_000] }), RangeError);
  assert.throws(() => new CandleStream({ intervals: ['1m'], lateness: -1 }), RangeError);
  assert.throws(() => new CandleStream({ intervals: ['1m'], capacity: 0 }), RangeError);
  const s = new CandleStream({ intervals: ['1m'] });
  assert.throws(() => s.candles('5m'), RangeError);
  assert.equal(s.current('1m'), undefined);
  assert.deepEqual(s.candles(60_000), []);
});
