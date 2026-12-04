// npm run bench: trades per second through a stream with four intervals.
import { CandleStream } from '../src/index.ts';
import { random, trades } from '../test/helpers.ts';

const input = trades(random(1), 1_000_000);
for (const lateness of [0, 5_000]) {
  const s = new CandleStream({ intervals: ['1s', '1m', '5m', '1h'], lateness });
  const t0 = performance.now();
  for (const t of input) s.add(t);
  const ms = performance.now() - t0;
  const perSecond = Math.round((input.length / ms) * 1_000);
  console.log(`lateness ${lateness} ms: ${perSecond.toLocaleString('en-US')} trades/s`);
}
