import type { AppDefinition, LogStore, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { anyOf, everyNEntries, never, onClose } from "@syncengine/replay";
import { createMemoryLogStore, createMemorySnapshotStore } from "@syncengine/store";
import { describe, expect, it } from "vitest";
import { createServer } from "./server.js";

interface State {
  total: number;
}
interface Act {
  type: "add";
  payload: number;
}

const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Act> = {
  id: "snapshots",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const room = "r" as RoomId;
const add = (n: number): SignedAction => ({
  action: { type: "add", payload: n, actionId: `a${n}`, baseSeq: 0, actor: "u" },
});

/** Log store that records the first sequence of every read. */
function spyStore(inner: LogStore, reads: number[]): LogStore {
  return {
    append: (r, e) => inner.append(r, e),
    head: (r) => inner.head(r),
    read: (r, from, to) => {
      reads.push(from);
      return inner.read(r, from, to);
    },
  };
}

describe("rooms and snapshots", () => {
  it("writes snapshots by policy and reopens from the nearest one, equal to a full replay", async () => {
    const log = createMemoryLogStore();
    const snapshots = createMemorySnapshotStore();
    const first = createServer(app)
      .clock({ now: () => 5 })
      .store(log)
      .snapshotStore(snapshots)
      .snapshotPolicy(everyNEntries(2))
      .build();
    await first.join(room, "u");
    for (let i = 1; i <= 5; i++) await first.submit(room, add(i));
    // Snapshots at seq 2 and 4; entry 5 is not yet covered.
    expect((await snapshots.nearest(room, 5))?.seq).toBe(4);
    expect((await snapshots.nearest(room, 3))?.seq).toBe(2);
    await first.close();

    const reads: number[] = [];
    const second = createServer(app)
      .clock({ now: () => 9 })
      .store(spyStore(log, reads))
      .snapshotStore(snapshots)
      .build();
    const reopened = await second.room(room);
    const plain = await createServer(app).clock({ now: () => 9 }).store(log).build().room(room);
    expect(reopened.state).toEqual({ total: 15 });
    expect(reopened.state).toEqual(plain.state);
    expect(reads).toContain(5); // replay began after the snapshot, not at entry 1
  });

  it("snapshots on close when the policy asks, and never otherwise", async () => {
    const snapshots = createMemorySnapshotStore();
    const server = createServer(app)
      .clock({ now: () => 5 })
      .snapshotStore(snapshots)
      .snapshotPolicy(onClose())
      .build();
    await server.join(room, "u");
    await server.submit(room, add(1));
    await server.submit(room, add(2));
    expect(await snapshots.nearest(room, 2)).toBeUndefined();
    await server.close();
    const saved = await snapshots.nearest(room, 2);
    expect(saved).toMatchObject({ seq: 2, state: { total: 3 }, time: 5 });
    expect(saved?.stateHash).toMatch(/^[0-9a-f]+$/);

    const quiet = createMemorySnapshotStore();
    const none = createServer(app).clock({ now: () => 5 }).snapshotStore(quiet).snapshotPolicy(never()).build();
    await none.join(room, "u");
    await none.submit(room, add(1));
    await none.close();
    expect(await quiet.nearest(room, 1)).toBeUndefined();
  });

  it("composes policies and writes no snapshot for rejected actions", async () => {
    const snapshots = createMemorySnapshotStore();
    const server = createServer(app)
      .clock({ now: () => 1 })
      .snapshotStore(snapshots)
      .snapshotPolicy(anyOf(everyNEntries(1), onClose()))
      .build();
    await server.join(room, "u");
    await server.submit(room, add(1));
    await server.submit(room, { action: { type: "nope", payload: 1, actionId: "x", baseSeq: 0, actor: "u" } });
    expect((await snapshots.nearest(room, 9))?.seq).toBe(1);
  });
});
