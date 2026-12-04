import type { Candle, Trade } from '../src/index.ts';

/** mulberry32: a small seeded generator, so failures reproduce. */
export function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const int = (next: () => number, lo: number, hi: number): number => lo + Math.floor(next() * (hi - lo + 1));

/** Trades at increasing times with integer prices and sizes, so sums are exact. */
export function trades(next: () => number, count: number, start = 1_700_000_000_000): Trade[] {
  const out: Trade[] = [];
  let time = start;
  for (let i = 0; i < count; i++) {
    // mostly short steps, sometimes a quiet stretch of several minutes
    time += next() < 0.02 ? int(next, 60_000, 600_000) : int(next, 0, 3_000);
    out.push({ time, price: int(next, 1, 1_000), size: int(next, 1, 100) });
  }
  return out;
}

/** Candles built the slow, obvious way: sort by time (stable), then group. */
export function reference(arrivals: readonly Trade[], interval: number): Candle[] {
  const sorted = [...arrivals].sort((a, b) => a.time - b.time);
  const out: Candle[] = [];
  for (const t of sorted) {
    const start = Math.floor(t.time / interval) * interval;
    const last = out.at(-1);
    if (last !== undefined && last.start === start) {
      out[out.length - 1] = {
        ...last,
        high: Math.max(last.high, t.price),
        low: Math.min(last.low, t.price),
        close: t.price,
        volume: last.volume + t.size,
        quoteVolume: last.quoteVolume + t.price * t.size,
        trades: last.trades + 1,
      };
    } else {
      out.push({ start, open: t.price, high: t.price, low: t.price, close: t.price, volume: t.size, quoteVolume: t.price * t.size, trades: 1 });
    }
  }
  return out;
}
