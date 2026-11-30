import { z } from 'zod';

/**
 * The terrain model has no water geometry: the sea, the rivers and the pools are blue paint on the ground mesh. The
 * collision data is built from that mesh, so without this step players walk on the water's surface. This lowers the
 * collision ground under the painted water into a bed, deepening from the shore to `maxDepth`, so players wade into
 * the water. The drawn ground is not changed: its painted water stays the surface everyone sees.
 */
export interface WaterBedConfig {
  /** Node whose meshes carry the painted water (the ground). */
  readonly node: string;
  /** The ground colour picture, relative to the terrain folder. Read by the prepare script. */
  readonly texture: string;
  /** Deepest the bed goes below the painted surface, in metres. Below the eye height, so heads stay above water. */
  readonly maxDepth: number;
  /** Distance from the shore over which the bed reaches `maxDepth`, in metres. */
  readonly shoreWidth: number;
  /** Size of the cells the water is mapped on, in metres. */
  readonly cellSize: number;
  /** Shortest triangle edge the bed is cut into, in metres. */
  readonly minEdge: number;
  /** The cut stops once the bed is within this many metres of the wanted shape. */
  readonly tolerance: number;
  /**
   * Painted water higher than this (metres, world height of the surface) gets no bed. The ground picture has blue
   * patches on the hills that the client draws as ground, not water; this keeps them solid. Without it all blue is water.
   */
  readonly maxHeight?: number | undefined;
}

export const waterBedSchema = z.strictObject({
  node: z.string().min(1),
  texture: z.string().min(1),
  maxDepth: z.number().min(0).max(1.5),
  shoreWidth: z.number().positive(),
  cellSize: z.number().min(0.1).max(4),
  minEdge: z.number().min(0.1),
  tolerance: z.number().positive(),
  maxHeight: z.number().optional(),
});

/** RGBA bytes, 4 per pixel, rows from the top. */
export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array | Uint8ClampedArray;
}

/** The ground mesh of one primitive, in world space. */
export interface GroundMesh {
  readonly positions: ArrayLike<number>;
  /** Two texture coordinates per vertex. */
  readonly uvs: ArrayLike<number>;
  readonly indices: ArrayLike<number>;
}

export interface WaterBedResult {
  readonly positions: number[];
  readonly indices: number[];
  /** Square metres of water found under this mesh. */
  readonly waterArea: number;
  /** Triangles added by cutting the mesh finer under the water. */
  readonly trianglesAdded: number;
}

/**
 * How much a picture colour looks like water, 0 to 1. The same rule as the client's ground map and the ground shader
 * use, so the bed is under exactly the water that is drawn.
 */
export function waterAmount(r: number, g: number, b: number): number {
  return Math.min(1, Math.max(0, (b / 255 - Math.max(r, g) / 255 + 0.02) * 8));
}

/** A spot counts as water above this amount (the client uses the same value). */
export const WATER_THRESHOLD = 0.6;

/** Ground whose normal points up less than this is no water, however blue (the client's ground shader fades water out by 0.86..0.96). */
export const FLAT_WATER_NORMAL_Y = 0.91;

/** How deep the bed is at a point, from a map of the painted water. */
export interface DepthMap {
  depthAt(x: number, z: number): number;
  /** True when there is no water within the box (so nothing there needs to change). */
  dryBox(minX: number, minZ: number, maxX: number, maxZ: number): boolean;
  readonly waterArea: number;
}

const smoothstep = (t: number): number => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};

/**
 * Maps the painted water of the ground mesh on a grid of cells (seen from above, the top surface wins), measures how
 * far each water cell is from the shore, and turns that into a depth.
 */
