import { ErrorCodes } from "@syncengine/contracts";
import type {
  ActorId,
  LogicalTime,
  Middleware,
  MiddlewareContext,
  Next,
  Outcome,
  RoomId,
  SignedAction,
} from "@syncengine/contracts";

export interface RateLimitOptions {
  /** Maximum burst size, and the number of tokens a fresh or idle actor holds. */
  readonly capacity: number;
  /** Tokens added every `refillInterval` units of logical time. */
  readonly refillTokens: number;
  /** Logical time units per refill step. */
  readonly refillInterval: number;
  /** Upper bound on tracked actors in one room; least recently used are evicted first. */
  readonly maxActorsPerRoom?: number;
  /** Upper bound on tracked rooms; least recently used are evicted first. */
  readonly maxRooms?: number;
}

interface Bucket {
  tokens: number;
  /** Logical time up to which refills have been credited. */
  stamp: LogicalTime;
}

const DEFAULT_MAX_ACTORS = 10_000;
const DEFAULT_MAX_ROOMS = 1_000;

function positiveInt(name: string, value: number): number {
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
  return value;
}

/**
 * Per-actor, per-room token bucket. Time comes only from the context, so decisions
 * are repeatable. Buckets that have refilled completely are indistinguishable from a
 * fresh one and are dropped, and hard caps bound memory under many distinct actors
 * or rooms. State is held per instance, keyed by room, never shared across rooms.
 */
export class RateLimit implements Middleware {
  private readonly capacity: number;
  private readonly refillTokens: number;
  private readonly refillInterval: number;
  private readonly maxActors: number;
  private readonly maxRooms: number;
  /** Map iteration order tracks recency: a touched key is re-inserted last. */
  private readonly rooms = new Map<RoomId, Map<ActorId, Bucket>>();

  constructor(options: RateLimitOptions) {
    this.capacity = positiveInt("capacity", options.capacity);
    this.refillTokens = positiveInt("refillTokens", options.refillTokens);
    this.refillInterval = positiveInt("refillInterval", options.refillInterval);
    this.maxActors = positiveInt("maxActorsPerRoom", options.maxActorsPerRoom ?? DEFAULT_MAX_ACTORS);
    this.maxRooms = positiveInt("maxRooms", options.maxRooms ?? DEFAULT_MAX_ROOMS);
  }

  /** Number of buckets currently tracked, for diagnostics. */
  get size(): number {
    let n = 0;
    for (const actors of this.rooms.values()) n += actors.size;
    return n;
  }

  async handle(_env: SignedAction, ctx: MiddlewareContext, next: Next): Promise<Outcome> {
    const now = ctx.time;
    const actors = this.roomBuckets(ctx.room);
    const bucket = this.take(actors, ctx.actor, now);

    if (bucket.tokens < 1) {
      const wait = this.refillInterval - ((now - bucket.stamp) % this.refillInterval);
      return {
        ok: false,
        code: ErrorCodes.RATE_LIMITED,
        message: "rate limit exceeded",
        details: { retryAfter: wait },
      };
    }
    bucket.tokens -= 1;
    return next();
  }

  private roomBuckets(room: RoomId): Map<ActorId, Bucket> {
    let actors = this.rooms.get(room);
    if (actors === undefined) {
      actors = new Map();
      while (this.rooms.size >= this.maxRooms) {
        const oldest = this.rooms.keys().next().value as RoomId;
        this.rooms.delete(oldest);
      }
    } else {
      this.rooms.delete(room);
    }
    this.rooms.set(room, actors);
    return actors;
  }

  /** Returns the actor's bucket, refilled up to `now`, and marks it most recently used. */
  private take(actors: Map<ActorId, Bucket>, actor: ActorId, now: LogicalTime): Bucket {
    const existing = actors.get(actor);
    actors.delete(actor);
    const bucket = existing ?? { tokens: this.capacity, stamp: now };
    if (existing !== undefined) this.refill(bucket, now);
    if (actors.size >= this.maxActors) this.evict(actors, now);
    actors.set(actor, bucket);
    return bucket;
  }

  private refill(bucket: Bucket, now: LogicalTime): void {
    const steps = Math.floor(Math.max(0, now - bucket.stamp) / this.refillInterval);
    if (steps === 0) return;
    bucket.tokens = Math.min(this.capacity, bucket.tokens + steps * this.refillTokens);
    bucket.stamp += steps * this.refillInterval;
  }

  /** Drops fully refilled buckets first, then least recently used until under the cap. */
  private evict(actors: Map<ActorId, Bucket>, now: LogicalTime): void {
    for (const [key, bucket] of actors) {
      this.refill(bucket, now);
      if (bucket.tokens >= this.capacity) actors.delete(key);
    }
    while (actors.size >= this.maxActors) {
      const oldest = actors.keys().next().value as ActorId;
      actors.delete(oldest);
    }
  }
}
