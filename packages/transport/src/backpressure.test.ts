import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { WebSocketServer } from "ws";
import type { BackpressureEvent, ClientSocket } from "./index.js";
import {
  SLOW_CONSUMER_CLOSE_CODE,
  SLOW_CONSUMER_CLOSE_REASON,
  createWsClientTransport,
  createWsServerTransport,
} from "./index.js";
import { messageSize, overflows } from "./backpressure.js";

class FakeServerSocket extends EventEmitter {
  readonly OPEN = 1;
  readyState = 1;
  bufferedAmount = 0;
  sent: unknown[] = [];
  closed: [number | undefined, string | undefined][] = [];
  send(data: unknown): void {
    this.sent.push(data);
  }
  close(code?: number, reason?: string): void {
    this.closed.push([code, reason]);
  }
  ping(): void {}
  terminate(): void {}
}

function fakeClientSocket(): ClientSocket & { readyState: number; sent: unknown[]; closed: [number | undefined, string | undefined][]; buffered: number } {
  const s = {
    readyState: 0,
    buffered: 0,
    get bufferedAmount() {
      return s.buffered;
    },
    binaryType: "",
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    sent: [] as unknown[],
    closed: [] as [number | undefined, string | undefined][],
    send(d: unknown) {
      s.sent.push(d);
    },
    close(code?: number, reason?: string) {
      s.closed.push([code, reason]);
    },
  };
  return s as never;
}

describe("backpressure helpers", () => {
  it("measures UTF-8 bytes and counts the outgoing message against the limit", () => {
    expect(messageSize("é✓")).toBe(5);
    expect(messageSize(new Uint8Array(7))).toBe(7);
    expect(overflows(90, 10, 100)).toBe(false);
    expect(overflows(90, 11, 100)).toBe(true);
  });
});

describe("server backpressure", () => {
  function setup(limit: number) {
    const server = new EventEmitter();
    const events: BackpressureEvent[] = [];
    const t = createWsServerTransport({
      server: server as unknown as WebSocketServer,
      heartbeatIntervalMs: 0,
      maxBufferedBytes: limit,
      onBackpressure: (e) => events.push(e),
    });
    let conn = "";
    t.listen({ onConnect: (c) => (conn = c), onMessage: () => {}, onClose: () => {} });
    const socket = new FakeServerSocket();
    server.emit("connection", socket);
    return { t, socket, events, conn };
  }

  it("sends when the message fits and closes with a signal when it would not", () => {
    const { t, socket, events, conn } = setup(100);
    socket.bufferedAmount = 90;
    t.send(conn, "0123456789");
    expect(socket.sent).toHaveLength(1);
    t.send(conn, "01234567890");
    expect(socket.sent).toHaveLength(1);
    expect(socket.closed).toEqual([[SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON]]);
    expect(events).toEqual([{ connection: conn, bufferedBytes: 90, messageBytes: 11, limit: 100 }]);
  });
});

describe("client backpressure", () => {
  function setup(limit: number) {
    const socket = fakeClientSocket();
    const events: BackpressureEvent[] = [];
    const t = createWsClientTransport({
      url: "ws://x",
      createSocket: () => socket,
      maxBufferedBytes: limit,
      onBackpressure: (e) => events.push(e),
    });
    t.listen({ onConnect: () => {}, onMessage: () => {}, onClose: () => {} });
    return { t, socket, events };
  }

  it("counts pending bytes as UTF-8 before the socket opens", () => {
    const { t, socket, events } = setup(10);
    t.send("client", "ééé"); // 6 bytes
    expect(socket.closed).toHaveLength(0);
    t.send("client", "ééé"); // 12 > 10
    expect(socket.closed).toEqual([[SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON]]);
    expect(events).toEqual([{ connection: "client", bufferedBytes: 6, messageBytes: 6, limit: 10 }]);
  });

  it("includes the outgoing message size once open", () => {
    const { t, socket, events } = setup(10);
    socket.readyState = 1;
    socket.buffered = 8;
    t.send("client", new Uint8Array(2));
    expect(socket.sent).toHaveLength(1);
    t.send("client", new Uint8Array(3));
    expect(socket.sent).toHaveLength(1);
    expect(events).toHaveLength(1);
  });
});
