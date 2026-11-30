/**
 * Groups things (trees, stumps) into square map cells so the per-frame work is one test per cell, not one per tree.
 * Pure data and arithmetic: no three.js types, so it can be tested alone.
 */

/** Result of `classifyCell` when no item of the cell can be drawn. */
export const CELL_SKIP = -1;
/** Result of `classifyCell` when some items of the cell may be drawn and others not, so each item has to be tested. */
export const CELL_MIXED = -2;

export interface CellIndexInput {
  /** x, y, z of each item's sphere centre. */
  readonly centres: Float32Array;
  readonly radii: Float32Array;
  /** Shape number of each item, or -1 for an item that is not part of this index. */
  readonly shapes: Int16Array;
  readonly shapeCount: number;
  /** Side of a cell in metres. */
  readonly cellSize: number;
}

export interface CellIndex {
  readonly cellCount: number;
  readonly shapeCount: number;
  /** Item numbers sorted by cell, then by shape. A run for one cell and shape is contiguous. */
  readonly order: Uint32Array;
  /** `starts[cell * shapeCount + shape]` is where that run begins in `order`; the next entry is where it ends. Length is `cellCount * shapeCount + 1`. */
  readonly starts: Uint32Array;
  /** Per cell: min x, max x, min z, max z of the item centres (for the distance test). */
  readonly centreBox: Float32Array;
  /** Per cell: min x, y, z and max x, y, z of the item spheres (for the view test). */
  readonly sphereBox: Float32Array;
}

/** Sorts the items into cells of `cellSize` metres and measures each cell. Cells with no item are left out. */
export function buildCellIndex(input: CellIndexInput): CellIndex {
  const { centres, radii, shapes, shapeCount, cellSize } = input;
  const items: number[] = [];
  for (let i = 0; i < shapes.length; i += 1) if ((shapes[i] ?? -1) >= 0) items.push(i);
  const cellKey = (i: number): string => `${Math.floor((centres[i * 3] ?? 0) / cellSize)},${Math.floor((centres[i * 3 + 2] ?? 0) / cellSize)}`;
  const cellNumbers = new Map<string, number>();
  const cellOf = new Int32Array(shapes.length).fill(-1);
  for (const i of items) {
    const key = cellKey(i);
    let cell = cellNumbers.get(key);
    if (cell === undefined) {
      cell = cellNumbers.size;
      cellNumbers.set(key, cell);
    }
    cellOf[i] = cell;
  }
  const cellCount = cellNumbers.size;
  // Cells are numbered in order of first appearance; the sort keeps the item number last, so the result does not depend on engine sort details.
  items.sort((a, b) => (cellOf[a] ?? 0) - (cellOf[b] ?? 0) || (shapes[a] ?? 0) - (shapes[b] ?? 0) || a - b);
  const order = Uint32Array.from(items);
  const starts = new Uint32Array(cellCount * shapeCount + 1);
  const counts = new Uint32Array(cellCount * shapeCount);
  for (const i of items) {
    const run = (cellOf[i] ?? 0) * shapeCount + (shapes[i] ?? 0);
    counts[run] = (counts[run] ?? 0) + 1;
  }
  for (let k = 0; k < counts.length; k += 1) starts[k + 1] = (starts[k] ?? 0) + (counts[k] ?? 0);

  const centreBox = new Float32Array(cellCount * 4);
  const sphereBox = new Float32Array(cellCount * 6);
  for (let c = 0; c < cellCount; c += 1) {
    centreBox.set([Infinity, -Infinity, Infinity, -Infinity], c * 4);
    sphereBox.set([Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity], c * 6);
  }
  for (const i of items) {
    const c = cellOf[i] ?? 0;
    const x = centres[i * 3] ?? 0;
    const y = centres[i * 3 + 1] ?? 0;
    const z = centres[i * 3 + 2] ?? 0;
    const r = radii[i] ?? 0;
    centreBox[c * 4] = Math.min(centreBox[c * 4] ?? x, x);
    centreBox[c * 4 + 1] = Math.max(centreBox[c * 4 + 1] ?? x, x);
    centreBox[c * 4 + 2] = Math.min(centreBox[c * 4 + 2] ?? z, z);
    centreBox[c * 4 + 3] = Math.max(centreBox[c * 4 + 3] ?? z, z);
    sphereBox[c * 6] = Math.min(sphereBox[c * 6] ?? 0, x - r);
    sphereBox[c * 6 + 1] = Math.min(sphereBox[c * 6 + 1] ?? 0, y - r);
    sphereBox[c * 6 + 2] = Math.min(sphereBox[c * 6 + 2] ?? 0, z - r);
    sphereBox[c * 6 + 3] = Math.max(sphereBox[c * 6 + 3] ?? 0, x + r);
    sphereBox[c * 6 + 4] = Math.max(sphereBox[c * 6 + 4] ?? 0, y + r);
    sphereBox[c * 6 + 5] = Math.max(sphereBox[c * 6 + 5] ?? 0, z + r);
  }
  return { cellCount, shapeCount, order, starts, centreBox, sphereBox };
}

