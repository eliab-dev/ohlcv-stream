import { intervalStart, parseInterval } from './interval.ts';
import { Ring } from './ring.ts';
import type { Candle, Trade } from './types.ts';

/** What happened to a trade passed to {@link CandleStream.add}. */
export type AddResult = 'accepted' | 'late' | 'invalid';

export interface CandleStreamOptions {
  /** Candle intervals, as milliseconds or strings such as `"1m"` (see {@link parseInterval}). */
  readonly intervals: readonly (number | string)[];
  /**
   * How far behind the newest trade, in milliseconds, a trade may arrive and still
   * count. Candles stay open this long after their interval ends. Default 0.
   */
  readonly lateness?: number;
  /** Closed candles kept per interval; older ones are dropped. Default 1000. */
  readonly capacity?: number;
  /**
   * Fill intervals without trades with flat candles at the previous close, so the series
   * has no holes. Filling starts after the first candle with trades. A gap longer than
   * `capacity` intervals is filled only for its last `capacity` intervals, since older
   * candles would be dropped at once. Default false.
   */
  readonly fillGaps?: boolean;
  /** Called once for every candle as it closes, oldest first within each interval. */
  readonly onClose?: (candle: Candle, interval: number) => void;
}

export interface CandleStreamStats {
  readonly accepted: number;
  readonly late: number;
  readonly invalid: number;
}

// A candle still taking trades, with the times that decide its open and close.
interface OpenCandle {
  start: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  quoteVolume: number;
  trades: number;
  openTime: number;
  closeTime: number;
}

const snapshot = (c: OpenCandle): Candle =>
  Object.freeze({
    start: c.start,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    quoteVolume: c.quoteVolume,
    trades: c.trades,
  });

class Series {
  readonly #closed: Ring<Candle>;
  // Candles still open, sorted by start. Usually one; more while lateness keeps older
  // intervals open.
  readonly #open: OpenCandle[] = [];
  #last: Candle | undefined;

  readonly interval: number;
  readonly capacity: number;
  readonly fillGaps: boolean;
  readonly onClose: ((candle: Candle, interval: number) => void) | undefined;

  constructor(
    interval: number,
    capacity: number,
    fillGaps: boolean,
    onClose: ((candle: Candle, interval: number) => void) | undefined,
  ) {
    this.interval = interval;
    this.capacity = capacity;
    this.fillGaps = fillGaps;
    this.onClose = onClose;
    this.#closed = new Ring(capacity);
  }

  add(trade: Trade): void {
    const start = intervalStart(trade.time, this.interval);
    let i = this.#open.length - 1;
    while (i >= 0 && this.#open[i]!.start > start) i--;
    const c = this.#open[i];
    if (c === undefined || c.start !== start) {
      const { time, price, size } = trade;
      this.#open.splice(i + 1, 0, {
        start,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: size,
        quoteVolume: price * size,
        trades: 1,
        openTime: time,
        closeTime: time,
      });
      return;
    }
    // Open and close follow trade time, not arrival order. Among trades with the same
    // time, the first to arrive opens and the last to arrive closes.
    if (trade.time < c.openTime) {
      c.open = trade.price;
      c.openTime = trade.time;
    }
    if (trade.time >= c.closeTime) {
      c.close = trade.price;
      c.closeTime = trade.time;
    }
    if (trade.price > c.high) c.high = trade.price;
    if (trade.price < c.low) c.low = trade.price;
    c.volume += trade.size;
    c.quoteVolume += trade.price * trade.size;
    c.trades++;
  }

  /** Closes every candle that ends at or before `cutoff`. */
  close(cutoff: number): void {
    while (this.#open.length > 0 && this.#open[0]!.start + this.interval <= cutoff) {
      const c = this.#open.shift()!;
      this.#fill(c.start);
      this.#emit(snapshot(c));
    }
    this.#fill(intervalStart(cutoff, this.interval));
  }

  // Flat candles for the empty intervals after the last closed candle, up to `until`.
  #fill(until: number): void {
    if (!this.fillGaps || this.#last === undefined) return;
    let start = this.#last.start + this.interval;
    if (start >= until) return;
    // Candles beyond the capacity would be dropped at once; skip straight past them.
    const missing = (until - start) / this.interval;
    if (missing > this.capacity) start += (missing - this.capacity) * this.interval;
    const price = this.#last.close;
    for (; start < until; start += this.interval) {
      this.#emit(
        Object.freeze({ start, open: price, high: price, low: price, close: price, volume: 0, quoteVolume: 0, trades: 0 }),
      );
    }
  }

  #emit(candle: Candle): void {
    this.#closed.push(candle);
    this.#last = candle;
    this.onClose?.(candle, this.interval);
  }

  candles(): Candle[] {
    const out = this.#closed.toArray();
    for (const c of this.#open) out.push(snapshot(c));
    return out;
  }

  current(): Candle | undefined {
    const c = this.#open.at(-1);
    return c === undefined ? this.#last : snapshot(c);
  }
}

