import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createSyncClient } from "@syncengine/client";
import type {
  AppDefinition,
  ConnectionId,
  Schema,
  Transport,
  TransportHandler,
  TransportMessage,
} from "@syncengine/contracts";
import { everyNEntries } from "@syncengine/replay";
import { createMemoryLogStore, createMemorySnapshotStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createMessageTransport, createSession } from "@syncengine/transport";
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
  id: "state-at",
  version: 1,
  actions: { add: { schema } },
  initialState: () => ({ total: 0 }),
  validate: () => ({ ok: true }),
  apply: (s, a) => ({ total: s.total + a.payload }),
};

const ROOM = "r";
const sha = createSha256();

/** Client-side transport bound to the server's FakeTransport. */
class ClientLink implements Transport {
  private conn: ConnectionId | undefined;
  private handler: TransportHandler | undefined;
  constructor(
    private readonly fake: FakeTransport,
    private readonly links: Map<ConnectionId, ClientLink>,
  ) {}
  listen(handler: TransportHandler): void {
    this.handler = handler;
    this.conn = this.fake.connect();
    this.links.set(this.conn, this);
    handler.onConnect(this.conn);
  }
  send(_conn: ConnectionId, msg: TransportMessage): void {
    this.fake.clientSend(this.conn as ConnectionId, msg);
  }
  close(): void {
    this.fake.drop(this.conn as ConnectionId);
  }
  deliver(msg: TransportMessage): void {
    this.handler?.onMessage(this.conn as ConnectionId, msg);
  }
}

async function setup(withSnapshots: boolean) {
  const store = createMemoryLogStore();
  const fake = new FakeTransport();
  const wire = createMessageTransport(fake);
  const builder = createServer(app).clock(new FakeClock(1_000)).store(store).hashAlgorithm(sha);
  if (withSnapshots) builder.snapshotStore(createMemorySnapshotStore()).snapshotPolicy(everyNEntries(2));
  const server = builder.build();
  const session = createSession({ store, transport: wire, stateAt: server.stateAt });
  wire.listen({
    onConnect() {},
    onInvalid() {},
    onClose: (conn) => session.close(conn),
    onMessage(conn, msg) {
      if (msg.type === "join") void session.join(conn, msg);
      else if (msg.type === "replay") void session.replay(conn, msg);
      else if (msg.type === "action") {
        void server.submit(msg.roomId, msg.signedAction).then((outcome) => {
          const actionId = msg.signedAction.action.actionId;
          if (outcome.ok) {
            wire.send(conn, { type: "ack", roomId: msg.roomId, actionId, seq: outcome.entry.seq });
            session.publish(msg.roomId, outcome.entry);
          } else wire.send(conn, { type: "reject", roomId: msg.roomId, actionId, rejection: outcome });
        });
      }
    },
  });
  const links = new Map<ConnectionId, ClientLink>();
  const settle = async (): Promise<void> => {
    for (let quiet = 0; quiet < 3; ) {
      await new Promise<void>((resolve) => setImmediate(resolve));
      let moved = false;
      for (const [conn, link] of links) {
        for (const msg of fake.drain(conn)) {
          link.deliver(msg);
          moved = true;
        }
      }
      quiet = moved ? 0 : quiet + 1;
    }
  };
  await server.join(ROOM, "alice");
  let n = 0;
  const client = createSyncClient<State, Act>({
    roomId: ROOM,
    actor: "alice",
    app,
    rngFor: (seq) => rngForEntry(sha, ROOM, seq),
    newActionId: () => `a${++n}`,
    scheduler: { schedule: () => () => {} },
    createTransport: () => new ClientLink(fake, links),
  });
  client.start();
  await settle();
  return { server, client, settle };
}

describe("state at a sequence, served by the server", () => {
  for (const withSnapshots of [false, true]) {
    it(`answers a real client replay request ${withSnapshots ? "using snapshots" : "from the log"}`, async () => {
      const { server, client, settle } = await setup(withSnapshots);
      for (const by of [1, 2, 3, 4]) {
        const done = client.submit({ type: "add", payload: by });
        await settle();
        expect((await done).ok).toBe(true);
      }

      const at = async (seq: number) => {
        const reply = client.requestReplay<State>(seq);
        await settle();
        return reply;
      };
      expect(await at(0)).toEqual({ ok: true, seq: 0, state: { total: 0 } });
      expect(await at(2)).toEqual({ ok: true, seq: 2, state: { total: 3 } });
      expect(await at(4)).toEqual({ ok: true, seq: 4, state: { total: 10 } });
      expect(await at(4)).toMatchObject({ state: (await server.room(ROOM)).state });

      // A sequence beyond the head is a structured rejection, not a hang.
      expect(await at(9)).toMatchObject({ ok: false, rejection: { ok: false } });
      client.close();
      await server.close();
    });
  }
});
