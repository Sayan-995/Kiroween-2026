import { hardMaxFor, HARD_COUNT_BOUNDS, type CountCategory } from "../../config/hard-bounds.js";
import type { ResolvedArena } from "../../config/resolve.js";
import type { Layout, Placement } from "../../layout/types.js";
import type { ValidationError } from "../../layout/result.js";
import type { AssetKind } from "../../registry/types.js";
import type { AssetRegistry } from "../../registry/types.js";

/** Model ids a theme enables per category. Rules take it as an option; the registry is the fallback. */
export interface RuleTheme {
  readonly wallSegments?: readonly string[];
  readonly bush?: readonly string[];
  readonly tree?: readonly string[];
  readonly rock?: readonly string[];
  readonly plant?: readonly string[];
  readonly barrel?: readonly string[];
  readonly crate?: readonly string[];
}

export function makeError(code: string, path: string, message: string, placementId?: string): ValidationError {
  return placementId === undefined ? { code, path, message } : { code, path, message, placementId };
}

/** Placements of one kind with their index in the Layout, in Layout order. */
export function placementsOfKind(
  layout: Layout,
  kind: Placement["kind"],
): readonly { readonly index: number; readonly placement: Placement }[] {
  const out: { index: number; placement: Placement }[] = [];
  layout.placements.forEach((placement, index) => {
    if (placement.kind === kind) out.push({ index, placement });
  });
  return out;
}

/** Models a theme enables for a kind: the theme list when given, otherwise every registry asset for that kind. */
export function allowedModels(
  themeList: readonly string[] | undefined,
  registry: AssetRegistry,
  kind: AssetKind,
): ReadonlySet<string> {
  if (themeList !== undefined) return new Set(themeList);
  return new Set(registry.list().filter((e) => e.placementKinds.includes(kind)).map((e) => e.id));
}

/**
 * Checks a count against the configured range and against the Hard_Bounds.
 * One error per violated limit, so a caller sees which of the two failed.
 */
export function countErrors(
  count: number,
  category: CountCategory,
  label: string,
  path: string,
  arena: ResolvedArena,
): readonly ValidationError[] {
  const errors: ValidationError[] = [];
  const range = arena.counts[category];
  if (count < range.min || count > range.max) {
    errors.push(
      makeError(
        `${label}-count`,
        path,
        `${label} count ${count} is outside the configured range ${range.min} to ${range.max}`,
      ),
    );
  }
  const hardMin = HARD_COUNT_BOUNDS[category].min;
  const hardMax = hardMaxFor(category, arena.areaMm2);
  if (count < hardMin) {
    errors.push(makeError(`${label}-count-below-hard-minimum`, path, `${label} count ${count} is below the hard minimum ${hardMin}`));
  }
  if (hardMax !== undefined && count > hardMax) {
    errors.push(makeError(`${label}-count-above-hard-maximum`, path, `${label} count ${count} is above the hard maximum ${hardMax}`));
  }
  return errors;
}

/** Number of distinct values. */
export function distinctCount(values: Iterable<string>): number {
  return new Set(values).size;
}
