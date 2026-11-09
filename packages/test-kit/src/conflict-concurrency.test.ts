import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { LogEntry } from "@syncengine/contracts";
import { BlameIndex } from "@syncengine/blame";
import { ConflictError, createConflictResolver } from "@syncengine/conflict";

/**
 * Test-only wiring of the conflict resolver to the blame index through ChangeLookup.
 * The source packages stay independent of each other; only this harness joins them.
 */

interface State {
  readonly title: string;
  readonly notes: string;
}

interface Op {
  readonly actionId: string;
  readonly actor: string;
  readonly baseSeq: number;
  readonly policy: "strict" | "rebase";
  readonly field: keyof State;
  /** Appended to the current value of the field, so ordering is observable. */
  readonly text: string;
}

interface Stored {
  readonly seq: number;
  readonly op: Op;
  readonly appliedBaseSeq?: number;
}

const initial = (): State => ({ title: "", notes: "" });
const apply = (s: State, op: Op): State => ({ ...s, [op.field]: s[op.field] + op.text });
const touched = (op: Op): string[] => [`/${op.field}`];

const asEntry = (e: Stored): LogEntry =>
  ({
    seq: e.seq,
    signedAction: { action: { actionId: e.op.actionId, actor: e.op.actor } },
  }) as unknown as LogEntry;

/** A single room: log, current state and blame index, all owned by the instance. */
function createRoom() {
  const log: Stored[] = [];
  const blame = new BlameIndex();
  const resolver = createConflictResolver();
  let state = initial();

  return {
    log,
    blame,
    get state() {
      return state;
    },
    get headSeq() {
      return log.length - 1;
    },
    /** Returns the appended entry's seq, or throws ConflictError without logging. */
    submit(op: Op): number {
      const decision = resolver.resolve(op.policy, {
        paths: touched(op),
        baseSeq: op.baseSeq,
        headSeq: log.length - 1,
        changes: blame,
      });
      const stored: Stored = {
        seq: log.length,
        op,
        ...(decision.kind === "rebase" ? { appliedBaseSeq: decision.record.appliedBaseSeq } : {}),
      };
      const next = apply(state, op);
      blame.onApplied(asEntry(stored), state, next);
      log.push(stored);
      state = next;
      return stored.seq;
    },
  };
}

const replay = (log: readonly Stored[]): State => log.reduce((s, e) => apply(s, e.op), initial());

const op = (
  actionId: string,
  baseSeq: number,
  policy: Op["policy"],
  field: keyof State,
  text: string,
): Op => ({ actionId, actor: "u", baseSeq, policy, field, text });

describe("AC-12 strict policy under concurrency", () => {
  it("rejects a racing action on a changed path and names the winning entry", () => {
    const room = createRoom();
    room.submit(op("seed", -1, "strict", "notes", "n"));
    const winner = room.submit(op("w", 0, "strict", "title", "A"));

    let caught: unknown;
    try {
      room.submit(op("loser", 0, "strict", "title", "B"));
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(ConflictError);
    const err = caught as ConflictError;
    expect(err.winningSeq).toBe(winner);
    expect(err.rejection.winningSeq).toBe(winner);
    expect(err.rejection.details).toMatchObject({ paths: "/title" });
    // Rejected actions are never logged and leave state untouched.
    expect(room.log).toHaveLength(2);
    expect(room.state.title).toBe("A");
  });

  it("accepts a concurrent action on a different path", () => {
    const room = createRoom();
    room.submit(op("w", -1, "strict", "title", "A"));
    expect(() => room.submit(op("ok", -1, "strict", "notes", "N"))).not.toThrow();
    expect(room.state).toEqual({ title: "A", notes: "N" });
  });

  it("accepts the same path once the sender has seen the winner", () => {
    const room = createRoom();
    const winner = room.submit(op("w", -1, "strict", "title", "A"));
    room.submit(op("next", winner, "strict", "title", "B"));
    expect(room.state.title).toBe("AB");
  });

  it("names the latest winner when several entries raced", () => {
    const room = createRoom();
    room.submit(op("w1", -1, "strict", "title", "A"));
    const last = room.submit(op("w2", 0, "strict", "title", "B"));
    expect(() => room.submit(op("late", -1, "strict", "title", "C"))).toThrow(
      expect.objectContaining({ winningSeq: last }),
    );
  });

  it("agrees with a brute-force check of the log for arbitrary interleavings", () => {
    const step = fc.record({
      field: fc.constantFrom<keyof State>("title", "notes"),
      lag: fc.nat(4),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 25 }), (steps) => {
        const room = createRoom();
        steps.forEach((s, i) => {
          const baseSeq = Math.max(-1, room.headSeq - s.lag);
          const racing = room.log.filter((e) => e.seq > baseSeq && e.op.field === s.field);
          const o = op(`a${i}`, baseSeq, "strict", s.field, String(i));
          if (racing.length === 0) {
            room.submit(o);
          } else {
            const expected = Math.max(...racing.map((e) => e.seq));
            expect(() => room.submit(o)).toThrow(expect.objectContaining({ winningSeq: expected }));
          }
        });
      }),
    );
  });
});

describe("AC-13 rebase policy under concurrency", () => {
  it("applies a stale action to the latest state and records the applied base", () => {
    const room = createRoom();
    room.submit(op("w", -1, "strict", "title", "A"));
    const seq = room.submit(op("r", -1, "rebase", "title", "B"));

    expect(room.state.title).toBe("AB");
    expect(room.log[seq]?.appliedBaseSeq).toBe(0);
  });

  it("replay yields the same state as live application", () => {
    const room = createRoom();
    room.submit(op("w1", -1, "strict", "title", "A"));
    room.submit(op("r1", -1, "rebase", "title", "B"));
    room.submit(op("r2", 0, "rebase", "notes", "C"));
    room.submit(op("r3", 0, "rebase", "title", "D"));

    expect(replay(room.log)).toEqual(room.state);
  });

  it("replay matches live state for arbitrary mixes of policies and lags", () => {
    const step = fc.record({
      field: fc.constantFrom<keyof State>("title", "notes"),
      policy: fc.constantFrom<Op["policy"]>("strict", "rebase"),
      lag: fc.nat(4),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        const room = createRoom();
        steps.forEach((s, i) => {
          const baseSeq = Math.max(-1, room.headSeq - s.lag);
          try {
            room.submit(op(`a${i}`, baseSeq, s.policy, s.field, String(i)));
          } catch (e) {
            // Only strict actions may be rejected, and only with a conflict error.
            expect(s.policy).toBe("strict");
            expect(e).toBeInstanceOf(ConflictError);
          }
        });
        expect(replay(room.log)).toEqual(room.state);
      }),
    );
  });
});
