import { shapeOps as defaultShapeOps, type Bounds, type Mm, type Shape, type ShapeOps } from "../geometry/index.js";

/** Smallest cell size the index uses, in millimetres (2 m). */
export const MIN_CELL_MM = 2000;
/** Upper limit for cells per axis. */
export const MAX_CELLS_PER_AXIS = 100;

/** Anything with an id and a shape can be indexed. */
export interface IndexedFootprint {
  readonly id: string;
  readonly shape: Shape;
}

export interface SpatialIndexOptions {
  /** Cell edge in millimetres, a positive safe integer. */
  readonly cellMm: Mm;
  /** Half of the arena width in millimetres, a positive safe integer. */
  readonly halfWidthMm: Mm;
  /** Half of the arena depth in millimetres, a positive safe integer. */
  readonly halfDepthMm: Mm;
  /** Injected shape operations, defaults to the plain-arithmetic ones. */
  readonly ops?: ShapeOps;
}

export interface SpatialIndex<T extends IndexedFootprint = IndexedFootprint> {
  readonly cellMm: Mm;
  readonly columns: number;
  readonly rows: number;
  /** Number of inserted entries. */
  readonly size: number;
  /** Add an entry. Entries outside the covered area land in the nearest edge cells. */
  insert(entry: T): void;
  /**
   * Entries whose bounding box touches the region, in insertion order.
   * A superset of the exact matches: callers run the exact shape test.
   */
  candidatesInRegion(region: Bounds): readonly T[];
  /**
   * Entries whose bounding box contains the point, in insertion order.
   * A superset of the exact matches: callers run the exact shape test.
   */
  candidatesAtPoint(x: Mm, z: Mm): readonly T[];
}

/**
 * Cell size for an arena: `max(2000, ceil(longest / 100 / 500) * 500)`.
 * It is 2000 mm for every allowed size, and keeps the cells per axis at or
 * below 100 if the maximum size is raised.
 */
export function deriveCellMm(widthMm: Mm, depthMm: Mm): Mm {
  const longest = Math.max(widthMm, depthMm);
  return Math.max(MIN_CELL_MM, Math.ceil(longest / MAX_CELLS_PER_AXIS / 500) * 500);
}

function requirePositiveInt(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
}

/** Uniform grid over footprints. All state lives in the returned object. */
export function createSpatialIndex<T extends IndexedFootprint = IndexedFootprint>(
  options: SpatialIndexOptions,
): SpatialIndex<T> {
  const { cellMm, halfWidthMm, halfDepthMm } = options;
  requirePositiveInt("cellMm", cellMm);
  requirePositiveInt("halfWidthMm", halfWidthMm);
  requirePositiveInt("halfDepthMm", halfDepthMm);
  const ops = options.ops ?? defaultShapeOps;

  const columns = Math.ceil((2 * halfWidthMm) / cellMm);
  const rows = Math.ceil((2 * halfDepthMm) / cellMm);
  if (columns > MAX_CELLS_PER_AXIS || rows > MAX_CELLS_PER_AXIS) {
    throw new RangeError(
      `cell size ${cellMm} mm gives ${columns} x ${rows} cells, more than ${MAX_CELLS_PER_AXIS} per axis`,
    );
  }

  const entries: T[] = [];
  const boxes: Bounds[] = [];
  const cells: number[][] = Array.from({ length: columns * rows }, () => []);

  const col = (x: Mm): number =>
    Math.min(columns - 1, Math.max(0, Math.floor((x + halfWidthMm) / cellMm)));
  const row = (z: Mm): number =>
    Math.min(rows - 1, Math.max(0, Math.floor((z + halfDepthMm) / cellMm)));

  function collect(region: Bounds): readonly T[] {
    const seen = new Set<number>();
    const c0 = col(region.minX);
    const c1 = col(region.maxX);
    const r0 = row(region.minZ);
    const r1 = row(region.maxZ);
    for (let r = r0; r <= r1; r += 1) {
      for (let c = c0; c <= c1; c += 1) {
        for (const i of cells[r * columns + c] ?? []) {
          const box = boxes[i];
          if (
            box !== undefined &&
            box.minX <= region.maxX &&
            box.maxX >= region.minX &&
            box.minZ <= region.maxZ &&
            box.maxZ >= region.minZ
          ) {
            seen.add(i);
          }
        }
      }
    }
    return [...seen].sort((a, b) => a - b).map((i) => entries[i] as T);
  }

  return {
    cellMm,
    columns,
    rows,
    get size(): number {
      return entries.length;
    },
    insert(entry: T): void {
      const box = ops.bounds(entry.shape);
      const index = entries.length;
      entries.push(entry);
      boxes.push(box);
      const c0 = col(box.minX);
      const c1 = col(box.maxX);
      const r0 = row(box.minZ);
      const r1 = row(box.maxZ);
      for (let r = r0; r <= r1; r += 1) {
        for (let c = c0; c <= c1; c += 1) {
          cells[r * columns + c]?.push(index);
        }
      }
    },
    candidatesInRegion(region: Bounds): readonly T[] {
      if (region.minX > region.maxX || region.minZ > region.maxZ) return [];
      return collect(region);
    },
    candidatesAtPoint(x: Mm, z: Mm): readonly T[] {
      return collect({ minX: x, minZ: z, maxX: x, maxZ: z });
    },
  };
}
