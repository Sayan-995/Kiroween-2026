import {
  TRIG_SCALE,
  cosScaled,
  shapeOps as defaultShapeOps,
  sinScaled,
  type Bounds,
  type PrimitiveShape,
  type Shape,
  type ShapeOps,
} from "../geometry/index.js";
import { KINDS, ZONE_NAMES, type Kind, type Layout, type ZoneName } from "../layout/types.js";
import type { Result } from "../layout/result.js";
import { createSpatialIndex, deriveCellMm, type SpatialIndex } from "./spatial-index.js";

export interface QueryPoint {
  readonly x: number;
  readonly z: number;
}

export interface FootprintRecord {
  /** Placement id, or `hide:<cluster>` for a hiding area. */
  readonly id: string;
  readonly kind: Kind | "hiding";
  readonly zone?: ZoneName;
  readonly role: "blocking" | "hiding";
  readonly shape: Shape;
}

export interface QueryError {
  readonly code: "unknown-kind" | "unknown-zone" | "invalid-region" | "invalid-point";
  /** Name of the argument that is wrong. */
  readonly argument: string;
  readonly message: string;
}

export interface FootprintQuery {
  /** Blocking records of a Kind, or the hiding records for `hiding`. */
  byKind(kind: string): Result<readonly FootprintRecord[], QueryError>;
  byZone(zone: string): Result<readonly FootprintRecord[], QueryError>;
  /** Blocking records that overlap or touch the axis-aligned region. */
  byRegion(min: QueryPoint, max: QueryPoint): Result<readonly FootprintRecord[], QueryError>;
  /** Blocking records that contain the point or have it on their boundary. */
  atPoint(point: QueryPoint): Result<readonly FootprintRecord[], QueryError>;
  isHiddenAt(point: QueryPoint): Result<boolean, QueryError>;
}

export interface FootprintQueryOptions {
  readonly ops?: ShapeOps;
}

const compareIds = (a: FootprintRecord, b: FootprintRecord): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0;

const fail = <T>(error: QueryError): Result<T, QueryError> => ({ ok: false, errors: [error] });
const ok = <T>(value: T): Result<T, QueryError> => ({ ok: true, value });

function checkPoint(name: string, p: QueryPoint): QueryError | undefined {
  if (p === null || typeof p !== "object" || !Number.isFinite(p.x) || !Number.isFinite(p.z)) {
    return {
      code: name === "region" ? "invalid-region" : "invalid-point",
      argument: name,
      message: `${name} needs finite x and z coordinates`,
    };
  }
  return undefined;
}

/** Exact test of an axis-aligned box against one primitive shape. */
function boxTouchesPrimitive(box: Bounds, shape: PrimitiveShape): boolean {
  if (shape.type === "circle") {
    const nx = Math.min(Math.max(shape.cx, box.minX), box.maxX);
    const nz = Math.min(Math.max(shape.cz, box.minZ), box.maxZ);
    const dx = nx - shape.cx;
    const dz = nz - shape.cz;
    return dx * dx + dz * dz <= shape.r * shape.r;
  }
  // Work in doubled units so the box centre and half sizes stay integers.
  const S = TRIG_SCALE;
  const c = cosScaled(shape.yawDeg);
  const s = sinScaled(shape.yawDeg);
  const bx2 = box.minX + box.maxX - 2 * shape.cx;
  const bz2 = box.minZ + box.maxZ - 2 * shape.cz;
  const hx2 = box.maxX - box.minX;
  const hz2 = box.maxZ - box.minZ;
  // World axes: extent of the rotated rect on X and Z.
  const rx = shape.halfW * Math.abs(c) + shape.halfD * Math.abs(s);
  const rz = shape.halfW * Math.abs(s) + shape.halfD * Math.abs(c);
  if (Math.abs(bx2) * S > 2 * rx + hx2 * S) return false;
  if (Math.abs(bz2) * S > 2 * rz + hz2 * S) return false;
  // Rect axes.
  const px = Math.abs(bx2 * c + bz2 * s);
  const pz = Math.abs(bz2 * c - bx2 * s);
  if (px > 2 * shape.halfW * S + hx2 * Math.abs(c) + hz2 * Math.abs(s)) return false;
  if (pz > 2 * shape.halfD * S + hx2 * Math.abs(s) + hz2 * Math.abs(c)) return false;
  return true;
}

