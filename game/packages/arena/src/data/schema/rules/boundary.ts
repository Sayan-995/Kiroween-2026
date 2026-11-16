import type { Bounds } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { Side } from "../../layout/types.js";
import { SIDES } from "../../layout/types.js";
import type { LayoutRule } from "../rule-registry.js";
import {
  HARD_MAX_BOUNDARY_HEIGHT_MM,
  HARD_MIN_BOUNDARY_HEIGHT_MM,
  HARD_MIN_BOUNDARY_THICKNESS_MM,
  arenaExtent,
  axisAlignedRectBounds,
  hasUncovered,
  placementError,
} from "./support.js";

/**
 * Rule 5: exactly four boundary sides (north is -Z, south +Z, west -X, east +X), each an axis-aligned
 * rect Footprint outside the playable area with the configured thickness, the configured top height
 * in the header, and footprints that cover each ring part including the corners with no gap.
 */
export const boundaryRule: LayoutRule = {
  id: "boundary",
  check(ctx): readonly ValidationError[] {
    const errors: ValidationError[] = [];
    const arena = ctx.arena;
    const area = arenaExtent(arena);
    const t = arena.boundaryThicknessMm;

    if (arena.boundaryHeightMm < HARD_MIN_BOUNDARY_HEIGHT_MM || arena.boundaryHeightMm > HARD_MAX_BOUNDARY_HEIGHT_MM) {
      errors.push({
        code: "boundary-height-out-of-range",
        path: "header.boundary.topHeight",
        message: `configured boundary height ${arena.boundaryHeightMm} mm is outside ${HARD_MIN_BOUNDARY_HEIGHT_MM} to ${HARD_MAX_BOUNDARY_HEIGHT_MM} mm`,
      });
    }
    if (t < HARD_MIN_BOUNDARY_THICKNESS_MM) {
      errors.push({
        code: "boundary-thickness-out-of-range",
        path: "header.boundary.thickness",
        message: `configured boundary thickness ${t} mm is below ${HARD_MIN_BOUNDARY_THICKNESS_MM} mm`,
      });
    }

    const hb = ctx.layout.header?.boundary;
    if (hb !== undefined && hb !== null) {
      if (hb.topHeight !== arena.boundaryHeightMm) {
        errors.push({
          code: "boundary-height-mismatch",
          path: "header.boundary.topHeight",
          message: `boundary top height ${String(hb.topHeight)} mm differs from configured ${arena.boundaryHeightMm} mm`,
        });
      }
      if (hb.thickness !== t) {
        errors.push({
          code: "boundary-thickness-mismatch",
          path: "header.boundary.thickness",
          message: `boundary thickness ${String(hb.thickness)} mm differs from configured ${t} mm`,
        });
      }
    }

    const sideOf = new Map<Side, string>();
    const rects: Bounds[] = [];
    let count = 0;
    ctx.layout.placements.forEach((p, i) => {
      if (p.kind !== "boundary") return;
      count += 1;
      const b = axisAlignedRectBounds(p.footprint);
      if (b === undefined) {
        errors.push(
          placementError(i, p, "boundary-footprint", "boundary side needs an axis-aligned rect footprint", "footprint"),
        );
        return;
      }
      rects.push(b);

      let side: Side;
      let thickness: number;
      if (b.maxZ <= area.minZ) {
        side = "north";
        thickness = b.maxZ - b.minZ;
      } else if (b.minZ >= area.maxZ) {
        side = "south";
        thickness = b.maxZ - b.minZ;
      } else if (b.maxX <= area.minX) {
        side = "west";
        thickness = b.maxX - b.minX;
      } else if (b.minX >= area.maxX) {
        side = "east";
        thickness = b.maxX - b.minX;
      } else {
        errors.push(
          placementError(i, p, "boundary-inside-area", `boundary "${p.id}" overlaps the playable area`, "footprint"),
        );
        return;
      }

      if (thickness !== t) {
        errors.push(
          placementError(
            i,
            p,
            "boundary-thickness-mismatch",
            `boundary ${side} side is ${thickness} mm thick, expected ${t} mm`,
            "footprint",
          ),
        );
      }
      if (sideOf.has(side)) {
        errors.push(
          placementError(i, p, "boundary-side-duplicate", `boundary has more than one ${side} side ("${sideOf.get(side)}" and "${p.id}")`, "footprint"),
        );
      } else {
        sideOf.set(side, p.id);
      }
    });

    if (count !== 4) {
      errors.push({
        code: "boundary-side-count",
        path: "placements",
        message: `boundary has ${count} sides, expected exactly 4`,
      });
    }
    for (const side of SIDES) {
      if (!sideOf.has(side)) {
        errors.push({
          code: "boundary-side-missing",
          path: "placements",
          message: `boundary ${side} side is missing`,
        });
      }
    }

    const parts: readonly [Side, Bounds][] = [
      ["north", { minX: area.minX - t, maxX: area.maxX + t, minZ: area.minZ - t, maxZ: area.minZ }],
      ["south", { minX: area.minX - t, maxX: area.maxX + t, minZ: area.maxZ, maxZ: area.maxZ + t }],
      ["west", { minX: area.minX - t, maxX: area.minX, minZ: area.minZ, maxZ: area.maxZ }],
      ["east", { minX: area.maxX, maxX: area.maxX + t, minZ: area.minZ, maxZ: area.maxZ }],
    ];
    for (const [side, target] of parts) {
      if (sideOf.has(side) && hasUncovered(target, rects)) {
        errors.push({
          code: "boundary-gap",
          path: "placements",
          message: `boundary footprints leave a gap along the ${side} side or its corners`,
        });
      }
    }
    return errors;
  },
};
