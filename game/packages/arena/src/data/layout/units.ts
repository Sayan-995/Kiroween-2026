import type { Mm } from "../geometry/index.js";

/**
 * Convert a metre value read from JSON into integer millimetres.
 * Returns undefined when the value has more than three fractional digits
 * or is not a finite number in the safe range.
 *
 * `mm / 1000` is the correctly rounded double for the decimal `mm / 1000`,
 * which is exactly what JSON.parse yields for a decimal of at most three
 * fractional digits, so the equality check is an exact test.
 */
export function metresToMm(metres: number): Mm | undefined {
  if (!Number.isFinite(metres)) return undefined;
  const mm = Math.round(metres * 1000);
  if (!Number.isSafeInteger(mm)) return undefined;
  if (mm / 1000 !== metres) return undefined;
  return mm === 0 ? 0 : mm;
}

/** Plain decimal string for metres, at most three fractional digits, no exponent. */
export function mmToMetresString(mm: Mm): string {
  if (!Number.isSafeInteger(mm)) throw new RangeError(`not a safe integer: ${mm}`);
  const abs = Math.abs(mm);
  const whole = Math.floor(abs / 1000);
  const frac = abs - whole * 1000;
  let text = String(whole);
  if (frac !== 0) text += "." + String(frac).padStart(3, "0").replace(/0+$/, "");
  return mm < 0 ? "-" + text : text;
}

/** Plain decimal string for a finite number without exponent notation. */
export function plainNumberString(value: number): string {
  if (!Number.isFinite(value)) throw new RangeError(`not finite: ${value}`);
  if (value === 0) return "0";
  const text = String(value);
  const match = /^(-?)(\d+)(?:\.(\d+))?e([+-]\d+)$/.exec(text);
  if (match === null) return text;
  const sign = match[1] ?? "";
  const intDigits = match[2] ?? "";
  const fracDigits = match[3] ?? "";
  const exp = Number(match[4]);
  const digits = intDigits + fracDigits;
  const pointAt = intDigits.length + exp;
  let out: string;
  if (pointAt <= 0) {
    out = "0." + "0".repeat(-pointAt) + digits;
  } else if (pointAt >= digits.length) {
    out = digits + "0".repeat(pointAt - digits.length);
  } else {
    out = digits.slice(0, pointAt) + "." + digits.slice(pointAt);
  }
  return sign + out;
}
