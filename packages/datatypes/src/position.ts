/**
 * Ordered-list position keys: a pure function over strings, with no engine dependency.
 *
 * A key is a non-empty string over a base-62 alphabet that sorts in ASCII order and
 * never ends in the lowest digit. Keys compare by plain UTF-16 code unit order, so
 * every replica orders a list identically. `positionBetween` picks a key strictly
 * between two neighbours using only its inputs: no clock, no randomness. The entry
 * seq is appended as a fixed-width suffix, so inserts that target the same gap from
 * different log entries get distinct keys that sort by seq.
 */

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE = DIGITS.length;
const LOWEST = DIGITS[0] as string;
const SEQ_WIDTH = 11; // 62^11 > 2^64, so any 64-bit seq fits.
const SEQ_LIMIT = BigInt(BASE) ** BigInt(SEQ_WIDTH);

export class PositionError extends Error {
  readonly code = "INVALID_POSITION";

  constructor(message: string) {
    super(message);
    this.name = "PositionError";
  }
}

function checkKey(key: string, label: string): void {
  if (typeof key !== "string" || key.length === 0) {
    throw new PositionError(`${label} must be a non-empty string`);
  }
  for (const ch of key) {
    if (!DIGITS.includes(ch)) throw new PositionError(`${label} has a character outside the key alphabet`);
  }
  if (key.endsWith(LOWEST)) throw new PositionError(`${label} must not end in "${LOWEST}"`);
}

function encodeSeq(seq: number | bigint): string {
  if (typeof seq === "number" && !Number.isSafeInteger(seq)) {
    throw new PositionError("seq must be a safe integer or a bigint");
  }
  const n = BigInt(seq);
  if (n < 0n || n >= SEQ_LIMIT) throw new PositionError("seq is out of range");
  let rest = n;
  let out = "";
  for (let i = 0; i < SEQ_WIDTH; i++) {
    out = DIGITS[Number(rest % BigInt(BASE))] + out;
    rest /= BigInt(BASE);
  }
  return out;
}

/**
 * A string strictly between `a` (padded with the lowest digit; "" means the start) and
 * `b` (null means the end). The result never ends in the lowest digit and is never a
 * proper prefix of `b`, so appending any suffix to it still sorts before `b`.
 */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? LOWEST) === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const lo = a.length > 0 ? DIGITS.indexOf(a[0] as string) : 0;
  const hi = b !== null ? DIGITS.indexOf(b[0] as string) : BASE;
  if (hi - lo > 1) return DIGITS[(lo + hi) >> 1] as string;
  return (DIGITS[lo] as string) + midpoint(a.slice(1), null);
}

/** Orders two position keys. Negative when `a` sorts first, positive when `b` does. */
export function comparePositions(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Returns a key strictly between `before` and `after` (null for the list start or end).
 * Equal inputs give equal output; different `seq` values at the same gap give different
 * keys ordered by seq.
 */
export function positionBetween(before: string | null, after: string | null, seq: number | bigint): string {
  if (before !== null) checkKey(before, "before");
  if (after !== null) checkKey(after, "after");
  if (before !== null && after !== null && before >= after) {
    throw new PositionError("before must sort strictly before after");
  }
  const suffix = encodeSeq(seq) + "1";
  return midpoint(before ?? "", after) + suffix;
}

export const position = { between: positionBetween, compare: comparePositions } as const;
