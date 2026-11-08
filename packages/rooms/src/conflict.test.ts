import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, ConflictDetails, RoomId, Schema, SignedAction } from "@syncengine/contracts";
import { createMemoryLogStore } from "@syncengine/store";
import { describe, expect, it } from "vitest";
import { createServer } from "./server.js";

interface State {
  cells: Record<string, number>;
}
interface Payload {
  key: string;
  value: number;
}
interface Act {
  type: "set" | "add" | "pick";
  payload: Payload;
}

const schema: Schema = {
  safeParse: (v) => (typeof v === "object" && v !== null ? { success: true } : { success: false, message: "object" }),
};
const paths = (p: unknown): string[] => [`/cells/${(p as Payload).key}`];
const seen: (ConflictDetails | undefined)[] = [];

const app: AppDefinition<State, Act> = {
  id: "conflict-wiring",
  version: 1,
  actions: {
    set: { schema, policy: "strict", paths },
    add: { schema, policy: "rebase", paths },
    pick: { schema, policy: "custom", paths },
  },
  initialState: () => ({ cells: { x: 0 } }),
  validate: (_s, a, ctx) => {
    if (a.type === "pick") seen.push(ctx.conflict);
    return a.type === "pick" && ctx.conflict ? { ok: false, message: "lost" } : { ok: true };
  },
  apply: (s, a) => ({
    cells: {
      ...s.cells,
      [a.payload.key]: a.type === "add" ? (s.cells[a.payload.key] ?? 0) + a.payload.value : a.payload.value,
    },
  }),
};

const room = "r" as RoomId;
const sign = (type: Act["type"], id: string, baseSeq: number, value: number): SignedAction => ({
  action: { type, payload: { key: "x", value }, actionId: id, baseSeq, actor: "u" },
});

async function start() {
  const store = createMemoryLogStore();
  const server = createServer(app).clock({ now: () => 1000 }).store(store).build();
  const joined = await server.join(room, "u");
  return { server, store, joined };
}

describe("conflict policies through server.submit", () => {
  it("strict rejects a stale write with the winning seq and logs nothing", async () => {
    const { server, store } = await start();
    expect((await server.submit(room, sign("set", "1", 0, 5))).ok).toBe(true);
    const stale = await server.submit(room, sign("set", "2", 0, 9));
    expect(stale).toMatchObject({ ok: false, code: ErrorCodes.CONFLICT, winningSeq: 1 });
    expect((await store.head(room)).seq).toBe(1);
    expect((await server.submit(room, sign("set", "3", 1, 9))).ok).toBe(true);
    await server.close();
  });

  it("rebase applies on the latest state and replays identically after reopening", async () => {
    const { server, store, joined } = await start();
    await server.submit(room, sign("add", "1", 0, 5));
    expect((await server.submit(room, sign("add", "2", 0, 3))).ok).toBe(true);
    expect(joined.state.cells.x).toBe(8);
    await server.close();

    const again = createServer(app).clock({ now: () => 2000 }).store(store).build();
    expect((await again.join(room, "u")).state.cells.x).toBe(8);
    await again.close();
  });

  it("custom exposes ctx.conflict to validate", async () => {
    const { server } = await start();
    await server.submit(room, sign("set", "1", 0, 5));
    seen.length = 0;
    const out = await server.submit(room, sign("pick", "2", 0, 7));
    expect(out).toMatchObject({ ok: false, message: "lost" });
    expect(seen).toEqual([{ winningSeq: 1, paths: ["/cells/x"] }]);
    seen.length = 0;
    expect((await server.submit(room, sign("pick", "3", 1, 7))).ok).toBe(true);
    expect(seen).toEqual([undefined]);
    await server.close();
  });
});
