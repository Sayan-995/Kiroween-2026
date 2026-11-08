import type { ConflictDecision, ConflictInput, ConflictPolicy } from "./policy.js";

/**
 * Rebase policy (R9.4): never reject; apply the action to the latest state.
 * The decision carries the policy name and the base it was actually applied on, so the
 * entry can store them. Replay applies entries in order against then-current state and
 * never re-checks conflicts, which yields the same state.
 */
export const rebasePolicy: ConflictPolicy = {
  name: "rebase",
  evaluate({ headSeq }: ConflictInput): ConflictDecision {
    return { kind: "rebase", record: { policy: "rebase", appliedBaseSeq: headSeq } };
  },
};
