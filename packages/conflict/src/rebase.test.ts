import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { rebasePolicy, type ChangeLookup } from "./index.js";

const everythingChanged: ChangeLookup = {
  changedSince: (paths) => [...paths].map((path) => ({ path, change: { seq: 99 } })),
};

describe("rebasePolicy", () => {
  it("is named rebase", () => {
    expect(rebasePolicy.name).toBe("rebase");
  });

  it("applies on the latest state even when touched paths raced", () => {
    const decision = rebasePolicy.evaluate({
      paths: ["/a"],
      baseSeq: 2,
      headSeq: 7,
      changes: everythingChanged,
    });
    expect(decision).toEqual({ kind: "rebase", record: { policy: "rebase", appliedBaseSeq: 7 } });
  });

  it("records the head as the base for any input and never rejects", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom("/a", "/b", "/c"), { maxLength: 3 }),
        fc.nat(50),
        fc.nat(50),
        (paths, baseSeq, headSeq) => {
          const decision = rebasePolicy.evaluate({ paths, baseSeq, headSeq, changes: everythingChanged });
          expect(decision).toEqual({ kind: "rebase", record: { policy: "rebase", appliedBaseSeq: headSeq } });
        },
      ),
    );
  });

  it("is deterministic, so replaying the same input gives the same record", () => {
    const input = { paths: ["/a"], baseSeq: 1, headSeq: 4, changes: everythingChanged };
    expect(rebasePolicy.evaluate(input)).toEqual(rebasePolicy.evaluate(input));
  });
});
