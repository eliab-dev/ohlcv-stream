# ohlcv-stream

Builds OHLCV candles from a live stream of trades, at several intervals at once.

- **Out-of-order trades.** A trade may arrive up to `lateness` milliseconds behind the newest one and still land in the right candle. Open and close follow trade time, not arrival order.
- **Exact closing rules.** A candle closes once, in order, when the stream's clock reaches the end of its interval plus `lateness`. Trades too late for a closed candle are rejected and counted, never silently merged.
- **No holes.** Optional gap filling gives flat candles at the previous close for intervals without trades.
- **Bounded memory.** A fixed number of closed candles is kept per interval.
- **Resampling.** `resample` turns 1m candles into 5m, 1h or 1d candles. Open, high, low, close and trade counts are identical to candles built directly from the trades. Volumes match up to floating-point rounding, and exactly for integer amounts. The tests check both.
- **No dependencies.** Written in TypeScript; runs on Node.js 22.18 or later.

```sh
npm install github:eliab-dev/ohlcv-stream   # builds on install
```

```ts
import { CandleStream } from 'ohlcv-stream';

const stream = new CandleStream({
  intervals: ['1s', '1m', '1h'],
  lateness: 2_000, // accept trades up to 2 s out of order
  fillGaps: true,
  onClose: (candle, interval) => store.append(interval, candle),
});

feed.on('trade', (t) => stream.add({ time: t.timestamp, price: t.price, size: t.amount }));

// Close candles on time in quiet markets too.
setInterval(() => stream.advance(Date.now()), 1_000);

chart.update(stream.current('1m'));
```

## How it works

| Topic | Behavior |
|---|---|
| Intervals | Milliseconds, or `"15s"`, `"1m"`, `"4h"`, `"1d"`. Aligned to the Unix epoch, so `1d` candles start at 00:00 UTC. |
| Clock | `watermark` is the newest trade time seen, or a later time passed to `advance`. It never goes back, so a single trade stamped far in the future makes every later trade late: validate timestamps before `add`. |
| Acceptance | A trade is accepted if `time >= watermark - lateness`; otherwise `add` returns `'late'`. Trades with a non-finite value, a price of 0 or less, or a negative size return `'invalid'`. |
| Open and close | The earliest and latest trade by time. Among trades with the same time, the first to arrive opens and the last to arrive closes. |
| Closing | A candle closes when `watermark - lateness` reaches the end of its interval, and `onClose` is called once for it. Closed candles never change. |
| Gap filling | With `fillGaps`, an interval without trades gets a flat candle at the previous close with `trades: 0`. Filling starts after the first candle that has trades. |
| Memory | `capacity` closed candles per interval (default 1,000); the oldest are dropped first. |
| Results | `candles()` and `current()` return frozen snapshots. |

## API

- **`new CandleStream({ intervals, lateness?, capacity?, fillGaps?, onClose? })`**
  - `add(trade)` returns `'accepted' | 'late' | 'invalid'`.
  - `advance(time)` moves the clock forward without a trade.
  - `candles(interval)` returns the closed candles, then the open ones, oldest first.
  - `current(interval)` returns the newest candle, open or closed.
  - `watermark` and `stats` (`{ accepted, late, invalid }`).
- **`resample(candles, interval)`** merges sorted candles into a longer interval.
- **`parseInterval(text)`** turns an interval string into milliseconds.
- **`intervalStart(time, interval)`** returns the start of the interval that contains `time`.

## Tests

```sh
npm ci
npm test          # Node's built-in test runner, no third-party framework
npm run typecheck
npm run bench
```

The property tests generate seeded random trade streams, then shuffle each one within the lateness window. They check that:
- the candles match a straightforward reference: sort the trades by time, then group them;
- resampled 1m and 5m candles equal 1h candles built directly, with and without gap filling (integer amounts, so volumes compare exactly);
- with fractional prices and sizes, the same holds for prices and counts, and volumes agree to within floating-point rounding;
- a trade is accepted exactly when it is within `lateness` of the newest.

`npm run bench` measures throughput on your machine. With four intervals it handles a few million trades per second on one core.

## License

[MIT](LICENSE)
