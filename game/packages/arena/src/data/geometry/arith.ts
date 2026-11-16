/** Integer millimetres. Always a safe integer. */
export type Mm = number;

/**
 * Arithmetic used by every geometry operation. The default is plain
 * arithmetic. Tests can swap in the checked version to prove that no
 * intermediate value leaves the safe integer range.
 */
export interface Arith {
  add(a: number, b: number): number;
  sub(a: number, b: number): number;
  mul(a: number, b: number): number;
}

export const plainArith: Arith = Object.freeze({
  add: (a: number, b: number): number => a + b,
  sub: (a: number, b: number): number => a - b,
  mul: (a: number, b: number): number => a * b,
});

function assertSafe(value: number, op: string, a: number, b: number): number {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`unsafe integer in ${op}(${a}, ${b}): ${value}`);
  }
  return value;
}

/**
 * Checked arithmetic: operands and results must be safe integers.
 * `observe` is called with every result so a test can record the largest
 * magnitude; it is optional and owned by the caller.
 */
export function createCheckedArith(observe?: (value: number) => void): Arith {
  const check = (value: number, op: string, a: number, b: number): number => {
    assertSafe(a, op, a, b);
    assertSafe(b, op, a, b);
    assertSafe(value, op, a, b);
    if (observe !== undefined) observe(value);
    return value;
  };
  return Object.freeze({
    add: (a: number, b: number): number => check(a + b, "add", a, b),
    sub: (a: number, b: number): number => check(a - b, "sub", a, b),
    mul: (a: number, b: number): number => check(a * b, "mul", a, b),
  });
}

/** Floor square root of a non-negative safe integer, exact. */
export function isqrt(n: number): number {
  if (!Number.isSafeInteger(n) || n < 0) {
    throw new RangeError(`isqrt needs a non-negative safe integer, got ${n}`);
  }
  let r = Math.floor(Math.sqrt(n));
  while (r * r > n) r -= 1;
  while ((r + 1) * (r + 1) <= n) r += 1;
  return r;
}

/** Floor division of a non-negative safe integer by a positive safe integer. */
export function floorDivNonNeg(n: number, d: number): number {
  return (n - (n % d)) / d;
}

/** Ceiling division of a non-negative safe integer by a positive safe integer. */
export function ceilDivNonNeg(n: number, d: number): number {
  return floorDivNonNeg(n + d - 1, d);
}
