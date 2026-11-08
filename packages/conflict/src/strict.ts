import { ErrorCodes } from "@syncengine/contracts";
import type { ConflictDecision, ConflictInput, ConflictPolicy } from "./policy.js";

/**
 * Strict policy (R9.3): reject when any touched path changed after the base sequence.
 * An action that declares no paths has nothing to conflict on and proceeds.
 */
export const strictPolicy: ConflictPolicy = {
  name: "strict",
  evaluate({ paths, baseSeq, changes }: ConflictInput): ConflictDecision {
    if (paths.length === 0) return { kind: "proceed" };
    const changed = changes.changedSince(paths, baseSeq);
    if (changed.length === 0) return { kind: "proceed" };

    let winningSeq = changed[0]!.change.seq;
    for (const c of changed) if (c.change.seq > winningSeq) winningSeq = c.change.seq;
    const conflictPaths = [...new Set(changed.map((c) => c.path))].sort();

    return {
      kind: "reject",
      rejection: {
        ok: false,
        code: ErrorCodes.CONFLICT,
        message: `Conflict with entry ${winningSeq} on ${conflictPaths.join(", ")}`,
        winningSeq,
        details: { winningSeq, paths: conflictPaths.join(",") },
      },
    };
  },
};
