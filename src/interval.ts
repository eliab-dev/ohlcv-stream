const UNIT_MS = { s: 1_000, m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/**
 * Parses an interval such as `"15s"`, `"1m"`, `"4h"` or `"1d"` into milliseconds.
 * A number is taken as milliseconds and returned unchanged after validation.
 */
export function parseInterval(interval: number | string): number {
  let ms = interval;
  if (typeof interval === 'string') {
    const match = /^([1-9]\d*)([smhd])$/.exec(interval);
    if (match === null) throw new RangeError(`invalid interval ${JSON.stringify(interval)}`);
    ms = Number(match[1]) * UNIT_MS[match[2] as keyof typeof UNIT_MS];
  }
  if (typeof ms !== 'number' || !Number.isSafeInteger(ms) || ms <= 0) {
    throw new RangeError(`invalid interval ${JSON.stringify(interval)}`);
  }
  return ms;
}

/** Start of the interval that contains `time`, aligned to the Unix epoch (UTC). */
export function intervalStart(time: number, interval: number): number {
  return Math.floor(time / interval) * interval;
}
