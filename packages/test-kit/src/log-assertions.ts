import { canonicalizeToString } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import type { LogEntry, RoomId, Seq } from "@syncengine/contracts";
import type { Reconstructed } from "@syncengine/replay";
import type { VerifyOutcome } from "@syncengine/verify";

/** Raised by every assertion in this module; the message names what differed. */
export class AssertionFailure extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AssertionFailure";
  }
}

/** The part of a state reconstructor the replay assertion needs. */
export interface LatestStateSource<S> {
  latest(room: RoomId): Promise<Reconstructed<S>>;
}

/** Canonical text of a state, so equality is structural and key-order independent. */
function render(value: unknown): string {
  return canonicalizeToString(value as CanonicalValue);
}

function describeOutcome(outcome: VerifyOutcome): string {
  if (outcome.ok) return "verification passed";
  if ("failedAtSeq" in outcome) {
    return `verification failed at entry ${outcome.failedAtSeq} in step "${outcome.step}": ${outcome.reason}`;
  }
  return `verification refused (${outcome.code}): ${outcome.reason}`;
}

/**
 * Asserts that rebuilding the room from its log gives exactly the live state.
 * `live` and the reconstructed state must both be canonical-encodable.
 */
export async function assertReplayEqualsLive<S>(input: {
  readonly reconstructor: LatestStateSource<S>;
  readonly room: RoomId;
  readonly live: S;
  /** When given, the replayed head must also equal this sequence number. */
  readonly liveSeq?: Seq;
}): Promise<void> {
  const replayed = await input.reconstructor.latest(input.room);
  if (input.liveSeq !== undefined && replayed.seq !== input.liveSeq) {
    throw new AssertionFailure(`replay reached entry ${replayed.seq} but the live state is at entry ${input.liveSeq}`);
  }
  const expected = render(input.live);
  const actual = render(replayed.state);
  if (expected !== actual) {
    throw new AssertionFailure(
      `replayed state differs from live state at entry ${replayed.seq}\n  live:     ${expected}\n  replayed: ${actual}`,
    );
  }
}

/**
 * Asserts that a verification outcome is a failure reported at exactly `seq`.
 * Pass `step` to also require which verifier step caught it.
 */
export function assertTamperDetectedAt(outcome: VerifyOutcome, seq: Seq, step?: string): void {
  if (outcome.ok || !("failedAtSeq" in outcome)) {
    throw new AssertionFailure(`expected tampering to be detected at entry ${seq}, but ${describeOutcome(outcome)}`);
  }
  if (outcome.failedAtSeq !== seq) {
    throw new AssertionFailure(`expected tampering to be detected at entry ${seq}, but ${describeOutcome(outcome)}`);
  }
  if (step !== undefined && outcome.step !== step) {
    throw new AssertionFailure(
      `expected entry ${seq} to be caught by step "${step}", but ${describeOutcome(outcome)}`,
    );
  }
}

/** Asserts that a verification outcome is a pass. */
export function assertVerifies(outcome: VerifyOutcome): void {
  if (!outcome.ok) throw new AssertionFailure(`expected the log to verify, but ${describeOutcome(outcome)}`);
}

/**
 * Returns the entries with the action payload of entry `seq` replaced and its hash left as
 * stored, which is a tamper the hash chain must catch at that entry. Input is not modified.
 */
export function tamperEntry(entries: readonly LogEntry[], seq: Seq): LogEntry[] {
  if (!entries.some((entry) => entry.seq === seq)) {
    throw new AssertionFailure(`cannot tamper with entry ${seq}: it is not in the log`);
  }
  return entries.map((entry) => {
    if (entry.seq !== seq) return entry;
    const { signedAction } = entry;
    return {
      ...entry,
      signedAction: { ...signedAction, action: { ...signedAction.action, payload: { tampered: true } } },
    };
  });
}

/** A participant's view: the last entry it has applied and the state it holds. */
export interface ReplicaView<S> {
  readonly seq: Seq;
  readonly state: S;
}

/**
 * Asserts that every replica, after reconnecting and catching up, holds the same
 * sequence number and state as the authoritative view.
 */
export function assertReconnectConvergence<S>(input: {
  readonly authoritative: ReplicaView<S>;
  readonly replicas: Readonly<Record<string, ReplicaView<S>>>;
}): void {
  const expected = render(input.authoritative.state);
  for (const name of Object.keys(input.replicas).sort()) {
    const replica = input.replicas[name] as ReplicaView<S>;
    if (replica.seq !== input.authoritative.seq) {
      throw new AssertionFailure(
        `replica "${name}" did not converge: it is at entry ${replica.seq}, expected entry ${input.authoritative.seq}`,
      );
    }
    const actual = render(replica.state);
    if (actual !== expected) {
      throw new AssertionFailure(
        `replica "${name}" did not converge at entry ${replica.seq}\n  expected: ${expected}\n  actual:   ${actual}`,
      );
    }
  }
}
