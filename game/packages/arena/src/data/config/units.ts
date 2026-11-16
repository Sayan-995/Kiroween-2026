/**
 * Decimal helpers. A config stores metres (and densities) as decimals with at most
 * three fractional digits. These helpers turn such a decimal into an exact integer
 * count of thousandths, or report that it has more digits.
 */

/** Returns x * 1000 as a safe integer, or undefined when x has more than 3 fractional digits. */
export function toMilli(x: number): number | undefined {
  if (!Number.isFinite(x)) return undefined;
  const scaled = x * 1000;
  const rounded = Math.round(scaled);
  if (Math.abs(scaled - rounded) > 1e-6 * Math.max(1, Math.abs(scaled))) return undefined;
  if (!Number.isSafeInteger(rounded)) return undefined;
  return rounded;
}

/** Integer thousandths to canonical decimal text without exponent and without trailing zeros. */
export function formatMilli(milli: number): string {
  const sign = milli < 0 ? '-' : '';
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const frac = abs - whole * 1000;
  if (frac === 0) return `${sign}${whole}`;
  const digits = String(frac).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${whole}.${digits}`;
}

/** Ceiling of a / b for positive safe integers. */
export function ceilDiv(a: number, b: number): number {
  return Math.floor((a + b - 1) / b);
}
