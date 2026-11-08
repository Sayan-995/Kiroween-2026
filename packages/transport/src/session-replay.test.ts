import type { LogStore, StateAtPort } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { decodeMessage, encodeMessage } from "./codec.js";
import type { ProtocolMessage } from "./messages.js";
import { createSession } from "./session.js";
import type { MessageTransport } from "./typed-transport.js";

function setup(stateAt?: StateAtPort, hasRoom?: (room: string) => boolean) {
  const sent: ProtocolMessage[] = [];
  const transport: MessageTransport = {
    listen: () => undefined,
    send: (_c, m) => sent.push(m),
    close: () => undefined,
  };
  const store = {} as LogStore; // replay never touches the store directly
  const session = createSession({ store, transport, ...(stateAt ? { stateAt } : {}), ...(hasRoom ? { hasRoom } : {}) });
  return { session, sent };
}

const port: StateAtPort = {
  at: async (room, seq) => {
    if (seq > 5) throw new Error(`sequence ${seq} is beyond the log head 5`);
    return { seq, state: { room, total: seq * 2 } };
  },
};

describe("session replay", () => {
  it("answers with the state from the injected port", async () => {
    const t = setup(port);
    await t.session.replay("c", { type: "replay", roomId: "r", requestId: "q1", seq: 3 });
    expect(t.sent).toEqual([
      { type: "replay-result", roomId: "r", requestId: "q1", seq: 3, state: { room: "r", total: 6 } },
    ]);
  });

  it("rejects with the request id when the port fails, unknown room, or no port", async () => {
    const failing = setup(port);
    await failing.session.replay("c", { type: "replay", roomId: "r", requestId: "q2", seq: 9 });
    expect(failing.sent[0]).toMatchObject({ type: "reject", actionId: "q2", rejection: { ok: false } });

    const unknown = setup(port, () => false);
    await unknown.session.replay("c", { type: "replay", roomId: "x", requestId: "q3", seq: 1 });
    expect(unknown.sent[0]).toMatchObject({ type: "reject", actionId: "q3" });

    const none = setup();
    await none.session.replay("c", { type: "replay", roomId: "r", requestId: "q4", seq: 1 });
    expect(none.sent[0]).toMatchObject({ type: "reject", actionId: "q4" });
  });
});

describe("replay codec", () => {
  it("round-trips replay envelopes and rejects malformed ones", () => {
    const req: ProtocolMessage = { type: "replay", roomId: "r", requestId: "q", seq: 2 };
    expect(decodeMessage(encodeMessage(req))).toEqual({ ok: true, message: req });
    expect(decodeMessage('{"type":"replay","roomId":"r","requestId":"q","seq":-1}').ok).toBe(false);
    expect(decodeMessage('{"type":"replay-result","roomId":"r","requestId":"q","seq":1}').ok).toBe(false);
  });
});
