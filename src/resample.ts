import { intervalStart, parseInterval } from './interval.ts';
import type { Candle } from './types.ts';

type Mutable = { -readonly [K in keyof Candle]: Candle[K] };

/**
 * Combines candles into a longer interval, for example 1m candles into 1h candles.
 *
 * `candles` must be sorted by start, and each candle's interval must divide `interval`
 * evenly (1m into 5m, 1h into 1d). The candles in each longer interval are merged:
 * first open, highest high, lowest low, last close, summed volumes and trade counts.
 *
 * Gap-filled candles (`trades === 0`) only carry the price through intervals without
 * trades. They never change a longer candle that has trades, so resampling gap-filled
 * 1m candles gives the same prices and trade counts as building the longer candles from
 * the trades. Volumes are sums of floating-point numbers in a different order, so they
 * can differ in the last bits; with integer amounts they are exact.
 */
export function resample(candles: Iterable<Candle>, interval: number | string): Candle[] {
  const ms = parseInterval(interval);
  const out: Candle[] = [];
  let group: Mutable | undefined;
  let previous = -Infinity;
  for (const c of candles) {
    if (!(c.start > previous)) throw new RangeError('candles must be sorted by start, without duplicates');
    previous = c.start;
    const start = intervalStart(c.start, ms);
    if (group === undefined || group.start !== start) {
      if (group !== undefined) out.push(Object.freeze(group));
      group = { ...c, start };
    } else if (c.trades === 0) {
      // a filler candle adds nothing
    } else if (group.trades === 0) {
      // the first candle with trades replaces the fillers before it
      group = { ...c, start };
    } else {
      if (c.high > group.high) group.high = c.high;
      if (c.low < group.low) group.low = c.low;
      group.close = c.close;
      group.volume += c.volume;
      group.quoteVolume += c.quoteVolume;
      group.trades += c.trades;
    }
  }
  if (group !== undefined) out.push(Object.freeze(group));
  return out;
}
