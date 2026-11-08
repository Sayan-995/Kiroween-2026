import type { AppDefinition, Head, LogEntry, LogStore, RoomId, SignedAction } from "@syncengine/contracts";
import { MiddlewareChain, PermissionCheck } from "@syncengine/engine";
import { describe, expect, it } from "vitest";
import { RoomRegistry } from "./registry.js";
import { RoomFactory } from "./room.js";

interface State {
  total: number;
}
interface Act {
  type: string;
  payload: number;
}

const app: AppDefinition<State, Act> = {
  id: "t",
  version: 1,
  actions: {},
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const act = (id: string, payload: number): SignedAction => ({
  action: { type: "add", payload, actionId: id, baseSeq: 0, actor: "u" },
});

function setup(options: { maxRooms?: number } = {}) {
  const logs = new Map<string, LogEntry[]>();
  const of = (r: string): LogEntry[] => logs.get(r) ?? logs.set(r, []).get(r)!;
  const store: LogStore = {
    async append(room, entry) {
      of(room).push(entry);
    },
    async *read(room, from, to) {
      for (const e of of(room)) if (e.seq >= from && e.seq <= to) yield e;
    },
    async head(room): Promise<Head> {
      const last = of(room).at(-1);
      return last ? { seq: last.seq, hash: last.hash } : { seq: 0 };
    },
  };
  const time = { t: 0 };
  const clock = { now: () => time.t };
  const factory = new RoomFactory<State, Act>({
    app,
    store,
    clock,
    writerFor: (room) => ({
      async append(t, signedAction) {
        const seq = (await store.head(room)).seq + 1;
        const entry = { seq, signedAction, prevHash: "p", hash: `h${seq}`, time: t };
        await store.append(room, entry);
        return entry;
      },
    }),
    chain: new MiddlewareChain([new PermissionCheck({ member: ["add"] }) ]),
    permissions: { member: ["add"] },
    rngFor: () => ({ nextInt: () => 0 }),
  });
  const opens: RoomId[] = [];
  const registry = new RoomRegistry<State, Act>({
    factory: {
      open: (id) => {
        opens.push(id);
        return factory.open(id);
      },
    },
    clock,
    idleTimeout: 10,
    ...options,
  });
  return { registry, time, opens };
}

describe("room registry", () => {
  it("shares one open among concurrent callers", async () => {
    const { registry, opens } = setup();
    const rooms = await Promise.all([registry.get("a"), registry.get("a"), registry.get("a")]);
    expect(new Set(rooms).size).toBe(1);
    expect(opens).toEqual(["a"]);
  });

  it("evicts idle rooms, keeps fresh ones, and reloads from the log", async () => {
    const { registry, time, opens } = setup();
    const a = await registry.get("a");
    a.setRole("u", "member");
    await a.submit(act("1", 5));
    time.t = 5;
    await registry.get("b");
    time.t = 10;
    expect(await registry.evictIdle()).toEqual(["a"]);
    expect(a.status).toBe("closed");
    expect(registry.has("b")).toBe(true);

    const again = await registry.get("a");
    expect(again).not.toBe(a);
    expect(again.state).toEqual({ total: 5 });
    expect(opens).toEqual(["a", "b", "a"]);
  });

  it("does not evict a room that received work during the sweep", async () => {
    const { registry, time } = setup();
    const a = await registry.get("a");
    a.setRole("u", "member");
    time.t = 20;
    const sweep = registry.evictIdle();
    const same = await registry.get("a");
    await same.submit(act("1", 1));
    expect(await sweep).toEqual([]);
    expect(a.status).not.toBe("closed");
    expect(registry.has("a")).toBe(true);
  });

  it("evicts least recently used rooms beyond maxRooms", async () => {
    const { registry, time } = setup({ maxRooms: 2 });
    await registry.get("a");
    time.t = 1;
    await registry.get("b");
    time.t = 2;
    await registry.get("a");
    time.t = 3;
    await registry.get("c");
    expect(registry.has("b")).toBe(false);
    expect(registry.has("a") && registry.has("c")).toBe(true);
  });

  it("closes every room on closeAll", async () => {
    const { registry } = setup();
    const [a, b] = await Promise.all([registry.get("a"), registry.get("b")]);
    await registry.closeAll();
    expect([a.status, b.status, registry.size]).toEqual(["closed", "closed", 0]);
  });
});
