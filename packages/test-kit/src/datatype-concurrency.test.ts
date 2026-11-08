import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { LogEntry } from "@syncengine/contracts";
import { BlameIndex } from "@syncengine/blame";
import { ConflictError, createConflictResolver } from "@syncengine/conflict";
import { counter, list, listIds, listValues, type ListValue } from "@syncengine/datatypes";

/**
 * Test-only wiring of the counter and list datatypes to the conflict resolver and
 * blame index. The source packages stay independent; only this harness joins them.
 */

interface State {
  readonly count: string;
  readonly items: ListValue;
}

type Op = {
  readonly actionId: string;
  readonly baseSeq: number;
  readonly policy: "strict" | "rebase";
} & (
  | { readonly kind: "inc"; readonly delta: number | string }
  | { readonly kind: "insert"; readonly afterId: string | null; readonly id: string }
  | { readonly kind: "move"; readonly id: string; readonly afterId: string | null }
  | { readonly kind: "remove"; readonly id: string }
);

const initial = (): State => ({ count: counter.zero, items: {} });

/** Pure transition; `seq` is the seq of the entry being applied. */
function apply(s: State, op: Op, seq: number): State {
  switch (op.kind) {
    case "inc":
      return { ...s, count: counter.add(s.count, op.delta) };
    case "insert":
      return { ...s, items: list.insertAfter(s.items, op.afterId, op.id, op.id, seq) };
    case "move":
      return { ...s, items: list.move(s.items, op.id, op.afterId, seq) };
    case "remove":
      return { ...s, items: list.remove(s.items, op.id) };
  }
}

const touched = (op: Op): string[] => (op.kind === "inc" ? ["/count"] : [`/items/${op.id}`]);

const asEntry = (seq: number, op: Op): LogEntry =>
  ({ seq, signedAction: { action: { actionId: op.actionId, actor: "u" } } }) as unknown as LogEntry;

function createRoom() {
  const log: Op[] = [];
  const blame = new BlameIndex();
  const resolver = createConflictResolver();
  let state = initial();

  return {
    log,
    get state() {
      return state;
    },
    get headSeq() {
      return log.length - 1;
    },
    /** Returns the appended seq; throws ConflictError (nothing logged) or a datatype error. */
    submit(op: Op): number {
      resolver.resolve(op.policy, {
        paths: touched(op),
        baseSeq: op.baseSeq,
        headSeq: log.length - 1,
        changes: blame,
      });
      const seq = log.length;
      const next = apply(state, op, seq);
      blame.onApplied(asEntry(seq, op), state, next);
      log.push(op);
      state = next;
      return seq;
    },
  };
}

/** A fresh replica rebuilt from nothing but the log. */
const replay = (log: readonly Op[]): State => log.reduce((s, o, seq) => apply(s, o, seq), initial());

const inc = (id: string, baseSeq: number, policy: Op["policy"], delta: number | string): Op => ({
  actionId: id,
  baseSeq,
  policy,
  kind: "inc",
  delta,
});

const insert = (
  id: string,
  baseSeq: number,
  afterId: string | null,
  policy: Op["policy"] = "rebase",
): Op => ({ actionId: `ins-${id}`, baseSeq, policy, kind: "insert", afterId, id });

describe("AC-14 concurrent counter changes all count", () => {
  it("rebase counts every concurrent increment on the latest state", () => {
    const room = createRoom();
    room.submit(inc("seed", -1, "rebase", 10));
    // Three clients all saw only the seed.
    room.submit(inc("a", 0, "rebase", 5));
    room.submit(inc("b", 0, "rebase", -3));
    room.submit(inc("c", 0, "rebase", 7));

    expect(room.state.count).toBe("19");
    expect(replay(room.log)).toEqual(room.state);
  });

  it("strict rejects a racing increment on the same counter, so the client must rebase", () => {
    const room = createRoom();
    const winner = room.submit(inc("w", -1, "strict", 1));

    expect(() => room.submit(inc("loser", -1, "strict", 2))).toThrow(
      expect.objectContaining({ winningSeq: winner }),
    );
    expect(room.log).toHaveLength(1);

    room.submit(inc("retry", -1, "rebase", 2));
    expect(room.state.count).toBe("3");
  });

  it("keeps exact sums beyond the safe integer range", () => {
    const room = createRoom();
    room.submit(inc("a", -1, "rebase", "9007199254740993"));
    room.submit(inc("b", -1, "rebase", "9007199254740993"));
    expect(room.state.count).toBe("18014398509481986");
  });

  it("the final value equals the sum of all deltas in any arrival order", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1000, max: 1000 }), { maxLength: 20 }), (deltas) => {
        const forward = createRoom();
        const backward = createRoom();
        deltas.forEach((d, i) => forward.submit(inc(`f${i}`, -1, "rebase", d)));
        [...deltas].reverse().forEach((d, i) => backward.submit(inc(`b${i}`, -1, "rebase", d)));

        const sum = deltas.reduce((a, d) => a + d, 0).toString();
        expect(forward.state.count).toBe(sum);
        expect(backward.state.count).toBe(sum);
        expect(replay(forward.log).count).toBe(sum);
      }),
    );
  });
});

