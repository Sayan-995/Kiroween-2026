import type { ConflictDecision, ConflictInput, ConflictPolicy } from "./policy.js";

/**
 * Custom policy (R9.5): never reject on its own. When a touched path changed after the
 * base sequence the action proceeds and carries the conflict details, so the action's
 * own validate can accept or reject it. Without a conflict it proceeds plainly.
 */
export const customPolicy: ConflictPolicy = {
  name: "custom",
  evaluate({ paths, baseSeq, changes }: ConflictInput): ConflictDecision {
    if (paths.length === 0) return { kind: "proceed" };
    const changed = changes.changedSince(paths, baseSeq);
    if (changed.length === 0) return { kind: "proceed" };

    let winningSeq = changed[0]!.change.seq;
    for (const c of changed) if (c.change.seq > winningSeq) winningSeq = c.change.seq;
    const conflictPaths = [...new Set(changed.map((c) => c.path))].sort();
    return { kind: "proceedWithConflict", conflict: { winningSeq, paths: conflictPaths } };
  },
};
