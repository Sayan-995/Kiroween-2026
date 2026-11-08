import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createSyncClient } from "@syncengine/client";
import type { ActionResult, Scheduler, SyncClient } from "@syncengine/client";
import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, Authenticator, ConflictRejection, Identity, RoomId, Schema } from "@syncengine/contracts";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { createWsClientTransport, createWsServerTransport } from "@syncengine/transport";
import type { ClientSocket } from "@syncengine/transport";
import { verifyExportLines } from "@syncengine/verify";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { createGateway } from "./index.js";

interface State {
  values: Record<string, number>;
}
interface SetAct {
  type: "set";
  payload: { key: string; value: number };
}

const schema: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, SetAct> = {
  id: "ws-e2e",
  version: 1,
  actions: { set: { schema, policy: "strict", paths: (p) => [`/values/${(p as SetAct["payload"]).key}`] } },
  initialState: () => ({ values: {} }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ values: { ...s.values, [a.payload.key]: a.payload.value } }),
};

const ROOM = "e2e" as RoomId;
const hash = createSha256();
const rngFor = (seq: number) => rngForEntry(hash, ROOM, seq);

const tokens: Record<string, Identity> = {
  "token-a": { actor: "alice", role: "member" },
  "token-b": { actor: "bob", role: "member" },
  "token-c": { actor: "carol", role: "member" },
};
const authenticator: Authenticator = {
  authenticate: async (_conn, request) => (request.credentials ? tokens[request.credentials] : undefined),
};

/** Polls until `cond` holds; fails the test after `ms` instead of hanging. */
async function waitFor(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const started = Date.now();
  while (!cond()) {
    if (Date.now() - started > ms) throw new Error(`timed out waiting for ${what}`);
    await new Promise<void>((resolve) => setTimeout(resolve, 5));
  }
}

/** Reconnect timer the test releases by hand, so the offline window is deterministic. */
function manualScheduler(): { scheduler: Scheduler; pending: Array<() => void> } {
  const pending: Array<() => void> = [];
  return {
    pending,
    scheduler: {
      schedule(_delay, callback) {
        pending.push(callback);
        return () => {
          const i = pending.indexOf(callback);
          if (i >= 0) pending.splice(i, 1);
        };
      },
    },
  };
}

const cleanups: Array<() => Promise<void> | void> = [];
afterEach(async () => {
  for (const fn of cleanups.splice(0).reverse()) await fn();
});

async function startStack() {
  const store = createMemoryLogStore();
  const server = createServer(app).clock({ now: () => 1_000 }).store(store).hashAlgorithm(hash).build();
  const wss = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  await new Promise<void>((resolve) => wss.once("listening", () => resolve()));
  const gateway = createGateway({
    transport: createWsServerTransport({ server: wss, heartbeatIntervalMs: 0 }),
    server,
    store,
    authenticator,
  });
  gateway.start();
  cleanups.push(async () => {
    gateway.stop();
    await new Promise<void>((resolve) => wss.close(() => resolve()));
    await server.close();
  });
  return { server, store, url: `ws://127.0.0.1:${(wss.address() as AddressInfo).port}` };
}

function connectClient(url: string, name: string, token: string) {
  const sockets: WebSocket[] = [];
  const timers = manualScheduler();
  const client: SyncClient<State> = createSyncClient<State, SetAct>({
    roomId: ROOM,
    app,
    rngFor,
    actor: name,
    credentials: token,
    newActionId: () => randomUUID(),
    scheduler: timers.scheduler,
    createTransport: () =>
      createWsClientTransport({
        url,
        createSocket: (u) => {
          const socket = new WebSocket(u);
          sockets.push(socket);
          return socket as unknown as ClientSocket;
        },
      }),
  });
  let state = "idle";
  client.onStateChange((s) => (state = s));
  let lastSeq = 0;
  client.onChange((_s, seq) => (lastSeq = seq));
  cleanups.push(() => {
    client.close();
    for (const s of sockets) s.terminate();
  });
  client.start();
  return {
    client,
    timers,
    state: () => state,
    lastSeq: () => lastSeq,
    dropSocket: () => sockets[sockets.length - 1]!.close(),
    set: (key: string, value: number) => client.submit({ type: "set", payload: { key, value } }),
  };
}