/** Copies `size` numbers per item from `source` into the order given by `order`, so a run of items is one contiguous range. */
export function gather(source: Float32Array, order: Uint32Array, size: number): Float32Array {
  const result = new Float32Array(order.length * size);
  for (let k = 0; k < order.length; k += 1) {
    const from = (order[k] ?? 0) * size;
    for (let j = 0; j < size; j += 1) result[k * size + j] = source[from + j] ?? 0;
  }
  return result;
}

/** A view volume given as planes, each with an inward normal and a constant, the way three.js stores them. */
export interface ViewPlanes {
  readonly planes: readonly { readonly normal: { readonly x: number; readonly y: number; readonly z: number }; readonly constant: number }[];
}

export type BoxView = 'outside' | 'inside' | 'partly';

/** Where an axis-aligned box lies against the view planes. `outside` is exact for each single plane; `inside` means every corner is inside every plane. */
export function boxAgainstView(view: ViewPlanes, box: Float32Array, from: number): BoxView {
  const minX = box[from] ?? 0;
  const minY = box[from + 1] ?? 0;
  const minZ = box[from + 2] ?? 0;
  const maxX = box[from + 3] ?? 0;
  const maxY = box[from + 4] ?? 0;
  const maxZ = box[from + 5] ?? 0;
  let inside = true;
  for (const { normal, constant } of view.planes) {
    // The corner furthest along the normal decides "outside"; the corner least along it decides "inside".
    const far = normal.x * (normal.x > 0 ? maxX : minX) + normal.y * (normal.y > 0 ? maxY : minY) + normal.z * (normal.z > 0 ? maxZ : minZ) + constant;
    if (far < 0) return 'outside';
    const near = normal.x * (normal.x > 0 ? minX : maxX) + normal.y * (normal.y > 0 ? minY : maxY) + normal.z * (normal.z > 0 ? minZ : maxZ) + constant;
    if (near < 0) inside = false;
  }
  return inside ? 'inside' : 'partly';
}

/**
 * The area of the sun's shadow map as seen from above the light: a square of side `2 * half` on the plane through (`cx`, `cy`, `cz`)
 * spanned by the unit vectors `r` (right) and `u` (up). The light looks along the plane's normal, so anything at any distance along
 * that normal that projects into the square can land in the map. Flat numbers so a box can be refreshed every frame without allocation.
 */
export interface ShadowBox {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly rx: number;
  readonly ry: number;
  readonly rz: number;
  readonly ux: number;
  readonly uy: number;
  readonly uz: number;
  readonly half: number;
}

