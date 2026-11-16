import { shapeOps as defaultShapeOps, type ShapeOps } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { blockingFootprints, buildBlockingIndex, type BlockingFootprint } from "./blocking-footprints.js";

export interface RuleOptions {
  readonly ops?: ShapeOps;
}

const sameFormation = (a: BlockingFootprint, b: BlockingFootprint): boolean =>
  a.kind === "wall" && b.kind === "wall" && a.group !== undefined && a.group === b.group;

/**
 * Rule 10 (core): no two Blocking_Footprints overlap, except wall segments of the same formation.
 * Candidates come from the spatial index, and each pair is reported once with both ids.
 */
export function createOverlapRule(options: RuleOptions = {}): LayoutRule {
  const ops = options.ops ?? defaultShapeOps;
  return {
    id: "overlap",
    core: true,
    check(ctx: RuleContext): readonly ValidationError[] {
      const items = blockingFootprints(ctx.layout);
      const index = buildBlockingIndex(ctx, items, ops);
      const errors: ValidationError[] = [];
      for (const a of items) {
        for (const b of index.candidatesInRegion(ops.bounds(a.shape))) {
          // Report each pair once, from the side with the smaller id.
          if (b.id <= a.id) continue;
          if (sameFormation(a, b)) continue;
          if (!ops.overlaps(a.shape, b.shape)) continue;
          errors.push({
            code: "overlap",
            path: `placements[${a.id}]`,
            placementId: a.id,
            message: `Placements "${a.id}" and "${b.id}" have overlapping footprints`,
          });
        }
      }
      return errors;
    },
  };
}
