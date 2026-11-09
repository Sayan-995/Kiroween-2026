import { describe, expect, it } from "vitest";
import fc from "fast-check";
import {
  ConflictError,
  UnknownPolicyError,
  createConflictResolver,
  customPolicy,
  type ChangeLookup,
} from "./index.js";

function lookup(history: readonly { path: string; seq: number }[]): ChangeLookup {
  return {
    changedSince(paths, since) {
      const wanted = new Set(paths);
      const latest = new Map<string, number>();
      for (const h of history) {
        if (wanted.has(h.path) && h.seq > since) {
          latest.set(h.path, Math.max(latest.get(h.path) ?? -1, h.seq));
        }
      }
      return [...latest].map(([path, seq]) => ({ path, change: { seq } }));
    },
  };
}

const racing = lookup([{ path: "/a", seq: 4 }, { path: "/b", seq: 7 }]);
const input = { paths: ["/a", "/b"], baseSeq: 2, headSeq: 9, changes: racing };

describe("conflict resolver", () => {
  const resolver = createConflictResolver();

  it("defaults to strict and throws a ConflictError naming the winning entry", () => {
    let caught: unknown;
    try {
      resolver.resolve(undefined, input);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(ConflictError);
    const err = caught as ConflictError;
    expect(err.winningSeq).toBe(7);
    expect(err.rejection.code).toBe("CONFLICT");
    expect(err.rejection.winningSeq).toBe(7);
  });

  it("selects strict by name and proceeds without a conflict", () => {
    const decision = resolver.resolve("strict", { ...input, baseSeq: 7 });
    expect(decision).toEqual({ kind: "proceed" });
  });

  it("selects rebase and returns the record", () => {
    expect(resolver.resolve("rebase", input)).toEqual({
      kind: "rebase",
      record: { policy: "rebase", appliedBaseSeq: 9 },
    });
  });

  it("passes conflict details through for custom", () => {
    expect(resolver.resolve("custom", input)).toEqual({
      kind: "proceedWithConflict",
      conflict: { winningSeq: 7, paths: ["/a", "/b"] },
    });
  });

  it("custom proceeds plainly when nothing raced", () => {
    expect(resolver.resolve("custom", { ...input, baseSeq: 7 })).toEqual({ kind: "proceed" });
  });

  it("throws UnknownPolicyError for an unregistered name", () => {
    expect(() => resolver.resolve("nope", input)).toThrow(UnknownPolicyError);
  });

  it("honours a custom registry and default", () => {
    const r = createConflictResolver({ policies: [customPolicy], defaultPolicy: "custom" });
    expect(r.resolve(undefined, input).kind).toBe("proceedWithConflict");
    expect(() => r.resolve("strict", input)).toThrow(UnknownPolicyError);
  });

  it("strict throws exactly when custom reports a conflict", () => {
    const history = fc.array(
      fc.record({ path: fc.constantFrom("/a", "/b", "/c"), seq: fc.nat(50) }),
      { maxLength: 20 },
    );
    fc.assert(
      fc.property(
        history,
        fc.uniqueArray(fc.constantFrom("/a", "/b", "/c"), { maxLength: 3 }),
        fc.nat(50),
        (h, paths, baseSeq) => {
          const i = { paths, baseSeq, headSeq: 100, changes: lookup(h) };
          const custom = resolver.resolve("custom", i);
          if (custom.kind === "proceedWithConflict") {
            expect(() => resolver.resolve("strict", i)).toThrow(ConflictError);
          } else {
            expect(resolver.resolve("strict", i)).toEqual({ kind: "proceed" });
          }
        },
      ),
    );
  });
});