export function buildDepthMap(meshes: readonly GroundMesh[], image: RgbaImage, config: WaterBedConfig): DepthMap {
  const size = config.cellSize;
  const maxHeight = config.maxHeight ?? Infinity;
  let minX = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (const mesh of meshes) {
    for (let i = 0; i < mesh.positions.length; i += 3) {
      const x = mesh.positions[i] ?? 0;
      const zz = mesh.positions[i + 2] ?? 0;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (zz < minZ) minZ = zz;
      if (zz > maxZ) maxZ = zz;
    }
  }
  if (!Number.isFinite(minX)) return { depthAt: () => 0, dryBox: () => true, waterArea: 0 };
  // One cell of margin all round, so the shore of water at the edge of the map is still found.
  minX -= size;
  minZ -= size;
  const cols = Math.ceil((maxX - minX) / size) + 2;
  const rows = Math.ceil((maxZ - minZ) / size) + 2;
  const total = cols * rows;
  const top = new Float32Array(total).fill(-Infinity);
  const water = new Uint8Array(total);

  const colorWater = (u: number, v: number): boolean => {
    const fu = u - Math.floor(u);
    const fv = v - Math.floor(v);
    const px = Math.min(image.width - 1, Math.max(0, Math.floor(fu * image.width)));
    const py = Math.min(image.height - 1, Math.max(0, Math.floor(fv * image.height)));
    const at = (py * image.width + px) * 4;
    return waterAmount(image.data[at] ?? 0, image.data[at + 1] ?? 0, image.data[at + 2] ?? 0) > WATER_THRESHOLD;
  };

  for (const mesh of meshes) {
    const p = mesh.positions;
    const t = mesh.uvs;
    for (let k = 0; k + 2 < mesh.indices.length; k += 3) {
      const a = mesh.indices[k] ?? 0;
      const b = mesh.indices[k + 1] ?? 0;
      const c = mesh.indices[k + 2] ?? 0;
      const ax = p[a * 3] ?? 0;
      const az = p[a * 3 + 2] ?? 0;
      const bx = p[b * 3] ?? 0;
      const bz = p[b * 3 + 2] ?? 0;
      const cx = p[c * 3] ?? 0;
      const cz = p[c * 3 + 2] ?? 0;
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      // Walls seen from above cover nothing.
      if (Math.abs(det) < 1e-9) continue;
      // Water lies flat: blue paint on a slope is ground (the client draws it so too).
      const ay = p[a * 3 + 1] ?? 0;
      const ux = bx - ax;
      const uy = (p[b * 3 + 1] ?? 0) - ay;
      const uz = bz - az;
      const vx = cx - ax;
      const vy = (p[c * 3 + 1] ?? 0) - ay;
      const vz = cz - az;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const flat = Math.abs(ny) / Math.max(1e-12, Math.hypot(nx, ny, nz)) >= FLAT_WATER_NORMAL_Y;
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - minX) / size));
      const x1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx, cx) - minX) / size));
      const z0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - minZ) / size));
      const z1 = Math.min(rows - 1, Math.floor((Math.max(az, bz, cz) - minZ) / size));
      for (let gz = z0; gz <= z1; gz += 1) {
        const pz = minZ + (gz + 0.5) * size;
        for (let gx = x0; gx <= x1; gx += 1) {
          const px = minX + (gx + 0.5) * size;
          const w0 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / det;
          const w1 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / det;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const y = w0 * (p[a * 3 + 1] ?? 0) + w1 * (p[b * 3 + 1] ?? 0) + w2 * (p[c * 3 + 1] ?? 0);
          const cell = gz * cols + gx;
          if (y <= (top[cell] ?? -Infinity)) continue;
          top[cell] = y;
          const u = w0 * (t[a * 2] ?? 0) + w1 * (t[b * 2] ?? 0) + w2 * (t[c * 2] ?? 0);
          const v = w0 * (t[a * 2 + 1] ?? 0) + w1 * (t[b * 2 + 1] ?? 0) + w2 * (t[c * 2 + 1] ?? 0);
          water[cell] = flat && y <= maxHeight && colorWater(u, v) ? 1 : 0;
        }
      }
    }
  }

  // Distance from each water cell to the nearest dry cell (two chamfer passes), then depth from that distance.
  const distance = new Float32Array(total);
  let waterCells = 0;
  for (let i = 0; i < total; i += 1) {
    // Only dry ground is a shore. Outside the map there is no ground at all, so the sea stays deep up to the edge.
    const dry = water[i] !== 1 && (top[i] ?? -Infinity) > -Infinity;
    distance[i] = dry ? 0 : Infinity;
    if (water[i] === 1) waterCells += 1;
  }
  const diagonal = size * Math.SQRT2;
  const relax = (cell: number, from: number, step: number): void => {
    const through = (distance[from] ?? Infinity) + step;
    if (through < (distance[cell] ?? Infinity)) distance[cell] = through;
  };
  for (let gz = 0; gz < rows; gz += 1) {
    for (let gx = 0; gx < cols; gx += 1) {
      const cell = gz * cols + gx;
      if (water[cell] !== 1) continue;
      if (gx > 0) relax(cell, cell - 1, size);
      if (gz > 0) {
        relax(cell, cell - cols, size);
        if (gx > 0) relax(cell, cell - cols - 1, diagonal);
        if (gx < cols - 1) relax(cell, cell - cols + 1, diagonal);
      }
    }
  }
  for (let gz = rows - 1; gz >= 0; gz -= 1) {
    for (let gx = cols - 1; gx >= 0; gx -= 1) {
      const cell = gz * cols + gx;
      if (water[cell] !== 1) continue;
      if (gx < cols - 1) relax(cell, cell + 1, size);
      if (gz < rows - 1) {
        relax(cell, cell + cols, size);
        if (gx < cols - 1) relax(cell, cell + cols + 1, diagonal);
        if (gx > 0) relax(cell, cell + cols - 1, diagonal);
      }
    }
  }
  const depth = new Float32Array(total);
  for (let i = 0; i < total; i += 1) {
    if (water[i] !== 1) continue;
    // The shore lies half a cell from the centre of the first water cell.
    const fromShore = Math.max(0, (distance[i] ?? 0) - size / 2);
    depth[i] = config.maxDepth * smoothstep(fromShore / config.shoreWidth);
  }

  // Counts of wet cells (cells with depth, or next to one) for the quick "nothing to change here" test.
  const wet = new Uint32Array((cols + 1) * (rows + 1));
  for (let gz = 0; gz < rows; gz += 1) {
    let rowSum = 0;
    for (let gx = 0; gx < cols; gx += 1) {
      let near = 0;
      for (let dz = -1; dz <= 1 && near === 0; dz += 1) {
        for (let dx = -1; dx <= 1 && near === 0; dx += 1) {
          const x = gx + dx;
          const zz = gz + dz;
          if (x >= 0 && zz >= 0 && x < cols && zz < rows && (depth[zz * cols + x] ?? 0) > 0) near = 1;
        }
      }
      rowSum += near;
      wet[(gz + 1) * (cols + 1) + gx + 1] = (wet[gz * (cols + 1) + gx + 1] ?? 0) + rowSum;
    }
  }

  const depthOfCell = (gx: number, gz: number): number => {
    if (gx < 0 || gz < 0 || gx >= cols || gz >= rows) return 0;
    return depth[gz * cols + gx] ?? 0;
  };

  return {
    waterArea: waterCells * size * size,
    depthAt(x, zz) {
      // Bilinear between cell centres.
      const fx = (x - minX) / size - 0.5;
      const fz = (zz - minZ) / size - 0.5;
      const ix = Math.floor(fx);
      const iz = Math.floor(fz);
      const tx = fx - ix;
      const tz = fz - iz;
      const d00 = depthOfCell(ix, iz);
      const d10 = depthOfCell(ix + 1, iz);
      const d01 = depthOfCell(ix, iz + 1);
      const d11 = depthOfCell(ix + 1, iz + 1);
      return d00 * (1 - tx) * (1 - tz) + d10 * tx * (1 - tz) + d01 * (1 - tx) * tz + d11 * tx * tz;
    },
    dryBox(bx0, bz0, bx1, bz1) {
      const x0 = Math.max(0, Math.floor((bx0 - minX) / size) - 1);
      const z0 = Math.max(0, Math.floor((bz0 - minZ) / size) - 1);
      const x1 = Math.min(cols - 1, Math.floor((bx1 - minX) / size) + 1);
      const z1 = Math.min(rows - 1, Math.floor((bz1 - minZ) / size) + 1);
      if (x1 < x0 || z1 < z0) return true;
      const w = cols + 1;
      const sum = (wet[(z1 + 1) * w + x1 + 1] ?? 0) - (wet[z0 * w + x1 + 1] ?? 0) - (wet[(z1 + 1) * w + x0] ?? 0) + (wet[z0 * w + x0] ?? 0);
      return sum === 0;
    },
  };
}

