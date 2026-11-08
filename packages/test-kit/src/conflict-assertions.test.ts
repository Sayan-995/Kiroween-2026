import { describe, expect, it } from "vitest";
import { BlameIndex } from "@syncengine/blame";
import { createConflictResolver } from "@syncengine/conflict";
import type { LogEntry } from "@syncengine/contracts";
import {
  assertBlameEqualsBruteForce,
  assertConflictRejected,
  assertRebasedOnto,
  type BlameStep,
} from "./conflict-assertions.js";
import { AssertionFailure } from "./log-assertions.js";

const entry = (seq: number, actor: string): LogEntry =>
  ({ seq, signedAction: { action: { actionId: `a${seq}`, actor } } }) as unknown as LogEntry;

const states = [{ a: 0, b: 0 }, { a: 1, b: 0 }, { a: 1, b: 2 }, { a: 3, b: 2 }];

function build(): { index: BlameIndex; steps: BlameStep[] } {
  const index = new BlameIndex();
  const steps: BlameStep[] = [];
  for (let i = 1; i < states.length; i++) {
    const step = { entry: entry(i - 1, i % 2 === 0 ? "u1" : "u2"), before: states[i - 1], after: states[i] };
    index.onApplied(step.entry, step.before, step.after);
    steps.push(step);
  }
  return { index, steps };
}

describe("assertBlameEqualsBruteForce", () => {
  it("passes for a correctly built index", () => {
    const { index, steps } = build();
    expect(() => assertBlameEqualsBruteForce({ index, steps, extraPaths: ["/never"] })).not.toThrow();
  });

  it("fails when the index misses an entry", () => {
    const { steps } = build();
    const partial = new BlameIndex();
    const first = steps[0] as BlameStep;
    partial.onApplied(first.entry, first.before, first.after);
    expect(() => assertBlameEqualsBruteForce({ index: partial, steps })).toThrow(AssertionFailure);
  });

  it("fails when the index attributes a change to the wrong actor", () => {
    const { steps } = build();
    const wrong = new BlameIndex();
    for (const s of steps) wrong.onApplied(entry(s.entry.seq, "intruder"), s.before, s.after);
    expect(() => assertBlameEqualsBruteForce({ index: wrong, steps })).toThrow(/intruder/);
  });
});

describe("assertConflictRejected", () => {
  const resolver = createConflictResolver();
  const index = new BlameIndex();
  index.onApplied(entry(0, "u1"), { t: 0 }, { t: 1 });
  const input = { paths: ["/t"], baseSeq: -1, headSeq: 0, changes: index };

  it("passes when strict rejects naming the winning entry and paths", () => {
    expect(() =>
      assertConflictRejected(() => resolver.resolve("strict", input), { winningSeq: 0, paths: "/t" }),
    ).not.toThrow();
  });

  it("fails when the action is accepted", () => {
    expect(() =>
      assertConflictRejected(() => resolver.resolve("strict", { ...input, baseSeq: 0 }), { winningSeq: 0 }),
    ).toThrow(/accepted/);
  });

  it("fails on a wrong winner or a foreign error", () => {
    expect(() => assertConflictRejected(() => resolver.resolve("strict", input), { winningSeq: 5 })).toThrow(
      /winning entry to be 5/,
    );
    expect(() =>
      assertConflictRejected(
        () => {
          throw new Error("boom");
        },
        { winningSeq: 0 },
      ),
    ).toThrow(/ConflictError/);
  });
});

describe("assertRebasedOnto", () => {
  const resolver = createConflictResolver();
  const index = new BlameIndex();
  index.onApplied(entry(0, "u1"), { t: 0 }, { t: 1 });

  it("passes for a rebase applied on the head", () => {
    const decision = resolver.resolve("rebase", { paths: ["/t"], baseSeq: -1, headSeq: 0, changes: index });
    expect(() => assertRebasedOnto(decision, 0)).not.toThrow();
  });

  it("fails for a different base or a non-rebase decision", () => {
    const decision = resolver.resolve("rebase", { paths: ["/t"], baseSeq: -1, headSeq: 0, changes: index });
    expect(() => assertRebasedOnto(decision, 3)).toThrow(AssertionFailure);
    expect(() => assertRebasedOnto({ kind: "proceed" }, 0)).toThrow(/rebase decision/);
  });
});