function boxTouchesShape(box: Bounds, shape: Shape): boolean {
  if (shape.type === "compound") return shape.parts.some((p) => boxTouchesPrimitive(box, p));
  return boxTouchesPrimitive(box, shape);
}

/**
 * Read-only repository over the footprints of one Layout. The arena size
 * comes from the Layout header. It only returns geometry records.
 */
export function createFootprintQuery(
  layout: Layout,
  options: FootprintQueryOptions = {},
): FootprintQuery {
  const ops = options.ops ?? defaultShapeOps;
  const { width, depth } = layout.header.arenaSize;
  const cellMm = deriveCellMm(width, depth);
  const indexOptions = {
    cellMm,
    halfWidthMm: Math.max(1, Math.ceil(width / 2)),
    halfDepthMm: Math.max(1, Math.ceil(depth / 2)),
    ops,
  };

  const blocking: FootprintRecord[] = [];
  for (const p of layout.placements) {
    if (p.footprint === undefined) continue;
    blocking.push({
      id: p.id,
      kind: p.kind,
      ...(p.zone !== undefined ? { zone: p.zone } : {}),
      role: "blocking",
      shape: p.footprint,
    });
  }
  const hiding: FootprintRecord[] = layout.hidingAreas.map((h) => ({
    id: `hide:${h.cluster}`,
    kind: "hiding",
    zone: "bush_cluster",
    role: "hiding",
    shape: h.footprint,
  }));
  blocking.sort(compareIds);
  hiding.sort(compareIds);

  const blockingIndex: SpatialIndex<FootprintRecord> = createSpatialIndex<FootprintRecord>(indexOptions);
  const hidingIndex: SpatialIndex<FootprintRecord> = createSpatialIndex<FootprintRecord>(indexOptions);
  for (const r of blocking) blockingIndex.insert(r);
  for (const r of hiding) hidingIndex.insert(r);

  const kindSet: ReadonlySet<string> = new Set<string>(KINDS);
  const zoneSet: ReadonlySet<string> = new Set<string>(ZONE_NAMES);

  const atPointIn = (index: SpatialIndex<FootprintRecord>, p: QueryPoint): FootprintRecord[] =>
    index
      .candidatesAtPoint(p.x, p.z)
      .filter((r) => ops.contains(r.shape, p.x, p.z))
      .sort(compareIds);

  return Object.freeze({
    byKind(kind: string): Result<readonly FootprintRecord[], QueryError> {
      if (kind === "hiding") return ok(hiding.slice());
      if (typeof kind !== "string" || !kindSet.has(kind)) {
        return fail({ code: "unknown-kind", argument: "kind", message: `unknown kind: ${String(kind)}` });
      }
      return ok(blocking.filter((r) => r.kind === kind));
    },
    byZone(zone: string): Result<readonly FootprintRecord[], QueryError> {
      if (typeof zone !== "string" || !zoneSet.has(zone)) {
        return fail({ code: "unknown-zone", argument: "zone", message: `unknown zone: ${String(zone)}` });
      }
      return ok(blocking.filter((r) => r.zone === zone));
    },
    byRegion(min: QueryPoint, max: QueryPoint): Result<readonly FootprintRecord[], QueryError> {
      const bad = checkPoint("min", min) ?? checkPoint("max", max);
      if (bad !== undefined) return fail({ ...bad, code: "invalid-region" });
      if (min.x > max.x || min.z > max.z) {
        return fail({
          code: "invalid-region",
          argument: "min",
          message: "region min must not be greater than max on any axis",
        });
      }
      const box: Bounds = { minX: min.x, minZ: min.z, maxX: max.x, maxZ: max.z };
      const found = blockingIndex
        .candidatesInRegion(box)
        .filter((r) => boxTouchesShape(box, r.shape))
        .sort(compareIds);
      return ok(found);
    },
    atPoint(point: QueryPoint): Result<readonly FootprintRecord[], QueryError> {
      const bad = checkPoint("point", point);
      if (bad !== undefined) return fail(bad);
      return ok(atPointIn(blockingIndex, point));
    },
    isHiddenAt(point: QueryPoint): Result<boolean, QueryError> {
      const bad = checkPoint("point", point);
      if (bad !== undefined) return fail(bad);
      return ok(atPointIn(hidingIndex, point).length > 0);
    },
  });
}
