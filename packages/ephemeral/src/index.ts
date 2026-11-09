import type {
  ActorId,
  Clock,
  EphemeralChannelPort,
  EphemeralHub,
  EphemeralListener as ListenerPort,
  EphemeralSendResult,
  LogicalTime,
  RoomId,
} from "@syncengine/contracts";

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
  /** Called when the last subscriber leaves, so the owner can release the channel. */
  readonly onEmpty?: () => void;
}

/** Receives ephemeral messages for one subscriber. */
export type EphemeralListener = ListenerPort;

export type SendResult = EphemeralSendResult;

/**
 * Room-scoped relay. `send` relays to every other subscriber and never touches the log
 * or rules. `disconnect` drops all listeners and the rate-limit bucket of an actor, so
 * a reconnect starts with a fresh bucket.
 */
export interface EphemeralChannel extends EphemeralChannelPort {
  readonly room: RoomId;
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
  const { room, clock, rateLimit, onEmpty } = options;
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
        if (subscribers.size === 0) onEmpty?.();
      };
    },
    disconnect(actor) {
      const had = subscribers.delete(actor);
      buckets.delete(actor);
      if (had && subscribers.size === 0) onEmpty?.();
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

export interface EphemeralHubOptions {
  readonly clock: Clock;
  readonly rateLimit: RateLimit;
}

/**
 * Creates one isolated channel per room on demand and releases it when its last
 * subscriber leaves. The channel map belongs to the returned hub instance.
 */
export function createEphemeralHub(options: EphemeralHubOptions): EphemeralHub {
  const channels = new Map<RoomId, EphemeralChannel>();
  return {
    channel(room) {
      let channel = channels.get(room);
      if (channel === undefined) {
        const created: EphemeralChannel = createEphemeralChannel({
          ...options,
          room,
          onEmpty: () => {
            if (channels.get(room) === created) channels.delete(room);
          },
        });
        channel = created;
        channels.set(room, created);
      }
      return channel;
    },
  };
}
