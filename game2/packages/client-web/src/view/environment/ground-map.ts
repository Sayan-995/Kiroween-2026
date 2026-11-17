import { Vector3 } from 'three';
import type { BufferGeometry, Material, Mesh, Object3D } from 'three';

/** What the scenery placer needs to know about one spot of ground. */
export interface GroundSample {
  height: number;
  /** Upward component of the surface normal, 0..1. 1 is flat. */
  normalY: number;
  /** Baked ground colour, sRGB 0..1. */
  r: number;
  g: number;
  b: number;
  /** True under buildings, roads, trunks and cliffs, where nothing should grow. */
  blocked: boolean;
  /** True within a few metres of a cliff, where loose stones belong. */
  nearRock: boolean;
  /** 0 on land, 1 in water. */
  water: number;
}

export interface TreeBase {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

export interface GroundMap {
  /** Fills `out` and returns true when the point is on the terrain. */
  sample(x: number, z: number, out: GroundSample): boolean;
  readonly treeBases: readonly TreeBase[];
  /**
   * True when the point is in water that belongs to a body at least `minWaterArea` square metres big (the sea, a lake, a river),
   * and not in a puddle or a small pond. Splashes and rings are only for those.
   */
  inLargeWater(x: number, z: number): boolean;
}

/** Water bodies smaller than this (square metres) get no splashes, rings or bullet splashes. */
/** The map's water bodies measure about 60 000, 1 800, 1 100 and then 400 square metres and less, so only the first is the sea, and the minimum is set far above the others. */
export const DEFAULT_MIN_WATER_AREA = 25000;

export interface GroundMapOptions {
  /** Smallest water body, in square metres, that counts as large water. Defaults to `DEFAULT_MIN_WATER_AREA`. */
  readonly minWaterArea?: number;
  readonly root: Object3D;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  /** Metres per cell. */
  readonly cellSize: number;
  /** RGBA bytes of the ground colour texture, or undefined to treat all ground as grass. */
  readonly colorImage: { readonly width: number; readonly height: number; readonly data: Uint8ClampedArray } | undefined;
  /** Material names whose meshes are tree trunks. */
  readonly trunkMaterials: readonly string[];
}

/** The `water` value of a sample above which a spot counts as water (see `GroundSample.water`). */
const WATER_THRESHOLD = 0.6;
const GROUND_NODE = 'Terrain_1';
const ROCK_NODE = 'Cliffs_2';
const BLOCKING_NODES: readonly string[] = ['Haven_3', 'Roads_5'];

function findNode(root: Object3D, name: string): Object3D | undefined {
  return root.getObjectByName(name);
}

function meshesUnder(node: Object3D): Mesh[] {
  const found: Mesh[] = [];
  node.traverse((child) => {
    if ((child as Mesh).isMesh === true) found.push(child as Mesh);
  });
  return found;
}

function materialName(material: Material | Material[]): string {
  return Array.isArray(material) ? (material[0]?.name ?? '') : material.name;
}

/** Calls `visit` for every triangle of a mesh, with its corners in world space and the matching texture coordinates. */
function forEachTriangle(
  mesh: Mesh,
  visit: (a: Vector3, b: Vector3, c: Vector3, uvA: readonly [number, number], uvB: readonly [number, number], uvC: readonly [number, number]) => void,
): void {
  const geometry: BufferGeometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  const index = geometry.getIndex();
  mesh.updateWorldMatrix(true, false);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const count = index === null ? position.count : index.count;
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = index === null ? i : index.getX(i);
    const ib = index === null ? i + 1 : index.getX(i + 1);
    const ic = index === null ? i + 2 : index.getX(i + 2);
    a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
    const uA: readonly [number, number] = uv === undefined ? [0, 0] : [uv.getX(ia), uv.getY(ia)];
    const uB: readonly [number, number] = uv === undefined ? [0, 0] : [uv.getX(ib), uv.getY(ib)];
    const uC: readonly [number, number] = uv === undefined ? [0, 0] : [uv.getX(ic), uv.getY(ic)];
    visit(a, b, c, uA, uB, uC);
  }
}

