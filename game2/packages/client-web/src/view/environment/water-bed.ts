import { BufferAttribute, BufferGeometry } from 'three';
import type { GroundMap, GroundSample } from './ground-map.js';

/** The solid ground the physics uses: one triangle soup in world space (the Collision_Mesh arrays). */
export interface BedSource {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
}

export interface WaterBedOptions {
  readonly collision: BedSource;
  /** The drawn ground (its height and painted colour), to find where the water is and how deep. */
  readonly ground: GroundMap;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  /** Painted water above this height is drawn as plain ground (see the ground shader), so it needs no bed. */
  readonly maxSurfaceHeight: number;
  /**
   * With a sea plane: its height, and how far above it painted water still belongs to it. There the water above the bed
   * reaches up to the sea plane, not to the drawn ground, so a bed above sea level is dry.
   */
  readonly sea?: { readonly level: number; readonly shore: number };
}

/** A spot counts as near water above this `GroundSample.water` value; low, so the bed reaches under the faintest drawn water. */
const NEAR_WATER = 0.02;
/** Cells of the near-water grid, and how many cells it is widened by, so no drawn water is left without a bed under it. */
const CELL = 0.5;
const WIDEN_CELLS = 2;
/** Collision triangles further than this above the drawn surface, or below it by more than the deepest bed, are not bed. */
const ABOVE_SURFACE = 0.3;
const BELOW_SURFACE = 1.8;
/** Steeper triangles (cliff faces, walls) are left out: the drawn model covers them. */
const MIN_NORMAL_Y = 0.35;

/**
 * The ground under the painted water, as the physics has it: lowered into a bed by `pnpm assets:prepare` (see
 * terrain-assets water-bed.ts), so players wade in it. The drawn ground keeps the painted water as its surface, which the
 * ground shader draws see-through, and this bed is drawn under it. Each vertex carries `aDepth`, the metres of water above
 * it. Returns undefined when there is no water.
 */
export function buildWaterBedGeometry(options: WaterBedOptions): BufferGeometry | undefined {
  const { collision, ground, bounds } = options;
  const cols = Math.max(1, Math.ceil((bounds.maxX - bounds.minX) / CELL));
  const rows = Math.max(1, Math.ceil((bounds.maxZ - bounds.minZ) / CELL));
  const sample: GroundSample = { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };

  // Where drawn water is, on a grid, widened in two separable passes.
  const wet = new Uint8Array(cols * rows);
  let any = false;
  for (let cz = 0; cz < rows; cz += 1) {
    const z = bounds.minZ + (cz + 0.5) * CELL;
    for (let cx = 0; cx < cols; cx += 1) {
      const x = bounds.minX + (cx + 0.5) * CELL;
      if (ground.sample(x, z, sample) && sample.water > NEAR_WATER && sample.height <= options.maxSurfaceHeight) {
        wet[cz * cols + cx] = 1;
        any = true;
      }
    }
  }
  if (!any) return undefined;
  const pass = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      let hit = 0;
      for (let k = -WIDEN_CELLS; k <= WIDEN_CELLS && hit === 0; k += 1) {
        const x = cx + k;
        if (x >= 0 && x < cols && wet[cz * cols + x] === 1) hit = 1;
      }
      pass[cz * cols + cx] = hit;
    }
  }
  const near = new Uint8Array(cols * rows);
  for (let cz = 0; cz < rows; cz += 1) {
    for (let cx = 0; cx < cols; cx += 1) {
      let hit = 0;
      for (let k = -WIDEN_CELLS; k <= WIDEN_CELLS && hit === 0; k += 1) {
        const z = cz + k;
        if (z >= 0 && z < rows && pass[z * cols + cx] === 1) hit = 1;
      }
      near[cz * cols + cx] = hit;
    }
  }
  const nearWater = (x: number, z: number): boolean => {
    const cx = Math.floor((x - bounds.minX) / CELL);
    const cz = Math.floor((z - bounds.minZ) / CELL);
    return cx >= 0 && cz >= 0 && cx < cols && cz < rows && near[cz * cols + cx] === 1;
  };

  const p = collision.positions;
  const source = collision.indices;
  const remap = new Int32Array(p.length / 3).fill(-1);
  const kept: number[] = [];
  const triangles: number[] = [];
  const use = (index: number): number => {
    let mapped = remap[index] ?? -1;
    if (mapped < 0) {
      mapped = kept.length;
      remap[index] = mapped;
      kept.push(index);
    }
    return mapped;
  };
  for (let t = 0; t + 2 < source.length; t += 3) {
    const a = source[t] ?? 0;
    const b = source[t + 1] ?? 0;
    const c = source[t + 2] ?? 0;
    const ax = p[a * 3] ?? 0;
    const ay = p[a * 3 + 1] ?? 0;
    const az = p[a * 3 + 2] ?? 0;
    const bx = p[b * 3] ?? 0;
    const by = p[b * 3 + 1] ?? 0;
    const bz = p[b * 3 + 2] ?? 0;
    const cx = p[c * 3] ?? 0;
    const cy = p[c * 3 + 1] ?? 0;
    const cz = p[c * 3 + 2] ?? 0;
    const mx = (ax + bx + cx) / 3;
    const mz = (az + bz + cz) / 3;
    if (!nearWater(mx, mz) && !nearWater(ax, az) && !nearWater(bx, bz) && !nearWater(cx, cz)) continue;
    // Flat enough to be ground (either winding).
    const ux = bx - ax;
    const uy = by - ay;
    const uz = bz - az;
    const vx = cx - ax;
    const vy = cy - ay;
    const vz = cz - az;
    const nx = uy * vz - uz * vy;
    const ny = uz * vx - ux * vz;
    const nz = ux * vy - uy * vx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-9 || Math.abs(ny) / length < MIN_NORMAL_Y) continue;
    // Near the drawn surface: not the base slab far below, nor a roof or a bridge above.
    if (!ground.sample(mx, mz, sample)) continue;
    const below = sample.height - (ay + by + cy) / 3;
    if (below < -ABOVE_SURFACE || below > BELOW_SURFACE) continue;
    // Wound so the face points up, seen from above.
    if (ny > 0) triangles.push(use(a), use(b), use(c));
    else triangles.push(use(a), use(c), use(b));
  }
  if (triangles.length === 0) return undefined;

  const positions = new Float32Array(kept.length * 3);
  const depth = new Float32Array(kept.length);
  for (let i = 0; i < kept.length; i += 1) {
    const from = kept[i] ?? 0;
    const x = p[from * 3] ?? 0;
    const y = p[from * 3 + 1] ?? 0;
    const z = p[from * 3 + 2] ?? 0;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    if (!ground.sample(x, z, sample)) {
      depth[i] = 0;
      continue;
    }
    const sea = options.sea;
    const surface = sea !== undefined && sample.height < sea.level + sea.shore ? sea.level : sample.height;
    depth[i] = Math.max(0, surface - y);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('aDepth', new BufferAttribute(depth, 1));
  geometry.setIndex(new BufferAttribute(kept.length > 65535 ? new Uint32Array(triangles) : new Uint16Array(triangles), 1));
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return geometry;
}