/**
 * Builds OHLCV candles at several intervals from a stream of trades.
 *
 * Trades may arrive out of order by up to `lateness` milliseconds behind the newest
 * trade seen; older trades are rejected as late. A candle closes, and is reported to
 * `onClose`, once the newest trade time minus `lateness` reaches the end of its
 * interval. Memory is bounded by `capacity` closed candles per interval.
 */
export class CandleStream {
  readonly #series = new Map<number, Series>();
  readonly #lateness: number;
  #watermark = -Infinity;
  #accepted = 0;
  #late = 0;
  #invalid = 0;

  constructor(options: CandleStreamOptions) {
    const { intervals, lateness = 0, capacity = 1000, fillGaps = false, onClose } = options;
    if (!Number.isFinite(lateness) || lateness < 0) throw new RangeError('lateness must be a finite number >= 0');
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('capacity must be an integer >= 1');
    if (intervals.length === 0) throw new RangeError('at least one interval is required');
    for (const text of intervals) {
      const interval = parseInterval(text);
      if (this.#series.has(interval)) throw new RangeError(`duplicate interval ${JSON.stringify(text)}`);
      this.#series.set(interval, new Series(interval, capacity, fillGaps, onClose));
    }
    this.#lateness = lateness;
  }

  /** Adds one trade. Late and invalid trades are counted and otherwise ignored. */
  add(trade: Trade): AddResult {
    const { time, price, size } = trade;
    if (!Number.isFinite(time) || !Number.isFinite(price) || !Number.isFinite(size) || price <= 0 || size < 0) {
      this.#invalid++;
      return 'invalid';
    }
    if (time < this.#watermark - this.#lateness) {
      this.#late++;
      return 'late';
    }
    for (const series of this.#series.values()) series.add(trade);
    this.#accepted++;
    this.advance(time);
    return 'accepted';
  }

  /**
   * Moves time forward without a trade, closing candles whose interval has passed.
   * Call it from a timer so quiet markets still close their candles.
   */
  advance(time: number): void {
    if (!(time > this.#watermark)) return;
    this.#watermark = time;
    const cutoff = time - this.#lateness;
    for (const series of this.#series.values()) series.close(cutoff);
  }

  /** Closed candles followed by open ones, oldest first. */
  candles(interval: number | string): Candle[] {
    return this.#get(interval).candles();
  }

  /** The newest candle, open or closed, or `undefined` before the first trade. */
  current(interval: number | string): Candle | undefined {
    return this.#get(interval).current();
  }

  /** The newest trade time seen, or the latest time passed to {@link advance}. */
  get watermark(): number {
    return this.#watermark;
  }

  get stats(): CandleStreamStats {
    return { accepted: this.#accepted, late: this.#late, invalid: this.#invalid };
  }

  #get(interval: number | string): Series {
    const series = this.#series.get(parseInterval(interval));
    if (series === undefined) throw new RangeError(`interval ${JSON.stringify(interval)} is not configured`);
    return series;
  }
}
