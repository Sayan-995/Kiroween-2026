import type { Rejection } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import type { SyncConnection } from "./connection.js";

/** Reserved `actionId` the server uses on a `reject` for an ephemeral message. */
export const EPHEMERAL_ACTION_ID = "ephemeral";

/** A transient payload from another member; `from` is the sender's connection id. */
export interface EphemeralEvent {
  readonly from: string;
  readonly payload: unknown;
}

export interface EphemeralChannelOptions {
  readonly roomId: string;
  readonly connection: Pick<SyncConnection, "send">;
}

export interface EphemeralChannel {
  /** Sends a transient payload to the other members. False when not joined (nothing is queued). */
  send(payload: unknown): boolean;
  /** Observes payloads from other members; returns an unsubscribe function. */
  onMessage(listener: (event: EphemeralEvent) => void): () => void;
  /** Observes server refusals of ephemeral sends (for example rate limiting). */
  onError(listener: (rejection: Rejection) => void): () => void;
  /** Feeds a server message; returns true when it belonged to the ephemeral channel. */
  handleMessage(msg: ProtocolMessage): boolean;
}

/** Fire-and-forget side channel. It holds listeners only: no state, no buffering, no retries. */
export function createEphemeralChannel(options: EphemeralChannelOptions): EphemeralChannel {
  const messageListeners = new Set<(event: EphemeralEvent) => void>();
  const errorListeners = new Set<(rejection: Rejection) => void>();
  const subscribe = <T>(set: Set<T>, listener: T): (() => void) => {
    set.add(listener);
    return () => void set.delete(listener);
  };

  return {
    send: (payload) => options.connection.send({ type: "ephemeral-send", roomId: options.roomId, payload }),
    onMessage: (listener) => subscribe(messageListeners, listener),
    onError: (listener) => subscribe(errorListeners, listener),
    handleMessage(msg) {
      if (msg.type === "ephemeral" && msg.roomId === options.roomId) {
        for (const listener of [...messageListeners]) listener({ from: msg.from, payload: msg.payload });
        return true;
      }
      if (msg.type === "reject" && msg.roomId === options.roomId && msg.actionId === EPHEMERAL_ACTION_ID) {
        for (const listener of [...errorListeners]) listener(msg.rejection);
        return true;
      }
      return false;
    },
  };
}
