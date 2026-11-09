/**
 * Counter datatype: a pure function over JSON, with no engine dependency.
 *
 * State is a canonical decimal string so it never loses precision and never
 * becomes a float. A delta may be a safe integer or a decimal string. Addition is
 * exact integer arithmetic, so it is commutative and associative: concurrent
 * additions all count, whatever order they are applied in.
 */

/** Canonical decimal integer: optional minus, no leading zeros, no "-0". */
export type CounterValue = string;

/** Input accepted for a counter delta or initial value. */
export type CounterInput = number | string;

export type CounterErrorCode = "INVALID_COUNTER_VALUE";

export class CounterError extends Error {
  readonly code: CounterErrorCode;

  constructor(code: CounterErrorCode, message: string) {
    super(message);
    this.name = "CounterError";
    this.code = code;
  }
}

const DECIMAL_INTEGER = /^(0|-?[1-9][0-9]*)$/;

/** Zero value for a new counter. */
export const COUNTER_ZERO: CounterValue = "0";

function parse(input: CounterInput, name: string): bigint {
  if (typeof input === "number") {
    if (!Number.isSafeInteger(input)) {
      throw new CounterError(
        "INVALID_COUNTER_VALUE",
        `${name} must be a safe integer (use a decimal string for larger values), got ${String(input)}`,
      );
    }
    return BigInt(input);
  }
  if (typeof input !== "string" || !DECIMAL_INTEGER.test(input)) {
    throw new CounterError("INVALID_COUNTER_VALUE", `${name} must be a decimal integer string`);
  }
  return BigInt(input);
}

/** Normalizes an input to the canonical decimal string form. */
export function normalizeCounter(input: CounterInput): CounterValue {
  return parse(input, "value").toString();
}

/** Returns `current + delta` as a canonical decimal string. Inputs are not mutated. */
export function add(current: CounterInput, delta: CounterInput): CounterValue {
  return (parse(current, "current") + parse(delta, "delta")).toString();
}

export const counter = { add, zero: COUNTER_ZERO, normalize: normalizeCounter } as const;
