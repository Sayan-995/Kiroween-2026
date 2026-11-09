import type { ConnectionId, TransportMessage } from "@syncengine/contracts";

/** WebSocket close code (Try Again Later) used when a slow consumer is dropped. */
export const SLOW_CONSUMER_CLOSE_CODE = 1013;
/** Close reason sent with `SLOW_CONSUMER_CLOSE_CODE`. */
export const SLOW_CONSUMER_CLOSE_REASON = "slow consumer";

/** Emitted when a send would overflow a connection's queue; the socket is then closed. */
export interface BackpressureEvent {
  readonly connection: ConnectionId;
  /** Bytes already queued on the socket (or held pending) before this message. */
  readonly bufferedBytes: number;
  /** Size of the message that did not fit. */
  readonly messageBytes: number;
  readonly limit: number;
}

/** Observer for dropped slow consumers; the session layer puts the client into catch-up mode. */
export type BackpressureListener = (event: BackpressureEvent) => void;

const encoder = new TextEncoder();

/** Wire size of a message in bytes (UTF-8 for text frames). */
export function messageSize(msg: TransportMessage): number {
  return typeof msg === "string" ? encoder.encode(msg).byteLength : msg.byteLength;
}

/** True when queueing `size` more bytes on top of `buffered` would exceed `limit`. */
export function overflows(buffered: number, size: number, limit: number): boolean {
  return buffered + size > limit;
}
