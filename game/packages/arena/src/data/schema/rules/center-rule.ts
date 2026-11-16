import { shapeOps as defaultShapeOps, type CircleShape } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule, RuleContext } from "../rule-registry.js";
import { blockingFootprints, shapeDimensions } from "./blocking-footprints.js";
import type { RuleOptions } from "./overlap-rule.js";

/** Smallest allowed centre radius (8 m). */
export const MIN_CENTER_RADIUS_MM = 8000;
/** Most low cover items allowed in the centre. */
export const MAX_CENTER_COVER_ITEMS = 4;
/** Largest horizontal size of a low cover item (1.5 m). */
export const MAX_CENTER_COVER_SIZE_MM = 1500;

/**
 * Rule 11: the `center` zone is a circle at the origin with the configured radius (at least 8 m).
 * Nothing blocking overlaps it except at most 4 barrels or crates up to 1.5 m across.
 */
export function createCenterRule(options: RuleOptions = {}): LayoutRule {
  const ops = options.ops ?? defaultShapeOps;
  return {
    id: "center",
    check(ctx: RuleContext): readonly ValidationError[] {
      const errors: ValidationError[] = [];
      const zoneIndex = ctx.layout.header.zones.findIndex((z) => z.name === "center");
      const zone = ctx.layout.header.zones[zoneIndex];
      if (zone === undefined) {
        return [{ code: "center-missing", path: "header.zones", message: "Layout has no center zone" }];
      }
      const path = `header.zones[${zoneIndex}]`;
      if (zone.shape.type !== "circle") {
        return [{ code: "center-not-circle", path, message: "center zone must be a circle" }];
      }
      const circle: CircleShape = zone.shape;
      if (circle.cx !== 0 || circle.cz !== 0) {
        errors.push({
          code: "center-off-origin",
          path,
          message: `center zone is at (${circle.cx}, ${circle.cz}) mm, expected the origin`,
        });
      }
      if (circle.r < MIN_CENTER_RADIUS_MM) {
        errors.push({
          code: "center-radius-too-small",
          path: `${path}.shape.r`,
          message: `center radius ${circle.r} mm is under ${MIN_CENTER_RADIUS_MM} mm`,
        });
      }
      if (circle.r !== ctx.arena.centerRadiusMm) {
        errors.push({
          code: "center-radius-mismatch",
          path: `${path}.shape.r`,
          message: `center radius ${circle.r} mm differs from the configured ${ctx.arena.centerRadiusMm} mm`,
        });
      }

      let coverCount = 0;
      for (const f of blockingFootprints(ctx.layout)) {
        if (!ops.overlaps(f.shape, circle)) continue;
        const dims = shapeDimensions(f.shape, ops);
        const lowCover =
          (f.kind === "barrel" || f.kind === "crate") &&
          dims.a <= MAX_CENTER_COVER_SIZE_MM &&
          dims.b <= MAX_CENTER_COVER_SIZE_MM;
        if (lowCover) {
          coverCount += 1;
          if (coverCount === MAX_CENTER_COVER_ITEMS + 1) {
            errors.push({
              code: "center-too-many-cover",
              path: "placements",
              placementId: f.id,
              message: `center zone holds more than ${MAX_CENTER_COVER_ITEMS} cover items, "${f.id}" is the first extra`,
            });
          } else if (coverCount > MAX_CENTER_COVER_ITEMS + 1) {
            errors.push({
              code: "center-too-many-cover",
              path: "placements",
              placementId: f.id,
              message: `center zone holds more than ${MAX_CENTER_COVER_ITEMS} cover items, "${f.id}" is extra`,
            });
          }
        } else {
          errors.push({
            code: "center-blocked",
            path: "placements",
            placementId: f.id,
            message: `Placement "${f.id}" (${f.kind}) overlaps the center zone and is not a low cover item of at most ${MAX_CENTER_COVER_SIZE_MM} mm`,
          });
        }
      }
      return errors;
    },
  };
}
