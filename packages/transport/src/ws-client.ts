import type { ConnectionId, Transport, TransportHandler, TransportMessage } from "@syncengine/contracts";
import type { BackpressureListener } from "./backpressure.js";
import { SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON, messageSize, overflows } from "./backpressure.js";

/** The subset of the platform `WebSocket` the adapter uses (no DOM lib required). */
export interface ClientSocket {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: string;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string | Uint8Array): void;
  close(code?: number, reason?: string): void;
}

export interface WsClientOptions {
  readonly url: string;
  /** Socket factory; defaults to the platform `WebSocket`. Inject for tests or polyfills. */
  readonly createSocket?: (url: string) => ClientSocket;
  /** Per-connection send queue limit; exceeding it closes the socket. */
  readonly maxBufferedBytes?: number;
  /** Called after the socket is closed for exceeding the send queue limit. */
  readonly onBackpressure?: BackpressureListener;
}

const OPEN = 1;
const DEFAULT_MAX_BUFFERED_BYTES = 1_048_576;

/** Fixed id of the single connection a client holds. */
export const CLIENT_CONNECTION: ConnectionId = "client";

function platformSocket(url: string): ClientSocket {
  const Ctor = (globalThis as { WebSocket?: new (url: string) => ClientSocket }).WebSocket;
  if (Ctor === undefined) throw new Error("No platform WebSocket available; pass createSocket");
  return new Ctor(url);
}

/**
 * Client Transport over the platform `WebSocket`. `listen` opens the connection;
 * messages sent before it opens are held (up to the queue limit) and flushed on open.
 */
export function createWsClientTransport(options: WsClientOptions): Transport {
  const create = options.createSocket ?? platformSocket;
  const limit = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  let socket: ClientSocket | undefined;
  let pending: TransportMessage[] = [];
  let pendingBytes = 0;

  return {
    listen(handler: TransportHandler) {
      const ws = create(options.url);
      socket = ws;
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        handler.onConnect(CLIENT_CONNECTION);
        const queued = pending;
        pending = [];
        pendingBytes = 0;
        for (const msg of queued) ws.send(msg);
      };
      ws.onmessage = ({ data }) => {
        if (typeof data === "string") handler.onMessage(CLIENT_CONNECTION, data);
        else if (data instanceof ArrayBuffer) handler.onMessage(CLIENT_CONNECTION, new Uint8Array(data));
      };
      ws.onerror = () => {};
      ws.onclose = () => {
        if (socket === ws) socket = undefined;
        handler.onClose(CLIENT_CONNECTION);
      };
    },
    send(conn: ConnectionId, msg: TransportMessage) {
      if (conn !== CLIENT_CONNECTION || socket === undefined) return;
      const size = messageSize(msg);
      const open = socket.readyState === OPEN;
      const buffered = open ? socket.bufferedAmount : pendingBytes;
      if (overflows(buffered, size, limit)) {
        socket.close(SLOW_CONSUMER_CLOSE_CODE, SLOW_CONSUMER_CLOSE_REASON);
        options.onBackpressure?.({ connection: conn, bufferedBytes: buffered, messageBytes: size, limit });
      } else if (open) {
        socket.send(msg);
      } else {
        pendingBytes += size;
        pending.push(msg);
      }
    },
    close(conn: ConnectionId) {
      if (conn === CLIENT_CONNECTION) socket?.close();
    },
  };
}
