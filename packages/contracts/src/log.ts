import type { ActorId, ApplicationId, ApplicationVersion, LogicalTime, Seq } from "./ids.js";

/**
 * Action, entry, header and checkpoint types (R1, R3). Types and constants only.
 * Log and hash formats are versioned; any change to them bumps the version.
 */

/** Version of the log file and hash format. Bump on any format change. */
export const LOG_FORMAT_VERSION = "1";

/** Version of the contracts package surface. */
export const CONTRACTS_VERSION = "1";

/** Client-supplied action envelope. */
export interface Action {
  /** Action type name, resolved against the application's action registry. */
  readonly type: string;
  /** JSON-compatible payload; large numbers are decimal strings. */
  readonly payload: unknown;
  /** Unique id used for deduplication. */
  readonly actionId: string;
  /** Sequence number of the state the client built the action on. */
  readonly baseSeq: Seq;
  /** Acting identity. */
  readonly actor: ActorId;
}

/** Action plus an optional signature slot filled by the signing module. */
export interface SignedAction {
  readonly action: Action;
  /** Signature over the canonical action, encoded as a string (e.g. base64). */
  readonly signature?: string;
  /** Public key identifier or key, as defined by the signature algorithm. */
  readonly publicKey?: string;
}

/**
 * One chained log record. `hash = H(canon({signedAction, prevHash, seq, time}))`
 * with exactly those fields, in that order.
 */
export interface LogEntry {
  readonly seq: Seq;
  readonly signedAction: SignedAction;
  /** Hash of the previous entry (or of the header for the first entry). */
  readonly prevHash: string;
  readonly hash: string;
  /** Logical time at which the entry was recorded. */
  readonly time: LogicalTime;
}

/** Field order covered by `LogEntry.hash`. */
export const ENTRY_HASH_FIELDS = ["signedAction", "prevHash", "seq", "time"] as const;

/** First record of the chain. */
export interface LogHeader {
  readonly appId: ApplicationId;
  readonly appVersion: ApplicationVersion;
  readonly formatVersion: string;
  /** Hash algorithm name, resolved by registry. */
  readonly hashAlgorithm: string;
  /** Signature algorithm name, or absent when signing is not used. */
  readonly signatureAlgorithm?: string;
  /** Slot for the seed-commit module's commitment. */
  readonly seedCommitment?: string;
}

/** Periodic summary binding a sequence number to its state and chain head. */
export interface Checkpoint {
  readonly seq: Seq;
  readonly stateHash: string;
  readonly entryHash: string;
  readonly time: LogicalTime;
}

/** Exported log file shape. */
export interface LogExport {
  readonly formatVersion: string;
  readonly header: LogHeader;
  readonly entries: readonly LogEntry[];
  readonly checkpoints: readonly Checkpoint[];
}
