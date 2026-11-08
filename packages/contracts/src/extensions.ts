import type { Rejection } from "./errors.js";
import type { ActorId, LogicalTime, Role, RoomId } from "./ids.js";
import type { Checkpoint, LogEntry, SignedAction } from "./log.js";
import type { Receipt } from "./storage.js";

/**
 * Extension ports (R1, CC-1). Types only, no behavior.
 *
 * Optional features (rate limiting, signing, anchoring, metrics) plug in through these
 * ports and depend only on `contracts`. Registered through modules, never as
 * module-level singletons.
 */

/** Result of accepting an action: the entry that was appended to the log. */
export interface Accepted {
  readonly ok: true;
  readonly entry: LogEntry;
}

/** Result of processing an action: accepted, or a typed rejection (never logged). */
export type Outcome = Accepted | Rejection;

/** Inputs available to middleware before an action is sequenced. */
export interface MiddlewareContext {
  readonly room: RoomId;
  readonly actor: ActorId;
  readonly role: Role;
  /** Logical time from the injected Clock, never the wall clock. */
  readonly time: LogicalTime;
}

/**
 * Continues the chain. Resolves to the downstream outcome. Calling it more than
 * once per `handle` call is a contract violation.
 */
export type Next = () => Promise<Outcome>;

/**
 * Request pipeline stage. A middleware either rejects by
 * returning a `Rejection` without calling `next`, or calls `next` and returns (or
 * adapts) its outcome. Middleware must be deterministic with respect to its inputs
 * apart from injected clocks and stores, and keeps no cross-room mutable state.
 */
export interface Middleware {
  handle(env: SignedAction, ctx: MiddlewareContext, next: Next): Promise<Outcome>;
}

/**
 * Lifecycle observer. Hooks run after the room's state is committed and
 * must not block the room loop: the engine does not await them on the hot path and
 * isolates their failures. Every callback is optional.
 */
export interface LifecycleHook {
  /** An entry was appended to the room's log. */
  onEntry?(room: RoomId, entry: LogEntry): void | Promise<void>;
  /** A checkpoint was written for the room. */
  onCheckpoint?(room: RoomId, checkpoint: Checkpoint): void | Promise<void>;
  /** The room closed and released its writer. */
  onClose?(room: RoomId): void | Promise<void>;
}

/**
 * External anchoring service, for example a timestamping or blockchain
 * service. The core never depends on a concrete service.
 */
export interface AnchorAdapter {
  /** Stable adapter name, recorded in `Receipt.anchor`. */
  readonly name: string;
  /** Publishes `digest` and resolves to a receipt proving it. */
  publish(digest: string): Promise<Receipt>;
  /** Resolves to true when `receipt` is valid for its digest. */
  verify(receipt: Receipt): Promise<boolean>;
}
