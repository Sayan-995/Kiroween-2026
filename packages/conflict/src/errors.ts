import type { ConflictRejection, Seq } from "@syncengine/contracts";

/** Thrown when a policy rejects an action. Carries the rejection returned to the sender. */
export class ConflictError extends Error {
  readonly rejection: ConflictRejection;
  /** Sequence number of the entry that won over the action. */
  readonly winningSeq: Seq;

  constructor(rejection: ConflictRejection) {
    super(rejection.message);
    this.name = "ConflictError";
    this.rejection = rejection;
    this.winningSeq = rejection.winningSeq;
  }
}

/** Thrown when an action names a policy that is not registered. */
export class UnknownPolicyError extends Error {
  readonly policy: string;

  constructor(policy: string) {
    super(`Unknown conflict policy: ${policy}`);
    this.name = "UnknownPolicyError";
    this.policy = policy;
  }
}