/** Finds each trunk as a connected group of triangles and returns where it meets the ground. */
export function findTreeBases(meshes: readonly Mesh[], minMembers = 6): TreeBase[] {
  const bases: TreeBase[] = [];
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute('position');
    const index = mesh.geometry.getIndex();
    if (index === null) continue;
    mesh.updateWorldMatrix(true, false);
    const parent = new Int32Array(position.count);
    for (let i = 0; i < parent.length; i += 1) parent[i] = i;
    const find = (v: number): number => {
      let root = v;
      while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
      let walk = v;
      while ((parent[walk] ?? walk) !== root) {
        const next = parent[walk] ?? root;
        parent[walk] = root;
        walk = next;
      }
      return root;
    };
    for (let i = 0; i + 2 < index.count; i += 3) {
      const a = find(index.getX(i));
      const b = find(index.getX(i + 1));
      const c = find(index.getX(i + 2));
      if (b !== a) parent[b] = a;
      if (c !== a) parent[c] = a;
    }
    const groups = new Map<number, number[]>();
    for (let v = 0; v < position.count; v += 1) {
      const key = find(v);
      const list = groups.get(key);
      if (list === undefined) groups.set(key, [v]);
      else list.push(v);
    }
    const point = new Vector3();
    for (const members of groups.values()) {
      if (members.length < minMembers) continue;
      let minY = Infinity;
      const world: Vector3[] = [];
      for (const v of members) {
        point.fromBufferAttribute(position, v).applyMatrix4(mesh.matrixWorld);
        world.push(point.clone());
        if (point.y < minY) minY = point.y;
      }
      let sx = 0;
      let sz = 0;
      let n = 0;
      for (const p of world) {
        if (p.y < minY + 0.6) {
          sx += p.x;
          sz += p.z;
          n += 1;
        }
      }
      if (n === 0) continue;
      const cx = sx / n;
      const cz = sz / n;
      let radius = 0;
      for (const p of world) {
        if (p.y < minY + 0.6) radius = Math.max(radius, Math.hypot(p.x - cx, p.z - cz));
      }
      bases.push({ x: cx, y: minY, z: cz, radius: Math.min(2, Math.max(0.2, radius)) });
    }
  }
  return bases;
}

/**
 * Rasterises the terrain's own triangles into a grid, so the scenery placer can ask "how high is the ground here, how steep, what colour,
 * and is something already standing on it" in constant time and without touching the physics.
 */
