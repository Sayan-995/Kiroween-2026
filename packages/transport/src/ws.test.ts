import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import type { TransportMessage } from "@syncengine/contracts";
import type { HeartbeatScheduler } from "./index.js";
import { createMessageTransport, createWsClientTransport, createWsServerTransport } from "./index.js";

const servers: WebSocketServer[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});

async function start(): Promise<{ server: WebSocketServer; url: string }> {
  const server = new WebSocketServer({ port: 0, host: "127.0.0.1" });
  servers.push(server);
  await new Promise<void>((resolve) => server.once("listening", () => resolve()));
  return { server, url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}` };
}

function waitFor(cond: () => boolean): Promise<void> {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const tick = (): void => {
      if (cond()) resolve();
      else if (Date.now() - started > 3000) reject(new Error("timeout"));
      else setTimeout(tick, 5);
    };
    tick();
  });
}

describe("WebSocket transport adapters", () => {
  it("round-trips text and binary frames between client and server", async () => {
    const { server, url } = await start();
    const serverGot: TransportMessage[] = [];
    const clientGot: TransportMessage[] = [];
    let serverConn = "";
    const serverT = createWsServerTransport({ server });
    serverT.listen({
      onConnect: (c) => (serverConn = c),
      onMessage: (c, m) => {
        serverGot.push(m);
        serverT.send(c, m);
      },
      onClose: () => {},
    });
    const client = createWsClientTransport({ url });
    let closed = false;
    client.listen({
      onConnect: () => {},
      onMessage: (_c, m) => clientGot.push(m),
      onClose: () => (closed = true),
    });
    client.send("client", "héllo ✓"); // queued until open
    await waitFor(() => clientGot.length === 1);
    client.send("client", new Uint8Array([1, 2, 3]));
    await waitFor(() => clientGot.length === 2);

    expect(serverGot[0]).toBe("héllo ✓");
    expect(Array.from(serverGot[1] as Uint8Array)).toEqual([1, 2, 3]);
    expect(clientGot[0]).toBe("héllo ✓");
    expect(Array.from(clientGot[1] as Uint8Array)).toEqual([1, 2, 3]);

    serverT.close(serverConn);
    await waitFor(() => closed);
  });

  it("reports server-side close when the client closes", async () => {
    const { server, url } = await start();
    const events: string[] = [];
    createWsServerTransport({ server }).listen({
      onConnect: () => events.push("connect"),
      onMessage: () => {},
      onClose: () => events.push("close"),
    });
    const client = createWsClientTransport({ url });
    client.listen({ onConnect: () => client.close("client"), onMessage: () => {}, onClose: () => {} });
    await waitFor(() => events.length === 2);
    expect(events).toEqual(["connect", "close"]);
  });

  it("carries protocol messages through the message transport", async () => {
    const { server, url } = await start();
    const received: unknown[] = [];
    createMessageTransport(createWsServerTransport({ server })).listen({
      onConnect: () => {},
      onMessage: (_c, m) => received.push(m),
      onInvalid: () => received.push("invalid"),
      onClose: () => {},
    });
    const client = createMessageTransport(createWsClientTransport({ url }));
    client.listen({ onConnect: () => {}, onMessage: () => {}, onInvalid: () => {}, onClose: () => {} });
    client.send("client", { type: "join", roomId: "r", lastSeq: 0 });
    await waitFor(() => received.length === 1);
    expect(received[0]).toEqual({ type: "join", roomId: "r", lastSeq: 0 });
  });
});

function manualScheduler(): { scheduler: HeartbeatScheduler; tick: () => void; active: () => number } {
  const ticks = new Set<() => void>();
  return {
    scheduler: {
      every(_ms, fn) {
        ticks.add(fn);
        return () => ticks.delete(fn);
      },
    },
    tick: () => [...ticks].forEach((fn) => fn()),
    active: () => ticks.size,
  };
}

describe("WebSocket heartbeat", () => {
  it("keeps a responsive peer, terminates a silent one, and clears its timer", async () => {
    const { server, url } = await start();
    const clock = manualScheduler();
    const closed: string[] = [];
    const connected: string[] = [];
    createWsServerTransport({ server, scheduler: clock.scheduler, heartbeatIntervalMs: 10 }).listen({
      onConnect: (c) => connected.push(c),
      onMessage: () => {},
      onClose: (c) => closed.push(c),
    });

    const good = new WebSocket(url); // answers pings automatically
    const silent = new WebSocket(url, { autoPong: false });
    silent.on("error", () => {});
    await waitFor(() => connected.length === 2);
    expect(clock.active()).toBe(1);

    clock.tick(); // both marked pending and pinged
    await new Promise((r) => setTimeout(r, 50)); // let the good peer pong
    clock.tick(); // silent peer missed its pong
    await waitFor(() => closed.length === 1);
    expect(good.readyState).toBe(WebSocket.OPEN);

    good.close();
    await waitFor(() => closed.length === 2);
    expect(clock.active()).toBe(0);
  });

  it("starts no timer when heartbeats are disabled", async () => {
    const { server, url } = await start();
    const clock = manualScheduler();
    const events: string[] = [];
    createWsServerTransport({ server, scheduler: clock.scheduler, heartbeatIntervalMs: 0 }).listen({
      onConnect: () => events.push("connect"),
      onMessage: () => {},
      onClose: () => {},
    });
    const ws = new WebSocket(url);
    await waitFor(() => events.length === 1);
    expect(clock.active()).toBe(0);
    // The server sees the connection before the client finishes its handshake; closing earlier errors.
    await waitFor(() => ws.readyState === WebSocket.OPEN);
    ws.close();
  });
  it("gives every accepted connection a distinct id", async () => {
    const { server, url } = await start();
    const ids: string[] = [];
    createWsServerTransport({ server, heartbeatIntervalMs: 0 }).listen({
      onConnect: (c) => ids.push(c),
      onMessage: () => {},
      onClose: () => {},
    });
    const sockets = [new WebSocket(url), new WebSocket(url), new WebSocket(url)];
    await waitFor(() => ids.length === 3);
    expect(new Set(ids).size).toBe(3);
    for (const ws of sockets) ws.close();
  });
});