/** Where an axis-aligned box lies against the shadow area. `outside` is exact for each single axis; `inside` means every corner is inside. */
export function boxAgainstShadow(shadow: ShadowBox, box: Float32Array, from: number): BoxView {
  const hx = ((box[from + 3] ?? 0) - (box[from] ?? 0)) / 2;
  const hy = ((box[from + 4] ?? 0) - (box[from + 1] ?? 0)) / 2;
  const hz = ((box[from + 5] ?? 0) - (box[from + 2] ?? 0)) / 2;
  const dx = ((box[from] ?? 0) + hx) - shadow.cx;
  const dy = ((box[from + 1] ?? 0) + hy) - shadow.cy;
  const dz = ((box[from + 2] ?? 0) + hz) - shadow.cz;
  const along = (ax: number, ay: number, az: number): number => Math.abs(dx * ax + dy * ay + dz * az);
  const reach = (ax: number, ay: number, az: number): number => Math.abs(ax) * hx + Math.abs(ay) * hy + Math.abs(az) * hz;
  const r = along(shadow.rx, shadow.ry, shadow.rz);
  const u = along(shadow.ux, shadow.uy, shadow.uz);
  const rr = reach(shadow.rx, shadow.ry, shadow.rz);
  const ur = reach(shadow.ux, shadow.uy, shadow.uz);
  if (r - rr > shadow.half || u - ur > shadow.half) return 'outside';
  return r + rr <= shadow.half && u + ur <= shadow.half ? 'inside' : 'partly';
}

/** True when a sphere touches the shadow area. */
export function sphereInShadow(shadow: ShadowBox, x: number, y: number, z: number, radius: number): boolean {
  const dx = x - shadow.cx;
  const dy = y - shadow.cy;
  const dz = z - shadow.cz;
  const limit = shadow.half + radius;
  return Math.abs(dx * shadow.rx + dy * shadow.ry + dz * shadow.rz) <= limit && Math.abs(dx * shadow.ux + dy * shadow.uy + dz * shadow.uz) <= limit;
}

export interface CellLimits {
  /**
   * Squared distances, rising. An item is in band `k` when its squared horizontal distance is below `bands[k]` and not below `bands[k - 1]`.
   * Past the last one it is not drawn; exactly at the last one it still is.
   */
  readonly bands: readonly number[];
  /**
   * Items closer than this (squared) are drawn even when outside the view, so their shadows still fall in view.
   * With a shadow area given, only items that touch the area are kept this way.
   */
  readonly keep2: number;
  /** Half-width in metres of the zone around each inner band edge where two levels are drawn and fade into each other. 0 or missing: hard edges. */
  readonly fadeHalf?: number;
}

/** Which level or levels an item at a distance is drawn in. */
export interface BandBlend {
  /** The band the item is drawn in, or -1 when it is past the last band. */
  band: number;
  /** A second band the item is drawn in at the same time, or -1. Always `band + 1`. */
  next: number;
  /** Share of the pixels that `band` keeps when `next` is set. The rest belong to `next`. 1 otherwise. */
  keep: number;
}

/**
 * Finds the level or levels for an item at `distance` metres. Within `half` metres of an inner band edge the two neighbouring bands
 * are both returned, with `keep` going from 1 to 0 across the zone. The outer edge (the last band) is a hard edge.
 */
export function blendBands(bands: readonly number[], half: number, distance: number, out: BandBlend): BandBlend {
  const band = bandOf(bands, distance * distance);
  out.band = band;
  out.next = -1;
  out.keep = 1;
  if (band < 0 || half <= 0) return out;
  const last = bands.length - 1;
  if (band < last) {
    const edge = Math.sqrt(bands[band] ?? 0);
    if (distance > edge - half) {
      out.next = band + 1;
      out.keep = 1 - (distance - (edge - half)) / (2 * half);
      return out;
    }
  }
  if (band > 0) {
    const edge = Math.sqrt(bands[band - 1] ?? 0);
    if (distance < edge + half) {
      out.band = band - 1;
      out.next = band;
      out.keep = 1 - (distance - (edge - half)) / (2 * half);
    }
  }
  return out;
}

