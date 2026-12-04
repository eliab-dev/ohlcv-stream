import assert from 'node:assert/strict';
import { test } from 'node:test';

import { intervalStart, parseInterval } from '../src/index.ts';

test('parses interval strings', () => {
  assert.equal(parseInterval('1s'), 1_000);
  assert.equal(parseInterval('15s'), 15_000);
  assert.equal(parseInterval('5m'), 300_000);
  assert.equal(parseInterval('4h'), 14_400_000);
  assert.equal(parseInterval('1d'), 86_400_000);
  assert.equal(parseInterval(250), 250);
});

test('rejects bad intervals', () => {
  for (const bad of ['', 'm', '0m', '01m', '1w', '1.5m', ' 1m', 0, -1, 1.5, Number.NaN, 2 ** 60]) {
    assert.throws(() => parseInterval(bad), RangeError, String(bad));
  }
});

test('aligns to the epoch, also before it', () => {
  assert.equal(intervalStart(61_000, 60_000), 60_000);
  assert.equal(intervalStart(60_000, 60_000), 60_000);
  assert.equal(intervalStart(59_999, 60_000), 0);
  assert.equal(intervalStart(-1, 60_000), -60_000);
});
