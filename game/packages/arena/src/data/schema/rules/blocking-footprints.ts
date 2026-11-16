import { createSpatialIndex, type IndexedFootprint, type SpatialIndex } from "../../footprint/spatial-index.js";
import type { Kind, Layout } from "../../layout/types.js";
import type { Mm, Shape, ShapeOps } from "../../geometry/index.js";
import type { RuleContext } from "../rule-registry.js";

/** A Placement footprint that blocks movement. */
export interface BlockingFootprint extends IndexedFootprint {
  readonly id: string;
  readonly kind: Kind;
  readonly group?: string;
  readonly shape: Shape;
}

/** Kinds whose footprints are not obstacles inside the playable area. */
const isNonBlockingKind = (kind: Kind): boolean => kind === "ground" || kind === "boundary";

/** Blocking footprints of a Layout, ascending by id (code-unit order). Hiding areas are not included. */
export function blockingFootprints(layout: Layout): readonly BlockingFootprint[] {
  const out: BlockingFootprint[] = [];
  for (const p of layout.placements) {
    if (p.footprint === undefined || isNonBlockingKind(p.kind)) continue;
    out.push({
      id: p.id,
      kind: p.kind,
      ...(p.group !== undefined ? { group: p.group } : {}),
      shape: p.footprint,
    });
  }
  return out.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Spatial index over the blocking footprints, built from the resolved arena. */
export function buildBlockingIndex(
  ctx: RuleContext,
  footprints: readonly BlockingFootprint[],
  ops: ShapeOps,
): SpatialIndex<BlockingFootprint> {
  const index = createSpatialIndex<BlockingFootprint>({
    cellMm: ctx.arena.spatialCellMm,
    halfWidthMm: ctx.arena.halfWidthMm,
    halfDepthMm: ctx.arena.halfDepthMm,
    ops,
  });
  for (const f of footprints) index.insert(f);
  return index;
}

/** Horizontal extent of a shape along its own axes (circle: diameter, compound: bounding box). */
export function shapeDimensions(shape: Shape, ops: ShapeOps): { readonly a: Mm; readonly b: Mm } {
  if (shape.type === "circle") return { a: 2 * shape.r, b: 2 * shape.r };
  if (shape.type === "rect") return { a: 2 * shape.halfW, b: 2 * shape.halfD };
  const box = ops.bounds(shape);
  return { a: box.maxX - box.minX, b: box.maxZ - box.minZ };
}
