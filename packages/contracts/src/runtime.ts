import type { LogicalTime, RoomId } from "./ids.js";

/**
 * Runtime ports (R1, CC-1). Types only, no behavior.
 *
 * Transports, clocks, leases and
 * hash algorithms are supplied by the host, so the engine never reaches for a module-level
 * singleton, wall clock or concrete network library. Each port can be swapped (for
 * example a fake transport or controllable clock in tests) without engine changes.
 */

/** Opaque identifier of one connection, issued by the Transport adapter. */
export type ConnectionId = string;

/** Wire payload. Framing and encoding are the adapter's concern. */
export type TransportMessage = string | Uint8Array;

/** Callbacks the engine registers with a Transport. */
export interface TransportHandler {
  /** A new connection was accepted. */
  onConnect(conn: ConnectionId): void;
  /** A message arrived on `conn`. */
  onMessage(conn: ConnectionId, msg: TransportMessage): void;
  /** `conn` closed, whether by peer, error or `Transport.close`. */
  onClose(conn: ConnectionId): void;
}

/**
 * Transport port. Stateless with respect to authoritative data: it only
 * moves messages. A WebSocket adapter ships; a fake one serves tests.
 */
export interface Transport {
  /** Registers the handler that receives connection events. */
  listen(handler: TransportHandler): void;
  /** Sends `msg` to `conn`. Adapters apply per-connection queue limits. */
  send(conn: ConnectionId, msg: TransportMessage): void;
  /** Closes `conn`. */
  close(conn: ConnectionId): void;
}

/**
 * Logical time source for the server. Never a wall clock inside rules;
 * hosts decide what the integer means (for example epoch milliseconds, or a counter in tests).
 */
export interface Clock {
  /** Current logical time as a non-negative safe integer. */
  now(): LogicalTime;
}

/** Proof that `owner` holds the right to run a room until `expiresAt`. */
export interface Lease {
  readonly room: RoomId;
  /** Identity of the node that holds the lease. */
  readonly owner: string;
  /** Logical time after which the lease lapses unless renewed. */
  readonly expiresAt: LogicalTime;
}

/**
 * Room ownership seam. Ensures a single node owns a room's writer. The
 * default is in-process; a distributed lease (Redis, database) can be added as a module.
 * Keyed by `RoomId`, so rooms stay isolated and routable to other nodes.
 */
export interface RoomLease {
  /**
   * Tries to take the lease for `room` for `ttl` logical time units. Resolves to the
   * lease, or `undefined` when another owner holds an unexpired lease.
   */
  acquire(room: RoomId, owner: string, ttl: LogicalTime): Promise<Lease | undefined>;
  /** Extends a held lease. Resolves to `undefined` when the lease was lost. */
  renew(lease: Lease, ttl: LogicalTime): Promise<Lease | undefined>;
  /** Releases a held lease. Releasing a lost lease is a no-op. */
  release(lease: Lease): Promise<void>;
}

/**
 * Hash algorithm port. The algorithm is named in the log header so the
 * format stays versioned and verifiable.
 */
export interface HashAlgorithm {
  /** Stable algorithm name recorded in the log header, for example `sha256`. */
  readonly name: string;
  /** Returns the digest of `bytes`. Must be deterministic and pure. */
  digest(bytes: Uint8Array): Uint8Array;
}
