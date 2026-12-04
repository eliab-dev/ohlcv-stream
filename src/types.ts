/** One trade. */
export interface Trade {
  /** Milliseconds since the Unix epoch. */
  readonly time: number;
  /** Price in the quote asset; must be positive. */
  readonly price: number;
  /** Amount of the base asset; must not be negative. */
  readonly size: number;
}

/** One OHLCV candle. */
export interface Candle {
  /** Start of the interval, in milliseconds since the Unix epoch. */
  readonly start: number;
  /** Price of the earliest trade in the interval. */
  readonly open: number;
  readonly high: number;
  readonly low: number;
  /** Price of the latest trade in the interval. */
  readonly close: number;
  /** Sum of trade sizes, in the base asset. */
  readonly volume: number;
  /** Sum of price × size, in the quote asset. */
  readonly quoteVolume: number;
  /** Number of trades. A gap-filled candle has 0. */
  readonly trades: number;
}
