import type { ResolvedArena } from "../../config/resolve.js";
import type { Bounds, Shape } from "../../geometry/index.js";
import { shapeOps } from "../../geometry/index.js";
import type { ValidationError } from "../../layout/result.js";
import type { Placement } from "../../layout/types.js";

/** Hard_Bounds that the arena size, boundary and ground must respect for any config. */
export const HARD_MIN_SIDE_MM = 30_000;
export const HARD_MAX_SIDE_MM = 200_000;
export const HARD_MIN_BOUNDARY_HEIGHT_MM = 500;
export const HARD_MAX_BOUNDARY_HEIGHT_MM = 1500;
export const HARD_MIN_BOUNDARY_THICKNESS_MM = 1000;

/** Playable area in integer millimetres, centred on the origin. */
export function arenaExtent(arena: ResolvedArena): Bounds {
  const minX = -arena.halfWidthMm;
  const minZ = -arena.halfDepthMm;
  return { minX, minZ, maxX: minX + arena.widthMm, maxZ: minZ + arena.depthMm };
}

export function placementPath(index: number, field?: string): string {
  return field === undefined ? `placements[${index}]` : `placements[${index}].${field}`;
}

export function placementError(
  index: number,
  p: Placement,
  code: string,
  message: string,
  field?: string,
): ValidationError {
  const placementId = typeof p.id === "string" ? p.id : undefined;
  const base = { code, path: placementPath(index, field), message };
  return placementId === undefined ? base : { ...base, placementId };
}

/** Bounds of a shape, or undefined when the shape is malformed (non-finite or empty). */
export function safeBounds(shape: Shape | undefined): Bounds | undefined {
  if (shape === undefined || shape === null) return undefined;
  try {
    const b = shapeOps.bounds(shape);
    return [b.minX, b.minZ, b.maxX, b.maxZ].every(Number.isFinite) ? b : undefined;
  } catch {
    return undefined;
  }
}

/** Bounds of an axis-aligned rect footprint (yaw a multiple of 90), otherwise undefined. */
export function axisAlignedRectBounds(shape: Shape | undefined): Bounds | undefined {
  if (shape === undefined || shape === null || shape.type !== "rect") return undefined;
  if (!Number.isInteger(shape.yawDeg) || shape.yawDeg % 90 !== 0) return undefined;
  if (!(shape.halfW > 0) || !(shape.halfD > 0)) return undefined;
  return safeBounds(shape);
}

/** True when the rectangles leave some part of `target` uncovered. */
export function hasUncovered(target: Bounds, rects: readonly Bounds[]): boolean {
  const xs = new Set<number>([target.minX, target.maxX]);
  const zs = new Set<number>([target.minZ, target.maxZ]);
  for (const r of rects) {
    for (const x of [r.minX, r.maxX]) if (x > target.minX && x < target.maxX) xs.add(x);
    for (const z of [r.minZ, r.maxZ]) if (z > target.minZ && z < target.maxZ) zs.add(z);
  }
  const sx = [...xs].sort((a, b) => a - b);
  const sz = [...zs].sort((a, b) => a - b);
  for (let i = 0; i + 1 < sx.length; i += 1) {
    for (let j = 0; j + 1 < sz.length; j += 1) {
      const x0 = sx[i] as number;
      const x1 = sx[i + 1] as number;
      const z0 = sz[j] as number;
      const z1 = sz[j + 1] as number;
      const covered = rects.some((r) => r.minX <= x0 && x1 <= r.maxX && r.minZ <= z0 && z1 <= r.maxZ);
      if (!covered) return true;
    }
  }
  return false;
}