/**
 * Decides a whole cell at once. Gives the band number when every item of the cell is drawn in that one band, `CELL_SKIP` when none is drawn,
 * and `CELL_MIXED` when the items have to be tested one by one.
 */
export function classifyCell(
  index: CellIndex,
  cell: number,
  cameraX: number,
  cameraZ: number,
  view: ViewPlanes,
  limits: CellLimits,
  shadow?: ShadowBox,
): number {
  const { bands, keep2 } = limits;
  const last = bands.length - 1;
  const x0 = index.centreBox[cell * 4] ?? 0;
  const x1 = index.centreBox[cell * 4 + 1] ?? 0;
  const z0 = index.centreBox[cell * 4 + 2] ?? 0;
  const z1 = index.centreBox[cell * 4 + 3] ?? 0;
  const nearX = Math.max(x0 - cameraX, 0, cameraX - x1);
  const nearZ = Math.max(z0 - cameraZ, 0, cameraZ - z1);
  const farX = Math.max(Math.abs(x0 - cameraX), Math.abs(x1 - cameraX));
  const farZ = Math.max(Math.abs(z0 - cameraZ), Math.abs(z1 - cameraZ));
  const min2 = nearX * nearX + nearZ * nearZ;
  const max2 = farX * farX + farZ * farZ;
  if (min2 > (bands[last] ?? 0)) return CELL_SKIP;

  // A cell that comes within the fade zone of a band edge is mixed: its items may be drawn in two levels.
  const half = limits.fadeHalf ?? 0;
  let lowest = bandOf(bands, min2);
  let highest = bandOf(bands, max2);
  if (half > 0) {
    const low = Math.max(0, Math.sqrt(min2) - half);
    lowest = bandOf(bands, low * low);
    if (highest >= 0) {
      const high = Math.sqrt(max2) + half;
      const raised = bandOf(bands, high * high);
      // Past the last edge there is no fade, so only the inner edges count.
      highest = raised < 0 ? last : raised;
    }
  }
  // Outside the view, an item is only kept when it is close and, if a shadow area is known, inside it.
  const area = shadow === undefined || min2 > keep2 ? 'inside' : boxAgainstShadow(shadow, index.sphereBox, cell * 6);
  const keptAll = max2 <= keep2 && area === 'inside';
  const keptNone = min2 > keep2 || area === 'outside';
  const view3 = keptAll ? 'inside' : boxAgainstView(view, index.sphereBox, cell * 6);
  if (view3 === 'outside' && keptNone) return CELL_SKIP;
  if (view3 === 'partly' || view3 === 'outside' || lowest !== highest || highest < 0) return CELL_MIXED;
  return highest;
}

/** The band a squared distance falls in, or -1 past the last one. */
export function bandOf(bands: readonly number[], d2: number): number {
  const last = bands.length - 1;
  if (d2 > (bands[last] ?? 0)) return -1;
  for (let k = 0; k < last; k += 1) if (d2 < (bands[k] ?? 0)) return k;
  return last;
}

export interface ViewPose {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Unit vector the camera looks along. */
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  /** Anything else that changes the view volume, such as the projection's first and second diagonal terms. */
  readonly lens: number;
}

/** True when the camera is close enough to the last one that the drawn set would barely differ. */
export function sameView(previous: ViewPose | undefined, current: ViewPose, moveMeters: number, turnCos: number): boolean {
  if (previous === undefined) return false;
  if (previous.lens !== current.lens) return false;
  const dx = current.x - previous.x;
  const dy = current.y - previous.y;
  const dz = current.z - previous.z;
  if (dx * dx + dy * dy + dz * dz >= moveMeters * moveMeters) return false;
  return previous.dx * current.dx + previous.dy * current.dy + previous.dz * current.dz >= turnCos;
}
