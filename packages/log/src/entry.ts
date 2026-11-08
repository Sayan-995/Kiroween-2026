/**
 * Entry hash chaining (R3). `hash = H(canon({signedAction, prevHash, seq, time}))`;
 * the first entry's `prevHash` is the header hash.
 */
import { hashCanonicalHex } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import { ENTRY_HASH_FIELDS } from "@syncengine/contracts";
import type { HashAlgorithm, LogEntry, LogHeader, LogicalTime, Seq, SignedAction } from "@syncengine/contracts";
import { hashHeader } from "./header.js";

/** The fields covered by an entry hash. */
export type EntryHashInput = Pick<LogEntry, "signedAction" | "prevHash" | "seq" | "time">;

/** Hashes the covered fields, assembled in the fixed `ENTRY_HASH_FIELDS` order. */
export function computeEntryHash(alg: HashAlgorithm, input: EntryHashInput): string {
  const covered: Record<string, unknown> = {};
  for (const field of ENTRY_HASH_FIELDS) {
    covered[field] = input[field];
  }
  return hashCanonicalHex(alg, covered as CanonicalValue);
}

/** Creates a chained entry whose `hash` covers the given fields. */
export function chainEntry(
  alg: HashAlgorithm,
  prevHash: string,
  seq: Seq,
  time: LogicalTime,
  signedAction: SignedAction,
): LogEntry {
  const hash = computeEntryHash(alg, { signedAction, prevHash, seq, time });
  return { seq, signedAction, prevHash, hash, time };
}

/** True when the entry's stored hash matches its covered fields. */
export function verifyEntryHash(alg: HashAlgorithm, entry: LogEntry): boolean {
  return computeEntryHash(alg, entry) === entry.hash;
}

export type ChainBreakReason = "PREV_HASH_MISMATCH" | "HASH_MISMATCH";

export interface ChainBreak {
  /** Zero-based position of the first bad entry. */
  readonly index: number;
  readonly seq: Seq;
  readonly reason: ChainBreakReason;
}

/**
 * Walks entries in order from the header and returns the first break, or
 * `undefined` when the chain is intact. Sequence continuity is checked by the writer.
 */
export function findChainBreak(
  alg: HashAlgorithm,
  header: LogHeader,
  entries: Iterable<LogEntry>,
): ChainBreak | undefined {
  let expectedPrev = hashHeader(alg, header);
  let index = 0;
  for (const entry of entries) {
    if (entry.prevHash !== expectedPrev) {
      return { index, seq: entry.seq, reason: "PREV_HASH_MISMATCH" };
    }
    if (!verifyEntryHash(alg, entry)) {
      return { index, seq: entry.seq, reason: "HASH_MISMATCH" };
    }
    expectedPrev = entry.hash;
    index += 1;
  }
  return undefined;
}
