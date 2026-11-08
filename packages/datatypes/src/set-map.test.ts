import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { map, MapError, RegisterError, set, SetError } from "./index.js";

describe("set", () => {
  it("adds members in sorted order and ignores duplicates", () => {
    const s = set.add(set.add(set.add(undefined, "b"), "a"), "b");
    expect(s).toEqual(["a", "b"]);
  });

  it("removes members and treats absent removal as a no-op", () => {
    expect(set.remove(["a", "b"], "a")).toEqual(["b"]);
    expect(set.remove(["a"], "z")).toEqual(["a"]);
  });

  it("does not mutate its input and rejects non-string members", () => {
    const input = ["a"] as const;
    set.add(input, "b");
    expect(input).toEqual(["a"]);
    expect(() => set.add([], 1 as unknown as string)).toThrow(SetError);
  });

  it("is order independent for adds", () => {
    fc.assert(
      fc.property(fc.array(fc.string(), { maxLength: 20 }), (members) => {
        const fold = (xs: readonly string[]) => xs.reduce<readonly string[]>((acc, m) => set.add(acc, m), []);
        expect(fold([...members].reverse())).toEqual(fold(members));
        expect(fold(members)).toEqual(set.normalize(members));
      }),
    );
  });
});

describe("map", () => {
  it("updates entries by id with sorted keys", () => {
    const m = map.update(map.update(undefined, "b", 1), "a", { x: "y" });
    expect(Object.keys(m)).toEqual(["a", "b"]);
    expect(JSON.stringify(m)).toBe('{"a":{"x":"y"},"b":1}');
  });

  it("replaces one entry without touching others", () => {
    const before = map.update(map.update(undefined, "a", 1), "b", 2);
    const after = map.update(before, "a", 9);
    expect(after).toEqual({ a: 9, b: 2 });
    expect(before).toEqual({ a: 1, b: 2 });
  });

  it("removes entries", () => {
    expect(map.remove({ a: 1, b: 2 }, "a")).toEqual({ b: 2 });
    expect(map.remove({ a: 1 }, "z")).toEqual({ a: 1 });
  });

  it("rejects empty keys and non-JSON values", () => {
    expect(() => map.update({}, "", 1)).toThrow(MapError);
    expect(() => map.update({}, "a", 1.5)).toThrow(RegisterError);
  });

  it("keeps a __proto__ key as plain data", () => {
    const m = map.update({}, "__proto__", 1);
    expect(Object.keys(m)).toEqual(["__proto__"]);
    expect(({} as Record<string, unknown>)["polluted"]).toBeUndefined();
  });

  it("is order independent for updates to distinct ids", () => {
    fc.assert(
      fc.property(fc.uniqueArray(fc.string({ minLength: 1 }), { maxLength: 15 }), (ids) => {
        const fold = (xs: readonly string[]) =>
          xs.reduce<Record<string, number>>((acc, id) => map.update(acc, id, id.length) as Record<string, number>, {});
        expect(JSON.stringify(fold([...ids].reverse()))).toBe(JSON.stringify(fold(ids)));
      }),
    );
  });
});
