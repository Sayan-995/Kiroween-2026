import type { Bounds } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { LayoutRule } from "../rule-registry.js";
import { arenaExtent, axisAlignedRectBounds, placementError } from "./support.js";

interface Tile {
  readonly index: number;
  readonly id: string;
  readonly b: Bounds;
}

/**
 * Rule 4: ground tiles are axis-aligned rect Footprints that tile the arena exactly on the
 * configured tile grid (last row and column trimmed), with no gap, no overlap and nothing outside.
 * The tint range must lie in [0, 1].
 */
export const groundRule: LayoutRule = {
  id: "ground",
  check(ctx): readonly ValidationError[] {
    const errors: ValidationError[] = [];
    const arena = ctx.arena;
    const area = arenaExtent(arena);

    const variation = ctx.layout.header?.groundVariation;
    if (variation !== undefined && variation !== null) {
      const t = variation.tintRange;
      if (typeof t !== "number" || !Number.isFinite(t) || t < 0 || t > 1) {
        errors.push({
          code: "tint-range-invalid",
          path: "header.groundVariation.tintRange",
          message: `tint range ${String(t)} is outside 0 to 1`,
        });
      }
    }

    const tiles: Tile[] = [];
    ctx.layout.placements.forEach((p, i) => {
      if (p.kind !== "ground") return;
      const b = axisAlignedRectBounds(p.footprint);
      if (b === undefined) {
        errors.push(
          placementError(i, p, "ground-tile-footprint", "ground tile needs an axis-aligned rect footprint", "footprint"),
        );
        return;
      }
      tiles.push({ index: i, id: p.id, b });
    });

    if (tiles.length === 0) {
      errors.push({ code: "ground-missing", path: "placements", message: "layout lists no ground tiles" });
      return errors;
    }

    const cols = arena.tileColumns;
    const rows = arena.tileRows;
    const tile = arena.tileMm;
    const seen = new Set<number>();
    let total = 0;

    for (const t of tiles) {
      const placement = ctx.layout.placements[t.index];
      if (placement === undefined) continue;
      const { b } = t;
      total += (b.maxX - b.minX) * (b.maxZ - b.minZ);

      if (b.minX < area.minX || b.maxX > area.maxX || b.minZ < area.minZ || b.maxZ > area.maxZ) {
        errors.push(
          placementError(t.index, placement, "ground-tile-outside", `ground tile "${t.id}" extends outside the playable area`, "footprint"),
        );
        continue;
      }

      const col = Math.floor((b.minX - area.minX) / tile);
      const row = Math.floor((b.minZ - area.minZ) / tile);
      const expect: Bounds = {
        minX: area.minX + col * tile,
        minZ: area.minZ + row * tile,
        maxX: Math.min(area.minX + (col + 1) * tile, area.maxX),
        maxZ: Math.min(area.minZ + (row + 1) * tile, area.maxZ),
      };
      if (
        col >= cols ||
        row >= rows ||
        b.minX !== expect.minX ||
        b.minZ !== expect.minZ ||
        b.maxX !== expect.maxX ||
        b.maxZ !== expect.maxZ
      ) {
        errors.push(
          placementError(
            t.index,
            placement,
            "ground-tile-size",
            `ground tile "${t.id}" does not match the ${tile} mm tile grid`,
            "footprint",
          ),
        );
        continue;
      }
      const key = row * cols + col;
      if (seen.has(key)) {
        errors.push(
          placementError(
            t.index,
            placement,
            "ground-tile-overlap",
            `ground tile "${t.id}" overlaps another tile in column ${col}, row ${row}`,
            "footprint",
          ),
        );
      }
      seen.add(key);
    }

    // Tiles that are off the grid may still overlap each other or a grid tile.
    const sorted = [...tiles].sort((a, b) => a.b.minX - b.b.minX);
    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i] as Tile;
      for (let j = i + 1; j < sorted.length; j += 1) {
        const c = sorted[j] as Tile;
        if (c.b.minX >= a.b.maxX) break;
        if (c.b.minZ < a.b.maxZ && a.b.minZ < c.b.maxZ) {
          const same = errors.some((e) => e.code === "ground-tile-overlap" && e.placementId === c.id);
          const placement = ctx.layout.placements[c.index];
          if (!same && placement !== undefined) {
            errors.push(
              placementError(c.index, placement, "ground-tile-overlap", `ground tile "${c.id}" overlaps tile "${a.id}"`, "footprint"),
            );
          }
        }
      }
    }

    for (let row = 0; row < rows; row += 1) {
      for (let col = 0; col < cols; col += 1) {
        if (!seen.has(row * cols + col)) {
          errors.push({
            code: "ground-gap",
            path: "placements",
            message: `no ground tile covers column ${col}, row ${row}`,
          });
        }
      }
    }

    if (total !== arena.areaMm2) {
      errors.push({
        code: "ground-area-mismatch",
        path: "placements",
        message: `ground tile areas sum to ${total} mm2, expected ${arena.areaMm2} mm2`,
      });
    }
    return errors;
  },
};
