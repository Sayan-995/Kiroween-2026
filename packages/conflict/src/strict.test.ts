import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { strictPolicy, type ChangeLookup } from "./index.js";

/** Reference lookup over a fixed list of (path, seq) changes. */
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

describe("strictPolicy", () => {
  it("is named strict", () => {
    expect(strictPolicy.name).toBe("strict");
  });

  it("proceeds when no touched path changed after base", () => {
    const decision = strictPolicy.evaluate({
      paths: ["/a"],
      baseSeq: 5,
      headSeq: 9,
      changes: lookup([{ path: "/a", seq: 5 }, { path: "/b", seq: 9 }]),
    });
    expect(decision).toEqual({ kind: "proceed" });
  });

  it("proceeds when the action declares no paths", () => {
    const decision = strictPolicy.evaluate({
      paths: [],
      baseSeq: 0,
      headSeq: 3,
      changes: lookup([{ path: "/a", seq: 3 }]),
    });
    expect(decision.kind).toBe("proceed");
  });

  it("rejects naming the latest winning entry", () => {
    const decision = strictPolicy.evaluate({
      paths: ["/a", "/b"],
      baseSeq: 2,
      headSeq: 7,
      changes: lookup([{ path: "/a", seq: 4 }, { path: "/b", seq: 7 }]),
    });
    expect(decision.kind).toBe("reject");
    if (decision.kind !== "reject") return;
    expect(decision.rejection.code).toBe("CONFLICT");
    expect(decision.rejection.ok).toBe(false);
    expect(decision.rejection.winningSeq).toBe(7);
  });

  it("rejects exactly when some touched path changed after base", () => {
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
          const racing = h.filter((e) => paths.includes(e.path) && e.seq > baseSeq);
          const decision = strictPolicy.evaluate({ paths, baseSeq, headSeq: 100, changes: lookup(h) });
          if (racing.length === 0) {
            expect(decision.kind).toBe("proceed");
          } else {
            expect(decision.kind).toBe("reject");
            if (decision.kind === "reject") {
              expect(decision.rejection.winningSeq).toBe(Math.max(...racing.map((e) => e.seq)));
            }
          }
        },
      ),
    );
  });
});