/** Upper bound on the rounds of cutting, whatever the settings. */
const MAX_ROUNDS = 24;

/**
 * Cuts the triangles under the water finer where the bed's shape needs it (by bisecting their longest edges, shared
 * edges cut the same way on both sides, so the surface stays closed), then lowers every vertex by the depth there.
 */
export function carveWaterBed(mesh: GroundMesh, depths: DepthMap, config: WaterBedConfig): WaterBedResult {
  // Vertices at the same place are merged first. The model repeats a vertex where its picture coordinates jump (a
  // seam); left apart, the two sides of a seam would be cut differently and the bed would get cracks along it.
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const welded = new Map<string, number>();
  const remap: number[] = [];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    const x = mesh.positions[i] ?? 0;
    const y = mesh.positions[i + 1] ?? 0;
    const zz = mesh.positions[i + 2] ?? 0;
    const key = `${x},${y},${zz}`;
    let index = welded.get(key);
    if (index === undefined) {
      index = xs.length;
      welded.set(key, index);
      xs.push(x);
      ys.push(y);
      zs.push(zz);
    }
    remap.push(index);
  }
  let triangles: number[] = [];
  for (let k = 0; k + 2 < mesh.indices.length; k += 3) {
    const a = remap[mesh.indices[k] ?? 0] ?? 0;
    const b = remap[mesh.indices[k + 1] ?? 0] ?? 0;
    const c = remap[mesh.indices[k + 2] ?? 0] ?? 0;
    // A triangle that the merge folds to a line or a point has no area to stand on.
    if (a !== b && b !== c && c !== a) triangles.push(a, b, c);
  }
  const startTriangles = mesh.indices.length / 3;
  const KEY = 4_194_304;
  const keyOf = (a: number, b: number): number => (a < b ? a * KEY + b : b * KEY + a);
  const lengthSq = (a: number, b: number): number => {
    const dx = (xs[a] ?? 0) - (xs[b] ?? 0);
    const dy = (ys[a] ?? 0) - (ys[b] ?? 0);
    const dz = (zs[a] ?? 0) - (zs[b] ?? 0);
    return dx * dx + dy * dy + dz * dz;
  };
  /** The longest edge of a triangle as [from, to]; ties are broken by the edge key, so every round picks the same one. */
  const longestEdge = (a: number, b: number, c: number): [number, number] => {
    const edges: [number, number][] = [
      [a, b],
      [b, c],
      [c, a],
    ];
    let best = edges[0] ?? [a, b];
    let bestLength = -1;
    let bestKey = -1;
    for (const edge of edges) {
      const length = lengthSq(edge[0], edge[1]);
      const key = keyOf(edge[0], edge[1]);
      if (length > bestLength + 1e-12 || (Math.abs(length - bestLength) <= 1e-12 && key > bestKey)) {
        best = edge;
        bestLength = length;
        bestKey = key;
      }
    }
    return best;
  };
  const minEdgeSq = config.minEdge * config.minEdge;

  /** True when the bed over this triangle is not flat enough to be one triangle. */
  const needsCut = (a: number, b: number, c: number): boolean => {
    const [e0, e1] = longestEdge(a, b, c);
    if (lengthSq(e0, e1) <= minEdgeSq) return false;
    const ax = xs[a] ?? 0;
    const az = zs[a] ?? 0;
    const bx = xs[b] ?? 0;
    const bz = zs[b] ?? 0;
    const cx = xs[c] ?? 0;
    const cz = zs[c] ?? 0;
    if (depths.dryBox(Math.min(ax, bx, cx), Math.min(az, bz, cz), Math.max(ax, bx, cx), Math.max(az, bz, cz))) return false;
    const da = depths.depthAt(ax, az);
    const db = depths.depthAt(bx, bz);
    const dc = depths.depthAt(cx, cz);
    const span = Math.max(Math.hypot(ax - bx, az - bz), Math.hypot(bx - cx, bz - cz), Math.hypot(cx - ax, cz - az));
    const steps = Math.max(2, Math.ceil(span / config.cellSize));
    for (let i = 0; i <= steps; i += 1) {
      for (let j = 0; i + j <= steps; j += 1) {
        const wa = i / steps;
        const wb = j / steps;
        const wc = 1 - wa - wb;
        const planar = wa * da + wb * db + wc * dc;
        const actual = depths.depthAt(wa * ax + wb * bx + wc * cx, wa * az + wb * bz + wc * cz);
        if (Math.abs(actual - planar) > config.tolerance) return true;
      }
    }
    return false;
  };

  for (let round = 0; round < MAX_ROUNDS; round += 1) {
    const count = triangles.length / 3;
    const marked = new Set<number>();
    const edgeTriangles = new Map<number, number[]>();
    for (let t = 0; t < count; t += 1) {
      const a = triangles[t * 3] ?? 0;
      const b = triangles[t * 3 + 1] ?? 0;
      const c = triangles[t * 3 + 2] ?? 0;
      for (const key of [keyOf(a, b), keyOf(b, c), keyOf(c, a)]) {
        const list = edgeTriangles.get(key);
        if (list === undefined) edgeTriangles.set(key, [t]);
        else list.push(t);
      }
      if (needsCut(a, b, c)) {
        const [e0, e1] = longestEdge(a, b, c);
        marked.add(keyOf(e0, e1));
      }
    }
    if (marked.size === 0) break;
    // Closure: a triangle with any cut edge also cuts its longest edge, so it can be split cleanly.
    const queue: number[] = [];
    for (const key of marked) for (const t of edgeTriangles.get(key) ?? []) queue.push(t);
    while (queue.length > 0) {
      const t = queue.pop() ?? 0;
      const a = triangles[t * 3] ?? 0;
      const b = triangles[t * 3 + 1] ?? 0;
      const c = triangles[t * 3 + 2] ?? 0;
      const [e0, e1] = longestEdge(a, b, c);
      const key = keyOf(e0, e1);
      if (marked.has(key)) continue;
      marked.add(key);
      for (const other of edgeTriangles.get(key) ?? []) queue.push(other);
    }
    const midpoints = new Map<number, number>();
    const midpointOf = (a: number, b: number): number => {
      const key = keyOf(a, b);
      const found = midpoints.get(key);
      if (found !== undefined) return found;
      const index = xs.length;
      xs.push(((xs[a] ?? 0) + (xs[b] ?? 0)) / 2);
      ys.push(((ys[a] ?? 0) + (ys[b] ?? 0)) / 2);
      zs.push(((zs[a] ?? 0) + (zs[b] ?? 0)) / 2);
      midpoints.set(key, index);
      return index;
    };
    const next: number[] = [];
    /** Splits a triangle on its cut edges, longest first, keeping the winding. */
    const split = (a: number, b: number, c: number): void => {
      const corners = [a, b, c];
      let pick = -1;
      let pickLength = -1;
      for (let i = 0; i < 3; i += 1) {
        const from = corners[i] ?? 0;
        const to = corners[(i + 1) % 3] ?? 0;
        if (!marked.has(keyOf(from, to))) continue;
        const length = lengthSq(from, to);
        if (length > pickLength) {
          pick = i;
          pickLength = length;
        }
      }
      if (pick < 0) {
        next.push(a, b, c);
        return;
      }
      const p = corners[pick] ?? 0;
      const q = corners[(pick + 1) % 3] ?? 0;
      const r = corners[(pick + 2) % 3] ?? 0;
      const m = midpointOf(p, q);
      split(p, m, r);
      split(m, q, r);
    };
    for (let t = 0; t < count; t += 1) split(triangles[t * 3] ?? 0, triangles[t * 3 + 1] ?? 0, triangles[t * 3 + 2] ?? 0);
    triangles = next;
  }

  const positions: number[] = new Array<number>(xs.length * 3);
  for (let i = 0; i < xs.length; i += 1) {
    const x = xs[i] ?? 0;
    const zz = zs[i] ?? 0;
    positions[i * 3] = Math.fround(x);
    positions[i * 3 + 1] = Math.fround((ys[i] ?? 0) - depths.depthAt(x, zz));
    positions[i * 3 + 2] = Math.fround(zz);
  }
  return { positions, indices: triangles, waterArea: depths.waterArea, trianglesAdded: triangles.length / 3 - startTriangles };
}
