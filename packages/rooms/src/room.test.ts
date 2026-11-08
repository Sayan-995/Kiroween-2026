import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, Head, LogEntry, LogStore, SignedAction } from "@syncengine/contracts";
import { MiddlewareChain, PermissionCheck } from "@syncengine/engine";
import { describe, expect, it } from "vitest";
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
  validate: (_s, a) => (a.payload < 0 ? { ok: false, message: "negative" } : { ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

function memoryStore(): LogStore & { entries: Map<string, LogEntry[]> } {
  const entries = new Map<string, LogEntry[]>();
  const of = (r: string): LogEntry[] => entries.get(r) ?? entries.set(r, []).get(r)!;
  return {
    entries,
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
}

const act = (id: string, payload: number, actor = "u"): SignedAction => ({
  action: { type: "add", payload, actionId: id, baseSeq: 0, actor },
});

function build(store = memoryStore(), seen: string[] = []) {
  const factory = new RoomFactory<State, Act>({
    app,
    store,
    clock: { now: () => 7 },
    writerFor: (room) => ({
      async append(time, signedAction) {
        const seq = (await store.head(room)).seq + 1;
        const entry = { seq, signedAction, prevHash: "p", hash: `h${seq}`, time };
        await store.append(room, entry);
        return entry;
      },
    }),
    chain: new MiddlewareChain([new PermissionCheck({ member: ["add"], viewer: [] })]),
    permissions: { member: ["add"], viewer: [] },
    rngFor: () => ({ nextInt: () => 0 }),
    hooks: [
      {
        onEntry: (room, e) => void seen.push(`${room}:${e.seq}`),
        onClose: (room) => void seen.push(`close:${room}`),
      },
    ],
  });
  return { factory, store, seen };
}

describe("rooms", () => {
  it("moves through created, active, idle and closed", async () => {
    const { factory, seen } = build();
    const room = factory.create("r");
    expect(room.status).toBe("created");
    await expect(room.submit(act("a", 1))).rejects.toThrow();
    await room.open();
    expect(room.status).toBe("active");
    expect(await room.markIdle()).toBe(true);
    expect(room.status).toBe("idle");
    room.setRole("u", "member");
    await room.submit(act("a", 1));
    expect(room.status).toBe("active");
    await room.close();
    expect(room.status).toBe("closed");
    expect(seen).toEqual(["r:1", "close:r"]);
    await expect(room.submit(act("b", 1))).rejects.toThrow();
  });

  it("tracks roles, exposes permission checks and rejects non-members and forbidden roles", async () => {
    const { factory } = build();
    const room = await factory.open("r");
    room.setRole("u", "member");
    room.setRole("v", "viewer");
    expect(room.can("u", "add")).toBe(true);
    expect(room.can("v", "add")).toBe(false);
    expect(room.can("x", "add")).toBe(false);
    expect(room.roleOf("v")).toBe("viewer");

    expect(await room.submit(act("a", 1, "x"))).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
    expect(await room.submit(act("b", 1, "v"))).toMatchObject({ ok: false, code: ErrorCodes.FORBIDDEN });
    expect(await room.submit(act("c", -1))).toMatchObject({ ok: false, code: ErrorCodes.INVALID });
    expect(room.state).toEqual({ total: 0 });
    expect(room.removeMember("v")).toBe(true);
    expect(room.members().size).toBe(1);
  });

  it("serializes concurrent submits and recovers state from the log on open", async () => {
    const { factory } = build();
    const room = await factory.open("r");
    room.setRole("u", "member");
    const outcomes = await Promise.all([1, 2, 3, 4].map((n) => room.submit(act(`a${n}`, n))));
    expect(outcomes.map((o) => (o.ok ? o.entry.seq : 0))).toEqual([1, 2, 3, 4]);
    expect(room.state).toEqual({ total: 10 });
    await room.close();

    const reopened = await factory.open("r");
    expect(reopened.state).toEqual({ total: 10 });
    const other = await factory.open("other");
    expect(other.state).toEqual({ total: 0 });
  });
});
