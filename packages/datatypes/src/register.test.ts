import { describe, expect, it } from "vitest";
import { register, RegisterError } from "./index.js";

describe("register.set", () => {
  it("replaces the current value regardless of what it was", () => {
    expect(register.set("old", "new")).toBe("new");
    expect(register.set(undefined, { a: [1, null, "x"] })).toEqual({ a: [1, null, "x"] });
  });

  it("is deterministic: the last applied set wins", () => {
    const applied = ["a", "b", "c"].reduce<string | undefined>((cur, v) => register.set(cur, v), undefined);
    expect(applied).toBe("c");
  });

  it("does not mutate the previous value", () => {
    const prev = { n: 1 };
    register.set(prev, { n: 2 });
    expect(prev).toEqual({ n: 1 });
  });

  it("rejects floats, unsafe integers and non-JSON values with a path", () => {
    const bad: unknown[] = [1.5, 2 ** 53, Number.NaN, undefined, 1n, () => 1, new Date(0), { a: [{ b: 0.1 }] }];
    for (const value of bad) {
      expect(() => register.set(null, value as never)).toThrow(RegisterError);
    }
    expect(() => register.set(null, { a: [{ b: 0.1 }] })).toThrow(/\$\.a\[0\]\.b/);
  });
});
