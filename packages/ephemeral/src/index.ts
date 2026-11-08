import type { ActorId, Clock, LogicalTime, RoomId, TransportMessage } from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/ephemeral";

/** Token-bucket settings. All values are positive safe integers (no floats). */
export interface RateLimit {
  /** Maximum burst: tokens a sender holds when idle. */
  readonly capacity: number;
  /** Clock units needed to earn back one token. */
  readonly refillEvery: LogicalTime;
}

export interface EphemeralChannelOptions {
  readonly room: RoomId;
  readonly clock: Clock;
  readonly rateLimit: RateLimit;
}

/** Receives ephemeral messages for one subscriber. */
export type EphemeralListener = (from: ActorId, message: TransportMessage) => void;

export type SendResult = { readonly ok: true; readonly delivered: number } | { readonly ok: false; readonly reason: "rate-limited" };

export interface EphemeralChannel {
  readonly room: RoomId;
  /** Registers a listener for `actor`. Returns a function that removes it. */
  subscribe(actor: ActorId, listener: EphemeralListener): () => void;
  /**
   * Relays `message` from `sender` to every other subscriber of this room.
   * The message is never appended to the log and never reaches rules; it exists
   * only in memory for the duration of the call.
   */
  send(sender: ActorId, message: TransportMessage): SendResult;
  /**
   * Drops everything held for `actor`: all its listeners and its rate-limit bucket.
   * Afterwards no state remains for the actor; a reconnect starts with a fresh bucket.
   */
  disconnect(actor: ActorId): void;
}

interface Bucket {
  tokens: number;
  refilledAt: LogicalTime;
}

function assertPositiveInt(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
}

/**
 * Creates the channel for one room. State (subscribers, buckets) lives inside the
 * returned instance, so rooms never share it. It has no dependency on the engine
 * or log, which keeps this message path separate from action append.
 */
export function createEphemeralChannel(options: EphemeralChannelOptions): EphemeralChannel {
  const { room, clock, rateLimit } = options;
  assertPositiveInt("capacity", rateLimit.capacity);
  assertPositiveInt("refillEvery", rateLimit.refillEvery);

  const subscribers = new Map<ActorId, Set<EphemeralListener>>();
  const buckets = new Map<ActorId, Bucket>();

  function take(sender: ActorId): boolean {
    const now = clock.now();
    let bucket = buckets.get(sender);
    if (bucket === undefined) {
      bucket = { tokens: rateLimit.capacity, refilledAt: now };
      buckets.set(sender, bucket);
    } else if (now > bucket.refilledAt) {
      const earned = Math.floor((now - bucket.refilledAt) / rateLimit.refillEvery);
      if (earned > 0) {
        bucket.tokens = Math.min(rateLimit.capacity, bucket.tokens + earned);
        bucket.refilledAt += earned * rateLimit.refillEvery;
      }
      if (bucket.tokens === rateLimit.capacity) bucket.refilledAt = now;
    }
    if (bucket.tokens === 0) return false;
    bucket.tokens -= 1;
    return true;
  }

  return {
    room,
    subscribe(actor, listener) {
      let set = subscribers.get(actor);
      if (set === undefined) {
        set = new Set();
        subscribers.set(actor, set);
      }
      set.add(listener);
      return () => {
        const current = subscribers.get(actor);
        if (current === undefined) return;
        current.delete(listener);
        if (current.size === 0) subscribers.delete(actor);
      };
    },
    disconnect(actor) {
      subscribers.delete(actor);
      buckets.delete(actor);
    },
    send(sender, message) {
      if (!take(sender)) return { ok: false, reason: "rate-limited" };
      let delivered = 0;
      for (const [actor, set] of [...subscribers]) {
        if (actor === sender) continue;
        for (const listener of [...set]) {
          listener(sender, message);
          delivered += 1;
        }
      }
      return { ok: true, delivered };
    },
  };
}
