import type { ConnectionId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import type { RawData, WebSocket, WebSocketServer } from "ws";
import type { BackpressureListener } from "./backpressure.js";
import { SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON, messageSize, overflows } from "./backpressure.js";

/** Default cap on bytes queued in one socket's send buffer before it is closed. */
export const DEFAULT_MAX_BUFFERED_BYTES = 1_048_576;

/** Repeating-timer port so heartbeats can be driven deterministically; returns a cancel function. */
export interface HeartbeatScheduler {
  every(ms: number, tick: () => void): () => void;
}

/** Default heartbeat cadence: ping every 30 s; a peer that misses one full interval is dead. */
export const DEFAULT_HEARTBEAT_INTERVAL_MS = 30_000;

const timerScheduler: HeartbeatScheduler = {
  every(ms, tick) {
    const handle = setInterval(tick, ms);
    handle.unref();
    return () => clearInterval(handle);
  },
};

export interface WsServerOptions {
  /** Interval between native ping frames; 0 disables heartbeats. */
  readonly heartbeatIntervalMs?: number;
  /** Timer source for heartbeats; defaults to `setInterval`. */
  readonly scheduler?: HeartbeatScheduler;
  /** A `ws` server owned by the host; the adapter never creates or closes it. */
  readonly server: WebSocketServer;
  /** Per-connection send queue limit; a slower consumer is disconnected. */
  readonly maxBufferedBytes?: number;
  /** Called after a slow consumer is closed, so its session can fall back to catch-up. */
  readonly onBackpressure?: BackpressureListener;
}

function toBytes(data: RawData): Uint8Array {
  if (Array.isArray(data)) return Buffer.concat(data);
  return data instanceof ArrayBuffer ? new Uint8Array(data) : data;
}

/** Transport adapter over a `ws` server. Connection state is held per instance. */
export function createWsServerTransport(options: WsServerOptions): Transport {
  const limit = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  const sockets = new Map<ConnectionId, WebSocket>();
  const interval = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS;
  const scheduler = options.scheduler ?? timerScheduler;
  const alive = new WeakSet<WebSocket>();
  let cancel: (() => void) | undefined;

  // Runs only while connections exist, so an idle transport holds no timer.
  function beat(): void {
    for (const socket of sockets.values()) {
      if (!alive.has(socket)) {
        socket.terminate();
        continue;
      }
      alive.delete(socket);
      socket.ping();
    }
  }
  function startBeating(): void {
    if (interval > 0 && cancel === undefined) cancel = scheduler.every(interval, beat);
  }
  function stopBeating(): void {
    cancel?.();
    cancel = undefined;
  }

  return {
    listen(handler: TransportHandler) {
      options.server.on("connection", (socket) => {
        // Web Crypto global (Node >= 19, browsers) keeps this module safe to bundle for the browser.
        const conn: ConnectionId = globalThis.crypto.randomUUID();
        sockets.set(conn, socket);
        alive.add(socket);
        socket.on("pong", () => alive.add(socket));
        startBeating();
        socket.on("message", (data, isBinary) => {
          alive.add(socket);
          handler.onMessage(conn, isBinary ? toBytes(data) : Buffer.from(toBytes(data)).toString("utf8"));
        });
        // `error` is always followed by `close`; swallow it so it cannot crash the host.
        socket.on("error", () => {});
        socket.on("close", () => {
          if (sockets.delete(conn)) handler.onClose(conn);
          if (sockets.size === 0) stopBeating();
        });
        handler.onConnect(conn);
      });
    },
    send(conn: ConnectionId, msg: TransportMessage) {
      const socket = sockets.get(conn);
      if (socket === undefined || socket.readyState !== socket.OPEN) return;
      const size = messageSize(msg);
      if (overflows(socket.bufferedAmount, size, limit)) {
        socket.close(SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON);
        options.onBackpressure?.({ connection: conn, bufferedBytes: socket.bufferedAmount, messageBytes: size, limit });
        return;
      }
      socket.send(msg);
    },
    close(conn: ConnectionId) {
      sockets.get(conn)?.close();
    },
  };
}