export function buildGroundMap(options: GroundMapOptions): GroundMap {
  const { root, bounds, cellSize, colorImage } = options;
  const cols = Math.ceil((bounds.maxX - bounds.minX) / cellSize);
  const rows = Math.ceil((bounds.maxZ - bounds.minZ) / cellSize);
  const total = cols * rows;
  const heights = new Float32Array(total).fill(Number.NaN);
  const normals = new Uint8Array(total);
  const colors = new Uint8Array(total * 3);
  const blocked = new Uint8Array(total);
  const rockSource = new Uint8Array(total);

  const cellX = (x: number): number => (x - bounds.minX) / cellSize;
  const cellZ = (z: number): number => (z - bounds.minZ) / cellSize;

  const rasterise = (
    mesh: Mesh,
    onCell: (cell: number, y: number, normalY: number, u: number, v: number) => void,
    skipSteep = false,
  ): void => {
    const ab = new Vector3();
    const ac = new Vector3();
    const normal = new Vector3();
    forEachTriangle(mesh, (a, b, c, uvA, uvB, uvC) => {
      ab.subVectors(b, a);
      ac.subVectors(c, a);
      normal.crossVectors(ab, ac).normalize();
      const normalY = Math.abs(normal.y);
      if (skipSteep && normalY < 0.2) return;
      const minX = Math.max(0, Math.floor(Math.min(cellX(a.x), cellX(b.x), cellX(c.x))));
      const maxX = Math.min(cols - 1, Math.ceil(Math.max(cellX(a.x), cellX(b.x), cellX(c.x))));
      const minZ = Math.max(0, Math.floor(Math.min(cellZ(a.z), cellZ(b.z), cellZ(c.z))));
      const maxZ = Math.min(rows - 1, Math.ceil(Math.max(cellZ(a.z), cellZ(b.z), cellZ(c.z))));
      const det = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z);
      if (Math.abs(det) < 1e-9) return;
      for (let cz = minZ; cz <= maxZ; cz += 1) {
        for (let cx = minX; cx <= maxX; cx += 1) {
          const px = bounds.minX + (cx + 0.5) * cellSize;
          const pz = bounds.minZ + (cz + 0.5) * cellSize;
          const w0 = ((b.z - c.z) * (px - c.x) + (c.x - b.x) * (pz - c.z)) / det;
          const w1 = ((c.z - a.z) * (px - c.x) + (a.x - c.x) * (pz - c.z)) / det;
          const w2 = 1 - w0 - w1;
          const eps = -0.02;
          if (w0 < eps || w1 < eps || w2 < eps) continue;
          const y = w0 * a.y + w1 * b.y + w2 * c.y;
          const u = w0 * uvA[0] + w1 * uvB[0] + w2 * uvC[0];
          const v = w0 * uvA[1] + w1 * uvB[1] + w2 * uvC[1];
          onCell(cz * cols + cx, y, normalY, u, v);
        }
      }
    });
  };

  const ground = findNode(root, GROUND_NODE);
  if (ground !== undefined) {
    for (const mesh of meshesUnder(ground)) {
      rasterise(mesh, (cell, y, normalY, u, v) => {
        heights[cell] = y;
        normals[cell] = Math.round(Math.min(1, normalY) * 255);
        if (colorImage === undefined) {
          colors[cell * 3] = 70;
          colors[cell * 3 + 1] = 110;
          colors[cell * 3 + 2] = 40;
        } else {
          const px = Math.min(colorImage.width - 1, Math.max(0, Math.floor(u * colorImage.width)));
          const py = Math.min(colorImage.height - 1, Math.max(0, Math.floor(v * colorImage.height)));
          const at = (py * colorImage.width + px) * 4;
          colors[cell * 3] = colorImage.data[at] ?? 0;
          colors[cell * 3 + 1] = colorImage.data[at + 1] ?? 0;
          colors[cell * 3 + 2] = colorImage.data[at + 2] ?? 0;
        }
      });
    }
  }

  for (const name of BLOCKING_NODES) {
    const node = findNode(root, name);
    if (node === undefined) continue;
    for (const mesh of meshesUnder(node)) {
      rasterise(mesh, (cell) => {
        blocked[cell] = 1;
      });
    }
  }
  const rock = findNode(root, ROCK_NODE);
  if (rock !== undefined) {
    for (const mesh of meshesUnder(rock)) {
      rasterise(mesh, (cell) => {
        blocked[cell] = 1;
        rockSource[cell] = 1;
      });
    }
  }

  const trunkMeshes: Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh === true && options.trunkMaterials.includes(materialName(mesh.material))) trunkMeshes.push(mesh);
  });
  const treeBases = findTreeBases(trunkMeshes, 3);
  for (const base of treeBases) {
    const reach = Math.ceil((base.radius + 0.25) / cellSize);
    const cx = Math.floor(cellX(base.x));
    const cz = Math.floor(cellZ(base.z));
    for (let dz = -reach; dz <= reach; dz += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const x = cx + dx;
        const z = cz + dz;
        if (x < 0 || z < 0 || x >= cols || z >= rows) continue;
        if (Math.hypot(dx, dz) * cellSize <= base.radius + 0.25) blocked[z * cols + x] = 1;
      }
    }
  }

  // Widen the blocked area by one cell, and the rock zone by about 3 m, with two separable passes each.
  const widen = (source: Uint8Array, reach: number): Uint8Array => {
    const pass = new Uint8Array(total);
    for (let z = 0; z < rows; z += 1) {
      for (let x = 0; x < cols; x += 1) {
        let hit = 0;
        for (let k = -reach; k <= reach && hit === 0; k += 1) {
          const xx = x + k;
          if (xx >= 0 && xx < cols && (source[z * cols + xx] ?? 0) !== 0) hit = 1;
        }
        pass[z * cols + x] = hit;
      }
    }
    const out = new Uint8Array(total);
    for (let z = 0; z < rows; z += 1) {
      for (let x = 0; x < cols; x += 1) {
        let hit = 0;
        for (let k = -reach; k <= reach && hit === 0; k += 1) {
          const zz = z + k;
          if (zz >= 0 && zz < rows && (pass[zz * cols + x] ?? 0) !== 0) hit = 1;
        }
        out[z * cols + x] = hit;
      }
    }
    return out;
  };
  const blockedWide = widen(blocked, 1);
  const rockZone = widen(rockSource, Math.max(1, Math.round(3 / cellSize)));

  // Water bodies: connected areas of water cells. Only the big ones are "large water".
  const minCells = Math.ceil((options.minWaterArea ?? DEFAULT_MIN_WATER_AREA) / (cellSize * cellSize));
  const largeWater = new Uint8Array(total);
  const isWaterCell = (cell: number): boolean => {
    if (Number.isNaN(heights[cell] ?? Number.NaN)) return false;
    const r = (colors[cell * 3] ?? 0) / 255;
    const g = (colors[cell * 3 + 1] ?? 0) / 255;
    const b = (colors[cell * 3 + 2] ?? 0) / 255;
    return (b - Math.max(r, g) + 0.02) * 8 > WATER_THRESHOLD;
  };
  const visited = new Uint8Array(total);
  const stack = new Int32Array(total);
  for (let start = 0; start < total; start += 1) {
    if (visited[start] !== 0 || !isWaterCell(start)) continue;
    let top = 0;
    let size = 0;
    stack[top++] = start;
    visited[start] = 1;
    // First pass counts the body, the second pass marks it when it is big enough.
    const members: number[] = [];
    while (top > 0) {
      const cell = stack[--top] ?? 0;
      size += 1;
      members.push(cell);
      const x = cell % cols;
      const z = Math.floor(cell / cols);
      const neighbours = [x > 0 ? cell - 1 : -1, x < cols - 1 ? cell + 1 : -1, z > 0 ? cell - cols : -1, z < rows - 1 ? cell + cols : -1];
      for (const next of neighbours) {
        if (next < 0 || visited[next] !== 0 || !isWaterCell(next)) continue;
        visited[next] = 1;
        stack[top++] = next;
      }
    }
    if (size >= minCells) for (const cell of members) largeWater[cell] = 1;
  }

  const heightAt = (cx: number, cz: number): number => {
    if (cx < 0 || cz < 0 || cx >= cols || cz >= rows) return Number.NaN;
    return heights[cz * cols + cx] ?? Number.NaN;
  };

  const sample = (x: number, z: number, out: GroundSample): boolean => {
    const fx = cellX(x) - 0.5;
    const fz = cellZ(z) - 0.5;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const nearest = Math.min(cols - 1, Math.max(0, Math.round(fx))) + Math.min(rows - 1, Math.max(0, Math.round(fz))) * cols;
    const h = heights[nearest];
    if (h === undefined || Number.isNaN(h)) return false;
    const tx = fx - ix;
    const tz = fz - iz;
    const h00 = heightAt(ix, iz);
    const h10 = heightAt(ix + 1, iz);
    const h01 = heightAt(ix, iz + 1);
    const h11 = heightAt(ix + 1, iz + 1);
    if (Number.isNaN(h00) || Number.isNaN(h10) || Number.isNaN(h01) || Number.isNaN(h11)) out.height = h;
    else out.height = h00 + (h10 - h00) * tx + (h01 - h00) * tz + (h00 - h10 - h01 + h11) * tx * tz;
    out.normalY = (normals[nearest] ?? 0) / 255;
    out.r = (colors[nearest * 3] ?? 0) / 255;
    out.g = (colors[nearest * 3 + 1] ?? 0) / 255;
    out.b = (colors[nearest * 3 + 2] ?? 0) / 255;
    out.blocked = (blockedWide[nearest] ?? 0) !== 0;
    out.nearRock = (rockZone[nearest] ?? 0) !== 0;
    out.water = Math.min(1, Math.max(0, (out.b - Math.max(out.r, out.g) + 0.02) * 8));
    return true;
  };

  const inLargeWater = (x: number, z: number): boolean => {
    const cx = Math.floor(cellX(x));
    const cz = Math.floor(cellZ(z));
    if (cx < 0 || cz < 0 || cx >= cols || cz >= rows) return false;
    return (largeWater[cz * cols + cx] ?? 0) !== 0;
  };

  return { sample, treeBases, inLargeWater };
}

/** Reads a texture image into bytes at a reduced size. Returns undefined if no canvas is available. */
export function readImageBytes(
  doc: Document,
  image: CanvasImageSource & { readonly width: number; readonly height: number },
  maxSize: number,
): { width: number; height: number; data: Uint8ClampedArray } | undefined {
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = doc.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  return { width, height, data: context.getImageData(0, 0, width, height).data };
}
