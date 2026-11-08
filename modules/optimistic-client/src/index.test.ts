import { createSha256, rngForEntry } from "@syncengine/canonical";
import { createSyncClient } from "@syncengine/client";
import type {
  AppDefinition,
  Authenticator,
  ConnectionId,
  Transport,
  TransportHandler,
  TransportMessage,
} from "@syncengine/contracts";
import { ErrorCodes } from "@syncengine/contracts";
import { createGateway } from "@syncengine/gateway";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createOptimisticView, type OptimisticClientPort, type SubmitResult } from "./index.js";

interface S {
  readonly value: number;
}
interface A {
  readonly type: "add";
  readonly payload: { readonly by: number };
}

const app: AppDefinition<S, A> = {
  id: "opt-test",
  version: 1,
  actions: {
    add: {
      policy: "rebase",
      schema: {
        safeParse: (v: unknown) =>
          typeof (v as { by?: unknown })?.by === "number" && Number.isInteger((v as { by: number }).by)
            ? { success: true }
            : { success: false, message: "by must be an integer" },
      },
    },
  },
  initialState: () => ({ value: 0 }),
  validate: (s, a) =>
    !Number.isInteger(a.payload.by) || s.value + a.payload.by < 0 ? { ok: false, message: "invalid" } : { ok: true },
  apply: (s, a) => ({ value: s.value + a.payload.by }),
};

const sha = createSha256();
const rngFor = (seq: number) => rngForEntry(sha, "room", seq);

/** Hand-driven client: the test decides when entries and acks arrive. */
function manualClient() {
  let state: S = { value: 0 };
  let seq = 0;
  const listeners = new Set<(s: S, q: number) => void>();
  const waiting: ((r: SubmitResult) => void)[] = [];
  const port: OptimisticClientPort<S> = {
    getState: () => state,
    onChange: (l) => (listeners.add(l), () => listeners.delete(l)),
    submit: () => new Promise((resolve) => waiting.push(resolve)),
  };
  return {
    port,
    confirm(by: number) {
      state = { value: state.value + by };
      seq += 1;
      for (const l of listeners) l(state, seq);
      return seq;
    },
    ack: (n: number, s: number) => waiting[n]?.({ ok: true, actionId: `a${n}`, seq: s }),
    reject: (n: number) =>
      waiting[n]?.({ ok: false, actionId: `a${n}`, rejection: { ok: false, code: ErrorCodes.INVALID, message: "no" } }),
  };
}

const flush = () => new Promise<void>((r) => setImmediate(r));
const add = (by: number) => ({ type: "add", payload: { by } });

describe("optimistic view", () => {
  it("shows pending actions on top of confirmed state and drops them on ack", async () => {
    const c = manualClient();
    const view = createOptimisticView({ app, client: c.port, actor: "alice", rngFor });
    const p = view.submit(add(5));
    expect(view.getState()).toEqual({ value: 5 });
    expect(view.pendingCount).toBe(1);

    c.ack(0, 1); // ack arrives before the entry: still shown once
    await p;
    expect(view.pendingCount).toBe(1);
    expect(view.getState()).toEqual({ value: 5 });

    c.confirm(5);
    expect(view.pendingCount).toBe(0);
    expect(view.getState()).toEqual({ value: 5 });
  });

  it("drops a rejected action and returns the structured error", async () => {
    const c = manualClient();
    const view = createOptimisticView({ app, client: c.port, actor: "alice", rngFor });
    const seen: number[] = [];
    view.onChange((s) => seen.push(s.value));
    const p = view.submit(add(3));
    c.reject(0);
    expect(await p).toMatchObject({ ok: false, rejection: { code: ErrorCodes.INVALID } });
    expect(view.pendingCount).toBe(0);
    expect(view.getState()).toEqual({ value: 0 });
    expect(seen).toEqual([3, 0]);
  });

  it("rebases remaining pending actions over new confirmed state", async () => {
    const c = manualClient();
    const view = createOptimisticView({ app, client: c.port, actor: "alice", rngFor });
    void view.submit(add(-4)); // valid only while confirmed + earlier pending >= 4
    c.confirm(10); // someone else's entry arrives
    expect(view.getState()).toEqual({ value: 6 });
    c.confirm(-8); // concurrent change makes the pending action invalid for display
    expect(view.getState()).toEqual({ value: 2 });
    await flush();
  });

  it("converges to confirmed state once all pending are acked", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(fc.integer({ min: 0, max: 20 }), { maxLength: 12 }), async (steps) => {
        const c = manualClient();
        const view = createOptimisticView({ app, client: c.port, actor: "alice", rngFor });
        const results = steps.map((by) => view.submit(add(by)));
        expect(view.pendingCount).toBe(steps.length);
        steps.forEach((_by, i) => c.ack(i, i + 1));
        await Promise.all(results);
        steps.forEach((by) => c.confirm(by));
        expect(view.pendingCount).toBe(0);
        expect(view.getState()).toEqual(c.port.getState());
      }),
    );
  });
});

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

describe("optimistic view with SyncClient and gateway", () => {
  it("shows actions at once and converges with the confirmed mirror", async () => {
    const store = createMemoryLogStore();
    const fake = new FakeTransport();
    const server = createServer(app).clock(new FakeClock(1_000)).store(store).hashAlgorithm(sha).build();
    const authenticator: Authenticator = {
      authenticate: async (_c, r) => (r.credentials === "alice" ? { actor: "alice", role: "member" } : undefined),
    };
    createGateway({ transport: fake, server, store, authenticator }).start();
    const links = new Map<ConnectionId, ClientLink>();
    const settle = async (): Promise<void> => {
      for (let quiet = 0; quiet < 3; ) {
        await flush();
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
    let n = 0;
    const client = createSyncClient<S, A>({
      roomId: "room",
      actor: "alice",
      credentials: "alice",
      app,
      rngFor,
      newActionId: () => `alice-${++n}`,
      scheduler: { schedule: () => () => {} },
      createTransport: () => new ClientLink(fake, links),
    });
    client.start();
    await settle();

    const view = createOptimisticView({ app, client, actor: "alice", rngFor });
    const ok1 = view.submit(add(4));
    const ok2 = view.submit(add(6));
    const bad = view.submit({ type: "add", payload: { by: "x" } });
    expect(view.getState()).toEqual({ value: 10 });
    await settle();
    expect((await ok1).ok && (await ok2).ok).toBe(true);
    expect(await bad).toMatchObject({ ok: false, rejection: { code: ErrorCodes.INVALID_SHAPE } });
    expect(view.pendingCount).toBe(0);
    expect(client.getState()).toEqual({ value: 10 });
    expect(view.getState()).toEqual(client.getState());
  });
});
