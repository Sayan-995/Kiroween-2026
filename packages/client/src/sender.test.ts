import type { Seq } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import { describe, expect, it } from "vitest";
import type { ConnectionState, StateListener } from "./connection.js";
import { createActionSender } from "./sender.js";

function setup() {
  let seq: Seq = 3;
  let n = 0;
  let joined = false;
  const sent: ProtocolMessage[] = [];
  const listeners: StateListener[] = [];
  const change = (s: ConnectionState): void => {
    joined = s === "joined";
    for (const l of listeners) l(s, "idle");
  };
  const sender = createActionSender({
    roomId: "r1",
    actor: "alice",
    lastSeq: () => seq,
    newActionId: () => `a${++n}`,
    connection: {
      send(msg) {
        if (!joined) return false;
        sent.push(msg);
        return true;
      },
      onStateChange(l) {
        listeners.push(l);
        return () => {};
      },
    },
  });
  const catchUp = (): boolean => sender.handleMessage({ type: "catch-up", roomId: "r1", entries: [], done: true });
  return { sender, sent, change, catchUp, setSeq: (s: Seq) => (seq = s) };
}

const baseOf = (m: ProtocolMessage | undefined): unknown =>
  m?.type === "action" ? m.signedAction.action.baseSeq : undefined;

describe("ActionSender", () => {
  it("sends with the current base seq and resolves on ack", async () => {
    const t = setup();
    t.change("joined");
    t.catchUp();
    const p = t.sender.submit({ type: "inc", payload: { by: 1 } });
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0]).toMatchObject({
      type: "action",
      roomId: "r1",
      signedAction: { action: { type: "inc", actionId: "a1", baseSeq: 3, actor: "alice" } },
    });
    expect(t.sender.pendingCount).toBe(1);
    t.sender.handleMessage({ type: "ack", roomId: "r1", actionId: "a1", seq: 4 });
    await expect(p).resolves.toEqual({ ok: true, actionId: "a1", seq: 4 });
    expect(t.sender.pendingCount).toBe(0);
  });

  it("resolves with the structured conflict rejection", async () => {
    const t = setup();
    t.change("joined");
    t.catchUp();
    const p = t.sender.submit({ type: "inc", payload: null });
    const rejection = { ok: false, code: "CONFLICT", message: "lost", winningSeq: 4 } as const;
    t.sender.handleMessage({ type: "reject", roomId: "r1", actionId: "a1", rejection });
    await expect(p).resolves.toEqual({ ok: false, actionId: "a1", rejection });
  });

  it("buffers while disconnected and flushes after catch-up with the original base seq", () => {
    const t = setup();
    void t.sender.submit({ type: "inc", payload: 1 });
    t.setSeq(9);
    void t.sender.submit({ type: "inc", payload: 2 });
    expect(t.sent).toHaveLength(0);
    t.change("joined");
    expect(t.sent).toHaveLength(0);
    t.catchUp();
    expect(t.sent.map(baseOf)).toEqual([3, 9]);
  });

  it("resends unacked actions after a drop, keeping base seq", () => {
    const t = setup();
    t.change("joined");
    t.catchUp();
    void t.sender.submit({ type: "inc", payload: 1 });
    t.setSeq(8);
    t.change("reconnecting");
    t.change("joined");
    t.catchUp();
    expect(t.sent.map(baseOf)).toEqual([3, 3]);
    expect(t.sent[1]).toEqual(t.sent[0]);
  });

  it("ignores unknown acks", () => {
    const t = setup();
    expect(t.sender.handleMessage({ type: "ack", roomId: "r1", actionId: "x", seq: 1 })).toBe(false);
  });
});
