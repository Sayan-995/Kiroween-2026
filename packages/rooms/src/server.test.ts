import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { createMemoryLogStore } from "@syncengine/store";
import { describe, expect, it } from "vitest";
import { InProcessRoomLease } from "./lease.js";
import type { Module, VerifyStep } from "@syncengine/contracts";
import { createMemoryReceiptStore, createMemorySnapshotStore, createMemoryCheckpointStore } from "@syncengine/store";
import { RoomLeaseError, createServer } from "./server.js";

interface State {
  total: number;
}
interface Act {
  type: string;
  payload: number;
}
const schema: Schema = {
  safeParse: (v) => (typeof v === "number" ? { success: true } : { success: false, message: "number" }),
};
const app: AppDefinition<State, Act> = {
  id: "t",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: (_s, a) => (a.payload < 0 ? { ok: false, message: "negative" } : { ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};
const r = (s: string) => s as RoomId;
const act = (id: string, payload: number, actor = "u"): SignedAction => ({
  action: { type: "add", payload, actionId: id, baseSeq: 0, actor },
});

function setup() {
  let t = 1000;
  const clock = { now: () => t };
  return { clock, advance: (n: number) => (t += n) };
}

describe("createServer", () => {
  it("joins, submits, rejects and reopens after eviction with defaults only", async () => {
    const { clock, advance } = setup();
    const store = createMemoryLogStore();
    const server = createServer(app).clock(clock).store(store).idleTimeout(50).build();
    const room = r("a");

    await server.join(room, "u");
    const ok = await server.submit(room, act("1", 5));
    expect(ok.ok).toBe(true);
    const bad = await server.submit(room, act("2", -1));
    expect(bad.ok).toBe(false);
    const stranger = await server.submit(room, act("3", 1, "nobody"));
    expect(stranger).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
    const dup = await server.submit(room, act("1", 5));
    expect(dup).toMatchObject({ ok: true });
    expect((await store.head(room)).seq).toBe(1);

    advance(100);
    expect(await server.evictIdle()).toEqual([room]);
    expect(server.openRooms).toBe(0);

    const reopened = await server.join(room, "u");
    expect(reopened.state.total).toBe(5);
    expect((await server.submit(room, act("4", 2))).ok).toBe(true);
    const entries = [];
    for await (const e of store.read(room, 1, 2)) entries.push(e);
    expect(entries.map((e) => e.seq)).toEqual([1, 2]);
    await server.close();
  });

  it("refuses a room whose lease is held by another node", async () => {
    const { clock } = setup();
    const lease = new InProcessRoomLease(clock);
    await lease.acquire(r("x"), "other", 10_000);
    const server = createServer(app).clock(clock).lease(lease).nodeId("me").build();
    await expect(server.room(r("x"))).rejects.toBeInstanceOf(RoomLeaseError);
    expect(server.openRooms).toBe(0);
  });

  it("releases ownership on eviction so another node can take over", async () => {
    const { clock, advance } = setup();
    const lease = new InProcessRoomLease(clock);
    const server = createServer(app).clock(clock).lease(lease).nodeId("me").idleTimeout(10).build();
    await server.room(r("y"));
    expect(await lease.acquire(r("y"), "other", 100)).toBeUndefined();
    advance(20);
    await server.evictIdle();
    expect(await lease.acquire(r("y"), "other", 100)).toBeDefined();
  });

  it("applies module middleware and hooks, and works with no modules", async () => {
    const { clock } = setup();
    const seen: string[] = [];
    const mod: Module = {
      name: "audit",
      install(b) {
        b.use({
          async handle(env, _ctx, next) {
            seen.push(`mw:${env.action.actionId}`);
            return next();
          },
        });
        b.hook({ onEntry: (_room, e) => void seen.push(`entry:${e.seq}`) });
      },
    };
    const server = createServer(app).clock(clock).module(mod).build();
    await server.join(r("m"), "u");
    await server.submit(r("m"), act("1", 1));
    await server.close();
    expect(seen).toEqual(["mw:1", "entry:1"]);
  });

  it("lets a module set stores and add verify steps through the host", async () => {
    const { clock } = setup();
    const receipts = createMemoryReceiptStore();
    const snapshots = createMemorySnapshotStore();
    const checkpoints = createMemoryCheckpointStore();
    const step = (name: string): VerifyStep => ({ name, run: async () => undefined });
    const mod: Module = {
      name: "extras",
      install(host) {
        host.receiptStore(receipts);
        host.snapshotStore(snapshots);
        host.checkpointStore(checkpoints);
        host.verifyStep(step("one"));
        host.verifyStep(step("two"));
      },
    };
    const server = createServer(app).clock(clock).module(mod).build();
    expect(server.receipts).toBe(receipts);
    expect(server.verifySteps.map((s) => s.name)).toEqual(["one", "two"]);

    const bare = createServer(app).clock(clock).build();
    expect(bare.receipts).toBeUndefined();
    expect(bare.verifySteps).toEqual([]);
  });

  it("requires a clock", () => {
    expect(() => createServer(app).build()).toThrow(/clock/);
  });
});
