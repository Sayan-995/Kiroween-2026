import type { ActionSpec } from "@syncengine/contracts";

/**
 * Resolves the state paths an action touches (R9.2). A spec without a `paths`
 * declaration touches nothing, so the result is empty. The result is a fresh,
 * de-duplicated array in first-seen order; the spec's own array is never returned
 * or mutated.
 */
export function resolveTouchedPaths(
  spec: Pick<ActionSpec, "paths">,
  payload: unknown,
): readonly string[] {
  if (spec.paths === undefined) return [];
  return [...new Set(spec.paths(payload))];
}