describe("AC-15 concurrent ordered-list inserts do not collide", () => {
  it("keeps both items when two clients insert into the same gap", () => {
    const room = createRoom();
    room.submit(insert("x", -1, null));
    room.submit(insert("z", 0, "x"));
    // Both clients saw only seq 1 and insert between x and z.
    room.submit(insert("a", 1, "x"));
    room.submit(insert("b", 1, "x"));

    const ids = listIds(room.state.items);
    expect(ids).toHaveLength(4);
    expect(new Set(ids)).toEqual(new Set(["x", "z", "a", "b"]));
    expect(ids[0]).toBe("x");
    expect(ids[3]).toBe("z");
    const positions = Object.values(room.state.items).map((i) => i.pos);
    expect(new Set(positions).size).toBe(4);
  });

  it("strict inserts with distinct IDs never conflict, even at the same gap", () => {
    const room = createRoom();
    room.submit(insert("x", -1, null, "strict"));
    expect(() => room.submit(insert("a", -1, "x", "strict"))).not.toThrow();
    expect(() => room.submit(insert("b", -1, "x", "strict"))).not.toThrow();
    expect(listValues(room.state.items)).toEqual(["x", "b", "a"]);
  });

  it("strict rejects a concurrent edit of the same item", () => {
    const room = createRoom();
    room.submit(insert("x", -1, null, "strict"));
    const winner = room.submit({ actionId: "rm", baseSeq: 0, policy: "strict", kind: "remove", id: "x" });
    const err = (() => {
      try {
        room.submit({ actionId: "mv", baseSeq: 0, policy: "strict", kind: "move", id: "x", afterId: null });
      } catch (e) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).winningSeq).toBe(winner);
  });

  it("every replica replaying the same log gets the same order", () => {
    const room = createRoom();
    room.submit(insert("x", -1, null));
    room.submit(insert("a", 0, "x"));
    room.submit(insert("b", 0, "x"));
    room.submit(insert("c", 0, null));
    room.submit({ actionId: "mv", baseSeq: 3, policy: "rebase", kind: "move", id: "c", afterId: "a" });
    room.submit({ actionId: "rm", baseSeq: 3, policy: "rebase", kind: "remove", id: "b" });

    const replicaA = replay(room.log);
    const replicaB = replay(room.log);
    expect(replicaA).toEqual(room.state);
    expect(listIds(replicaB.items)).toEqual(listIds(room.state.items));
    expect(JSON.stringify(replicaB)).toBe(JSON.stringify(room.state));
  });

  it("arbitrary concurrent inserts and increments keep every item and replay identically", () => {
    const step = fc.record({
      kind: fc.constantFrom("insert", "inc"),
      lag: fc.nat(4),
      pick: fc.nat(30),
      delta: fc.integer({ min: -50, max: 50 }),
    });
    fc.assert(
      fc.property(fc.array(step, { maxLength: 30 }), (steps) => {
        const room = createRoom();
        let total = 0;
        const inserted: string[] = [];
        steps.forEach((s, i) => {
          const baseSeq = Math.max(-1, room.headSeq - s.lag);
          if (s.kind === "inc") {
            room.submit(inc(`i${i}`, baseSeq, "rebase", s.delta));
            total += s.delta;
          } else {
            // The anchor is any item that already exists, as a client would pick.
            const existing = listIds(room.state.items);
            const afterId = existing.length === 0 || s.pick % 5 === 0 ? null : (existing[s.pick % existing.length] as string);
            room.submit(insert(`n${i}`, baseSeq, afterId));
            inserted.push(`n${i}`);
          }
        });

        const ids = listIds(room.state.items);
        expect([...ids].sort()).toEqual([...inserted].sort());
        expect(new Set(Object.values(room.state.items).map((x) => x.pos)).size).toBe(inserted.length);
        expect(room.state.count).toBe(String(total));
        expect(replay(room.log)).toEqual(room.state);
        expect(listIds(replay(room.log).items)).toEqual(ids);
      }),
    );
  });
});
