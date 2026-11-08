import type { Transport, TransportHandler } from "@syncengine/contracts";
import { ErrorCodes } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import { createSyncClient } from "./sync-client.js";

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
  const client = createSyncClient<number, never>({
    roomId: "r1",
    actor: "bob",
    app: {
      id: "n",
      version: 1,
      actions: {},
      initialState: () => 0,
      validate: () => ({ ok: true }),
      apply: (s) => s,
    },
    rngFor: () => ({ nextInt: () => 0 }),
    newActionId: () => "x",
    scheduler: { schedule: () => () => {} },
    createTransport: () => {
      const t = new FakeTransport();
      transports.push(t);
      return t;
    },
  });
  return { client, transports };
}

describe("SyncClient replay request", () => {
  it("sends a replay envelope and resolves with the server state", async () => {
    const { client, transports } = setup();
    client.start();
    transports[0]!.handler!.onConnect("c");
    const result = client.requestReplay<{ total: number }>(4);
    expect(transports[0]!.sent[1]).toEqual({ type: "replay", roomId: "r1", requestId: "replay:1", seq: 4 });
    transports[0]!.deliver({ type: "replay-result", roomId: "r1", requestId: "replay:1", seq: 4, state: { total: 9 } });
    expect(await result).toEqual({ ok: true, seq: 4, state: { total: 9 } });
  });

  it("correlates concurrent requests by id, in any reply order", async () => {
    const { client, transports } = setup();
    client.start();
    transports[0]!.handler!.onConnect("c");
    const a = client.requestReplay(1);
    const b = client.requestReplay(2);
    transports[0]!.deliver({ type: "replay-result", roomId: "r1", requestId: "replay:2", seq: 2, state: "two" });
    transports[0]!.deliver({ type: "replay-result", roomId: "r1", requestId: "replay:1", seq: 1, state: "one" });
    expect(await a).toMatchObject({ ok: true, state: "one" });
    expect(await b).toMatchObject({ ok: true, state: "two" });
  });

  it("surfaces a server rejection as a structured result", async () => {
    const { client, transports } = setup();
    client.start();
    transports[0]!.handler!.onConnect("c");
    const result = client.requestReplay(99);
    const rejection = { ok: false as const, code: ErrorCodes.INVALID, message: "beyond head" };
    transports[0]!.deliver({ type: "reject", roomId: "r1", actionId: "replay:1", rejection });
    expect(await result).toEqual({ ok: false, rejection });
  });

  it("fails fast when not joined and releases waiters on disconnect", async () => {
    const { client, transports } = setup();
    expect(await client.requestReplay(1)).toMatchObject({ ok: false });
    client.start();
    transports[0]!.handler!.onConnect("c");
    const waiting = client.requestReplay(1);
    transports[0]!.handler!.onClose("c");
    expect(await waiting).toMatchObject({ ok: false, rejection: { message: expect.stringContaining("lost") } });
  });
});