describe("end-to-end over real WebSockets", () => {
  it("syncs concurrent clients, rejects a conflict, catches up after a drop, and exports a verifiable log", async () => {
    const { server, store, url } = await startStack();
    const a = connectClient(url, "alice", "token-a");
    const b = connectClient(url, "bob", "token-b");
    const c = connectClient(url, "carol", "token-c");
    const all = [a, b, c];
    await waitFor(() => all.every((x) => x.state() === "joined"), "all clients joined");

    // Concurrent, non-conflicting writes: each client owns its keys.
    const first = await Promise.all(
      all.flatMap((x, i) => [1, 2, 3].map((n) => x.set(`k${i}-${n}`, n))),
    );
    expect(first.every((r) => r.ok)).toBe(true);
    await waitFor(() => all.every((x) => x.lastSeq() === 9), "all mirrors at seq 9");

    // Carol loses her connection; the reconnect timer is held until released.
    c.dropSocket();
    await waitFor(() => c.state() === "reconnecting" && c.timers.pending.length === 1, "carol reconnecting");

    // The others carry on and one of them takes the shared key.
    const during = await Promise.all([a.set("shared", 1), b.set("b-extra", 7)]);
    expect(during.every((r) => r.ok)).toBe(true);
    await waitFor(() => a.lastSeq() === 11 && b.lastSeq() === 11, "others at seq 11");
    expect(c.lastSeq()).toBe(9);

    // Carol writes while offline from the old base: one conflicting, one independent.
    const conflicting = c.set("shared", 99);
    const independent = c.set("c-extra", 5);
    c.timers.pending.shift()!();
    const [lost, kept] = (await Promise.all([conflicting, independent])) as [ActionResult, ActionResult];

    expect(lost.ok).toBe(false);
    if (!lost.ok) {
      expect(lost.rejection.code).toBe(ErrorCodes.CONFLICT);
      const winner = (lost.rejection as ConflictRejection).winningSeq;
      expect(winner).toBeGreaterThanOrEqual(10);
      expect(winner).toBeLessThanOrEqual(11);
    }
    expect(kept.ok).toBe(true);

    // Everyone converges on the server's state.
    const room = await server.room(ROOM);
    const head = (await store.head(ROOM)).seq;
    expect(head).toBe(12);
    await waitFor(() => all.every((x) => x.lastSeq() === head), "all mirrors at head");
    for (const x of all) expect(x.client.getState()).toEqual(room.state);
    expect(room.state.values["shared"]).toBe(1);
    expect(room.state.values["c-extra"]).toBe(5);

    // The exported log verifies offline, and the rejected action was never logged.
    const lines: string[] = [];
    for await (const line of server.exportRoom(ROOM)) lines.push(line);
    expect(lines.filter((l) => l.includes('"kind":"entry"'))).toHaveLength(12);
    expect(lines.join("\n")).not.toContain('"value":99');
    const verdict = await verifyExportLines(() => lines, { app, hashAlgorithm: hash, rngFor, roleOf: () => "replay" });
    expect(verdict).toMatchObject({ ok: true });
  });

  it("refuses a join with unknown credentials", async () => {
    const { url } = await startStack();
    const socket = new WebSocket(url);
    cleanups.push(() => socket.terminate());
    const replies: unknown[] = [];
    socket.on("message", (data) => replies.push(JSON.parse(String(data))));
    await new Promise<void>((resolve) => socket.once("open", () => resolve()));
    socket.send(JSON.stringify({ type: "join", roomId: ROOM, lastSeq: 0, credentials: "bogus" }));
    await waitFor(() => replies.length > 0, "a reply to the join");
    expect(replies[0]).toMatchObject({ type: "reject", rejection: { code: ErrorCodes.FORBIDDEN } });
  });
}, 20_000);
