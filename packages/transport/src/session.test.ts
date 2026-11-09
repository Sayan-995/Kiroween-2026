import { describe, expect, it } from "vitest";
import type { LogEntry, LogStore, Seq } from "@syncengine/contracts";
import { createSession } from "./session.js";
import type { ProtocolMessage } from "./messages.js";
import type { MessageTransport } from "./typed-transport.js";

const mk = (seq: number): LogEntry =>
  ({
    seq,
    signedAction: { action: { type: "inc", payload: {}, actionId: `a${seq}`, baseSeq: seq - 1, actor: "u" } },
    prevHash: `p${seq}`,
    hash: `h${seq}`,
    time: 0,
  }) as LogEntry;

function setup(initial: number, opts: { pageSize?: number; onRead?: () => void } = {}) {
  const log: LogEntry[] = Array.from({ length: initial }, (_, i) => mk(i + 1));
  const store: LogStore = {
    append: async (_r, e) => {
      log.push(e);
    },
    head: async () => ({ seq: log.length }),
    read: (_r, from: Seq, to: Seq) =>
      (async function* () {
        for (const e of log.filter((x) => x.seq >= from && x.seq <= to)) {
          opts.onRead?.();
          await Promise.resolve();
          yield e;
        }
      })(),
  };
  const sent: Array<[string, ProtocolMessage]> = [];
  const transport: MessageTransport = {
    listen: () => undefined,
    send: (c, m) => sent.push([c, m]),
    close: () => undefined,
  };
  const session = createSession({ store, transport, pageSize: opts.pageSize ?? 2 });
  const delivered = (conn: string): number[] =>
    sent
      .filter(([c]) => c === conn)
      .flatMap(([, m]) =>
        m.type === "catch-up" ? m.entries.map((e) => e.seq) : m.type === "entry" ? [m.entry.seq] : [],
      );
  return { log, session, sent, delivered };
}

describe("session catch-up", () => {
  it("streams exactly the entries after lastSeq in pages, ending with done", async () => {
    const t = setup(5);
    await t.session.join("c", { type: "join", roomId: "r", lastSeq: 1 });
    expect(t.delivered("c")).toEqual([2, 3, 4, 5]);
    const flags = t.sent.map(([, m]) => (m.type === "catch-up" ? m.done : null));
    expect(flags).toEqual([false, false, true]);
  });

  it("sends an empty done batch when already caught up, then goes live", async () => {
    const t = setup(2);
    await t.session.join("c", { type: "join", roomId: "r", lastSeq: 2 });
    expect(t.sent).toHaveLength(1);
    t.session.publish("r", mk(3));
    await Promise.resolve();
    expect(t.delivered("c")).toEqual([3]);
  });

  it("buffers live entries during catch-up without gaps or duplicates", async () => {
    const t = setup(4);
    const joining = t.session.join("c", { type: "join", roomId: "r", lastSeq: 0 });
    await Promise.resolve();
    for (const n of [5, 6]) {
      t.log.push(mk(n));
      t.session.publish("r", mk(n));
    }
    t.session.publish("r", mk(4)); // duplicate of a catch-up entry
    await joining;
    t.session.publish("r", mk(6)); // duplicate of a live entry
    t.session.publish("r", mk(7));
    await new Promise((r) => setTimeout(r, 5));
    expect(t.delivered("c")).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("fills a gap in live entries from the store", async () => {
    const t = setup(1);
    await t.session.join("c", { type: "join", roomId: "r", lastSeq: 1 });
    t.log.push(mk(2), mk(3));
    t.session.publish("r", mk(3));
    await new Promise((r) => setTimeout(r, 5));
    expect(t.delivered("c")).toEqual([2, 3]);
  });

  it("rejects lastSeq beyond head and does not go live", async () => {
    const t = setup(2);
    await t.session.join("c", { type: "join", roomId: "r", lastSeq: 9 });
    expect(t.sent[0]![1].type).toBe("reject");
    t.session.publish("r", mk(3));
    expect(t.sent).toHaveLength(1);
  });

  it("rejects unknown rooms", async () => {
    const t = setup(0);
    const s = createSession({
      store: { append: async () => undefined, head: async () => ({ seq: 0 }), read: () => (async function* () {})() },
      transport: { listen: () => undefined, send: (c, m) => t.sent.push([c, m]), close: () => undefined },
      hasRoom: () => false,
    });
    await s.join("c", { type: "join", roomId: "nope", lastSeq: 0 });
    expect(t.sent[0]![1].type).toBe("reject");
  });

  it("isolates connections and stops after close", async () => {
    const t = setup(1);
    await t.session.join("a", { type: "join", roomId: "r", lastSeq: 1 });
    await t.session.join("b", { type: "join", roomId: "other", lastSeq: 0 });
    t.session.close("a");
    t.session.publish("r", mk(2));
    await Promise.resolve();
    expect(t.delivered("a")).toEqual([]);
    expect(t.delivered("b")).toEqual([1]);
  });
});
