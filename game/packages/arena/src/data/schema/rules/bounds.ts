import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule } from "../rule-registry.js";
import { arenaExtent, placementError, safeBounds } from "./support.js";

/**
 * Rule 3 (core): every Footprint (or the position when there is none) lies inside X in
 * [-halfWidth, +halfWidth] and Z in [-halfDepth, +halfDepth]. Boundary sides may extend to the
 * outer edge of the boundary. One error per offending Placement.
 */
export const boundsRule: LayoutRule = {
  id: "bounds",
  core: true,
  check(ctx): readonly ValidationError[] {
    const errors: ValidationError[] = [];
    const area = arenaExtent(ctx.arena);
    const t = ctx.arena.boundaryThicknessMm;
    ctx.layout.placements.forEach((p, i) => {
      const reach = p.kind === "boundary" ? t : 0;
      const limit = {
        minX: area.minX - reach,
        minZ: area.minZ - reach,
        maxX: area.maxX + reach,
        maxZ: area.maxZ + reach,
      };
      const pos = p.position;
      const b =
        p.footprint !== undefined
          ? safeBounds(p.footprint)
          : pos !== undefined && Number.isFinite(pos.x) && Number.isFinite(pos.z)
            ? { minX: pos.x, minZ: pos.z, maxX: pos.x, maxZ: pos.z }
            : undefined;
      if (b === undefined) {
        // A malformed footprint or position is reported by the field rule or the structure parse.
        if (p.footprint !== undefined) {
          errors.push(placementError(i, p, "footprint-invalid", "footprint is malformed", "footprint"));
        }
        return;
      }
      if (b.minX < limit.minX || b.maxX > limit.maxX || b.minZ < limit.minZ || b.maxZ > limit.maxZ) {
        errors.push(
          placementError(
            i,
            p,
            "footprint-out-of-bounds",
            `placement "${p.id}" extends beyond X ${limit.minX}..${limit.maxX} mm or Z ${limit.minZ}..${limit.maxZ} mm`,
            p.footprint !== undefined ? "footprint" : "position",
          ),
        );
      }
    });
    return errors;
  },
};
