import type { ActorId, RoomId } from "./ids.js";
import type { TransportMessage } from "./runtime.js";

/** Receives an ephemeral payload relayed from `from`. */
export type EphemeralListener = (from: ActorId, message: TransportMessage) => void;

/** Outcome of relaying one ephemeral message. */
export type EphemeralSendResult =
  | { readonly ok: true; readonly delivered: number }
  | { readonly ok: false; readonly reason: "rate-limited" };

/**
 * Room-scoped, in-memory relay for presence-style messages (R13). Messages never enter
 * the log and never reach rules. Senders are rate limited; a disconnect drops all
 * state held for the actor.
 */
export interface EphemeralChannelPort {
  /** Registers a listener for `actor`. Returns a function that removes it. */
  subscribe(actor: ActorId, listener: EphemeralListener): () => void;
  /** Relays `message` from `sender` to every other subscriber. */
  send(sender: ActorId, message: TransportMessage): EphemeralSendResult;
  /** Drops the actor's listeners and rate-limit state. */
  disconnect(actor: ActorId): void;
}

/** Hands out the channel for a room. Each room gets its own isolated channel. */
export interface EphemeralHub {
  channel(room: RoomId): EphemeralChannelPort;
}
