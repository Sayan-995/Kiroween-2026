import { describe, expect, it } from "vitest";
import type { ConnectionId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import { ErrorCodes } from "@syncengine/contracts";
import {
  PACKAGE_NAME,
  createMessageTransport,
  decodeMessage,
  encodeMessage,
  type ProtocolMessage,
} from "./index.js";

const entry = {
  seq: 1,
  signedAction: { action: { type: "inc", payload: {}, actionId: "a1", baseSeq: 0, actor: "u1" } },
  prevHash: "p",
  hash: "h",
  time: 0,
};

const samples: ProtocolMessage[] = [
  { type: "join", roomId: "r", lastSeq: 0 },
  { type: "action", roomId: "r", signedAction: entry.signedAction },
  { type: "entry", roomId: "r", entry },
  { type: "catch-up", roomId: "r", entries: [entry], done: true },
  { type: "ack", roomId: "r", actionId: "a1", seq: 1 },
  {
    type: "reject",
    roomId: "r",
    actionId: "a1",
    rejection: { ok: false, code: ErrorCodes.CONFLICT, message: "lost" },
  },
  { type: "ping", nonce: "n" },
  { type: "pong", nonce: "n" },
] as ProtocolMessage[];

describe("transport", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/transport");
  });

  it("round-trips every message type", () => {
    for (const m of samples) {
      expect(decodeMessage(encodeMessage(m))).toEqual({ ok: true, message: m });
    }
  });

  it("rejects malformed, unknown and badly shaped payloads", () => {
    const bad = [
      "not json",
      "[]",
      "{}",
      '{"type":"nope"}',
      '{"type":"join","roomId":"r","lastSeq":-1}',
      '{"type":"join","roomId":"r","lastSeq":1.5}',
      '{"type":"ack","roomId":"r","actionId":"a"}',
      new Uint8Array([0xff, 0xfe]),
    ];
    for (const raw of bad) expect(decodeMessage(raw).ok).toBe(false);
  });

  it("wraps a Transport port into typed messages", () => {
    let inner: TransportHandler | undefined;
    const sent: Array<[ConnectionId, TransportMessage]> = [];
    const closed: ConnectionId[] = [];
    const port: Transport = {
      listen: (h) => {
        inner = h;
      },
      send: (c, m) => sent.push([c, m]),
      close: (c) => closed.push(c),
    };
    const events: string[] = [];
    const mt = createMessageTransport(port);
    mt.listen({
      onConnect: (c) => events.push(`connect:${c}`),
      onMessage: (c, m) => events.push(`msg:${c}:${m.type}`),
      onInvalid: (c, r) => events.push(`invalid:${c}:${r}`),
      onClose: (c) => events.push(`close:${c}`),
    });
    inner!.onConnect("c1");
    inner!.onMessage("c1", encodeMessage(samples[0]!));
    inner!.onMessage("c1", "garbage");
    inner!.onClose("c1");
    mt.send("c1", samples[6]!);
    mt.close("c1");

    expect(events).toEqual([
      "connect:c1",
      "msg:c1:join",
      "invalid:c1:malformed payload",
      "close:c1",
    ]);
    expect(sent).toEqual([["c1", encodeMessage(samples[6]!)]]);
    expect(closed).toEqual(["c1"]);
  });
});
