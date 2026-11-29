import type { AppDefinition, LogEntry, Transport, TransportHandler } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import { createSyncClient } from "./sync-client.js";

interface Act {
  readonly type: string;
  readonly payload: { readonly by: number };
}
interface Counter {
  readonly total: number;
  readonly draws: number;
}

// Uses ctx.rng, ctx.seq and ctx.time so a wrong context would diverge.
const app: AppDefinition<Counter, Act> = {
  id: "counter",
  version: 1,
  actions: {},
  initialState: () => ({ total: 0, draws: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a, ctx) => ({ total: s.total + a.payload.by + ctx.seq + ctx.time, draws: s.draws + ctx.rng.nextInt(10) }),
};
const rngFor = (seq: number) => ({ nextInt: (max: number) => (seq * 7 + 3) % max });

const entry = (seq: number): LogEntry => ({
  seq,
  signedAction: { action: { type: "inc", payload: { by: seq }, actionId: `a${seq}`, baseSeq: seq - 1, actor: "bob" } },
  prevHash: `h${seq - 1}`,
  hash: `h${seq}`,
  time: seq * 10,
});

/** Server-side replay: folds the whole log with the same rules. */
function replay(entries: readonly LogEntry[]): Counter {
  let s = app.initialState({ rng: rngFor(0), time: 0 });
  for (const e of entries) {
    const a = e.signedAction.action as unknown as Act;
    s = app.apply(s, a, { actor: e.signedAction.action.actor, role: "member", seq: e.seq, time: e.time, rng: rngFor(e.seq) });
  }
  return s;
}

class FakeTransport implements Transport {
  handler?: TransportHandler;
  sent: ProtocolMessage[] = [];
  listen(handler: TransportHandler): void {
    this.handler = handler;
  }
  send(_conn: string, msg: string | Uint8Array): void {
    this.sent.push(JSON.parse(String(msg)) as ProtocolMessage);
  }
  close(): void {}
  deliver(msg: ProtocolMessage): void {
    this.handler!.onMessage("c", JSON.stringify(msg));
  }
}

function setup() {
  const transports: FakeTransport[] = [];
  const timers: (() => void)[] = [];
  const client = createSyncClient<Counter, Act>({
    roomId: "r1",
    actor: "bob",
    app,
    rngFor,
    newActionId: () => "x",
    scheduler: { schedule: (_d, run) => (timers.push(run), () => {}) },
    createTransport: () => {
      const t = new FakeTransport();
      transports.push(t);
      return t;
    },
  });
  return { client, transports, timers };
}

const log = [1, 2, 3, 4, 5, 6].map(entry);
const catchUp = (entries: LogEntry[], done = true): ProtocolMessage => ({ type: "catch-up", roomId: "r1", entries, done });

describe("SyncClient mirror", () => {
  it("converges to the server replay state after reconnect catch-up", () => {
    const { client, transports, timers } = setup();
    const seen: number[] = [];
    client.onChange((_s, seq) => seen.push(seq));
    client.start();
    transports[0]!.handler!.onConnect("c");
    transports[0]!.deliver(catchUp(log.slice(0, 2)));
    transports[0]!.deliver({ type: "entry", roomId: "r1", entry: log[2]! });
    transports[0]!.deliver({ type: "entry", roomId: "r1", entry: log[2]! }); // duplicate
    expect(client.getState()).toEqual(replay(log.slice(0, 3)));

    transports[0]!.handler!.onClose("c");
    timers[0]!();
    transports[1]!.handler!.onConnect("c");
    expect(transports[1]!.sent[0]).toEqual({ type: "join", roomId: "r1", lastSeq: 3 });
    transports[1]!.deliver(catchUp(log.slice(3)));
    expect(client.getState()).toEqual(replay(log));
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("reports each applied entry with the state before it", () => {
    const { client, transports } = setup();
    const seen: Array<{ seq: number; entrySeq: number; before: Counter; after: Counter }> = [];
    client.onChange((after, seq, e, before) => seen.push({ seq, entrySeq: e.seq, before, after }));
    client.start();
    transports[0]!.handler!.onConnect("c");
    transports[0]!.deliver(catchUp(log.slice(0, 2)));
    expect(seen.map((s) => [s.seq, s.entrySeq])).toEqual([[1, 1], [2, 2]]);
    expect(seen[0]!.before).toEqual(replay([]));
    expect(seen[1]!.before).toEqual(seen[0]!.after);
    expect(seen[1]!.after).toEqual(replay(log.slice(0, 2)));
  });

  it("never applies out of order: a gap triggers one rejoin from lastSeq", () => {
    const { client, transports } = setup();
    client.start();
    transports[0]!.handler!.onConnect("c");
    transports[0]!.deliver(catchUp(log.slice(0, 1)));
    transports[0]!.deliver({ type: "entry", roomId: "r1", entry: log[3]! });
    transports[0]!.deliver({ type: "entry", roomId: "r1", entry: log[4]! });
    expect(client.getState()).toEqual(replay(log.slice(0, 1)));
    expect(transports[0]!.sent.filter((m) => m.type === "join")).toHaveLength(2);
    expect(transports[0]!.sent[1]).toEqual({ type: "join", roomId: "r1", lastSeq: 1 });

    transports[0]!.deliver(catchUp(log.slice(1, 5)));
    expect(client.getState()).toEqual(replay(log.slice(0, 5)));
  });
});
