import { describe, expect, it } from "vitest";
import { CanonicalizeError, canonicalize } from "./jcs.js";
import type { CanonicalValue } from "./jcs.js";

const text = (v: CanonicalValue): string => new TextDecoder().decode(canonicalize(v));

describe("canonicalize (JCS)", () => {
  it("serializes primitives", () => {
    expect(text(null)).toBe("null");
    expect(text(true)).toBe("true");
    expect(text(false)).toBe("false");
    expect(text(42)).toBe("42");
    expect(text(-7)).toBe("-7");
  });

  it("sorts keys by UTF-16 code units (RFC 8785 example)", () => {
    const v = { "\u20ac": "Euro", "\r": "CR", "\ufb33": "Hebrew", "1": "one", "\ud83d\ude00": "emoji", "\u0080": "ctl", "\u00f6": "o" };
    expect(text(v)).toBe(
      '{"\\r":"CR","1":"one","\u0080":"ctl","\u00f6":"o","\u20ac":"Euro","\ud83d\ude00":"emoji","\ufb33":"Hebrew"}',
    );
  });

  it("sorts nested objects and is insensitive to insertion order", () => {
    expect(text({ b: { y: 1, x: 2 }, a: [3, { d: 1, c: 2 }] })).toBe('{"a":[3,{"c":2,"d":1}],"b":{"x":2,"y":1}}');
    expect(text({ a: 1, b: 2 })).toBe(text({ b: 2, a: 1 }));
  });

  it("escapes strings per RFC 8785", () => {
    expect(text('a"b\\c\n\t\b\f\r')).toBe('"a\\"b\\\\c\\n\\t\\b\\f\\r"');
    expect(text("\u0001\u001f")).toBe('"\\u0001\\u001f"');
    expect(text("/<>é")).toBe('"/<>é"');
    expect(text("\ud800")).toBe('"\\ud800"');
  });

  it("preserves array order and emits no whitespace", () => {
    expect(text([3, "a", [], {}, null])).toBe('[3,"a",[],{},null]');
  });

  it("outputs UTF-8 bytes", () => {
    expect(Array.from(canonicalize("é\ud83d\ude00"))).toEqual([0x22, 0xc3, 0xa9, 0xf0, 0x9f, 0x98, 0x80, 0x22]);
  });

  it("normalizes -0", () => {
    expect(text(-0)).toBe("0");
    expect(text(Number.MAX_SAFE_INTEGER)).toBe("9007199254740991");
  });

  const fails = (v: unknown): CanonicalizeError => {
    try {
      canonicalize(v as CanonicalValue);
    } catch (e) {
      expect(e).toBeInstanceOf(CanonicalizeError);
      expect(e).toBeInstanceOf(TypeError);
      return e as CanonicalizeError;
    }
    throw new Error("expected canonicalize to throw");
  };

  it("rejects unsafe numbers, floats and non-finite numbers with path", () => {
    expect(fails(1.5).code).toBe("NOT_SAFE_INTEGER");
    expect(fails(2 ** 53).code).toBe("NOT_SAFE_INTEGER");
    expect(fails(Number.NaN).code).toBe("NON_FINITE_NUMBER");
    expect(fails(Infinity).code).toBe("NON_FINITE_NUMBER");
    const e = fails({ a: [1, { b: -Infinity }] });
    expect(e.code).toBe("NON_FINITE_NUMBER");
    expect(e.path).toEqual(["a", 1, "b"]);
    expect(e.message).toContain("$.a[1].b");
  });

  it("rejects unsupported types and values", () => {
    for (const v of [undefined, 1n, Symbol("s"), () => 1]) expect(fails(v).code).toBe("UNSUPPORTED_TYPE");
    expect(fails({ k: undefined }).path).toEqual(["k"]);
    expect(fails([undefined]).code).toBe("UNSUPPORTED_TYPE");
    // eslint-disable-next-line no-sparse-arrays
    expect(fails([1, , 3]).code).toBe("UNSUPPORTED_VALUE");
    class Foo {}
    for (const v of [new Date(0), new Map(), new Set(), new Foo()]) expect(fails(v).code).toBe("UNSUPPORTED_VALUE");
  });

  it("detects circular references but allows shared (DAG) references", () => {
    const a: Record<string, unknown> = {};
    a.self = a;
    expect(fails(a).code).toBe("CIRCULAR_REFERENCE");
    const shared = { x: 1 };
    expect(text({ p: shared, q: shared })).toBe('{"p":{"x":1},"q":{"x":1}}');
  });
});
