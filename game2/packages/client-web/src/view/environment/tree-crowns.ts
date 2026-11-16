import { Float32BufferAttribute, Vector3 } from 'three';
import type { Material, Mesh, Object3D } from 'three';
import { findTreeBases } from './ground-map.js';
import type { TreeBase } from './ground-map.js';
import { labelVertices } from './mesh-components.js';
import { createRng, mixSeed } from './rng.js';

/** A leaf material and the trunk material of the same kind of tree. */
export interface TreeKind {
  readonly leaf: string;
  readonly trunk: string;
}

/** Where the trees are, for painting the forest floor and thinning the grass under them. */
export interface TreeLayout {
  readonly trunks: readonly TreeBase[];
  /** Every tree with the height its crown reaches above the ground, in metres. */
  readonly sites: readonly TreeSite[];
  /** Centre and rough radius of each leaf card, on the ground plane. */
  readonly canopy: readonly { readonly x: number; readonly z: number; readonly radius: number }[];
}

export interface TreeSite extends TreeBase {
  /** Height of the crown top above the trunk root. */
  readonly height: number;
}

const DEFAULT_TREE_HEIGHT = 9;
const GRID_CELL = 8;
const REACH = 14;
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

function materialName(material: Material | Material[]): string {
  return Array.isArray(material) ? (material[0]?.name ?? '') : material.name;
}

function meshesWithMaterial(root: Object3D, name: string): Mesh[] {
  const found: Mesh[] = [];
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh === true && materialName(mesh.material) === name) found.push(mesh);
  });
  return found;
}

/**
 * The model draws a whole tree as one thin trunk and a few big leaf cards. To make a crown read as a soft round
 * mass, every leaf card is matched to its trunk, then given normals that point away from the middle of the crown,
 * a darker shade low and inside the crown, and a slight colour of its own for that tree.
 */
function shadeLeafMesh(
  mesh: Mesh,
  bases: readonly TreeBase[],
  kindIndex: number,
  seed: number,
  tops: Map<number, number>,
): { x: number; z: number; radius: number }[] {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const count = position.count;
  mesh.updateWorldMatrix(true, false);
  const world = mesh.matrixWorld;
  const inverse = world.clone().invert();

  const grid = new Map<string, number[]>();
  bases.forEach((base, i) => {
    const key = `${Math.floor(base.x / GRID_CELL)},${Math.floor(base.z / GRID_CELL)}`;
    const list = grid.get(key);
    if (list === undefined) grid.set(key, [i]);
    else list.push(i);
  });
  const nearestBase = (x: number, z: number): number => {
    const cx = Math.floor(x / GRID_CELL);
    const cz = Math.floor(z / GRID_CELL);
    let best = -1;
    let bestDistance = REACH;
    for (let dz = -2; dz <= 2; dz += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        for (const i of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          const base = bases[i];
          if (base === undefined) continue;
          const d = Math.hypot(base.x - x, base.z - z);
          if (d < bestDistance) {
            bestDistance = d;
            best = i;
          }
        }
      }
    }
    return best;
  };

  const labels = labelVertices(geometry);
  const wx = new Float32Array(count);
  const wy = new Float32Array(count);
  const wz = new Float32Array(count);
  const point = new Vector3();
  const sums = new Map<number, { x: number; z: number; n: number; minX: number; maxX: number; minZ: number; maxZ: number }>();
  for (let v = 0; v < count; v += 1) {
    point.fromBufferAttribute(position, v).applyMatrix4(world);
    wx[v] = point.x;
    wy[v] = point.y;
    wz[v] = point.z;
    const label = labels[v] ?? v;
    const entry = sums.get(label);
    if (entry === undefined) sums.set(label, { x: point.x, z: point.z, n: 1, minX: point.x, maxX: point.x, minZ: point.z, maxZ: point.z });
    else {
      entry.x += point.x;
      entry.z += point.z;
      entry.n += 1;
      entry.minX = Math.min(entry.minX, point.x);
      entry.maxX = Math.max(entry.maxX, point.x);
      entry.minZ = Math.min(entry.minZ, point.z);
      entry.maxZ = Math.max(entry.maxZ, point.z);
    }
  }

  const treeOfLabel = new Map<number, number>();
  const canopy: { x: number; z: number; radius: number }[] = [];
  for (const [label, entry] of sums) {
    const cx = entry.x / entry.n;
    const cz = entry.z / entry.n;
    treeOfLabel.set(label, nearestBase(cx, cz));
    canopy.push({ x: cx, z: cz, radius: Math.max(1.6, Math.max(entry.maxX - entry.minX, entry.maxZ - entry.minZ) * 0.5) });
  }

  const crowns = new Map<number, { bottom: number; top: number; reach: number }>();
  for (let v = 0; v < count; v += 1) {
    const tree = treeOfLabel.get(labels[v] ?? v) ?? -1;
    const base = bases[tree];
    if (tree < 0 || base === undefined) continue;
    const y = wy[v] ?? 0;
    const reach = Math.hypot((wx[v] ?? 0) - base.x, (wz[v] ?? 0) - base.z);
    const crown = crowns.get(tree);
    if (crown === undefined) crowns.set(tree, { bottom: y, top: y, reach });
    else {
      crown.bottom = Math.min(crown.bottom, y);
      crown.top = Math.max(crown.top, y);
      crown.reach = Math.max(crown.reach, reach);
    }
  }

  for (const [tree, crown] of crowns) tops.set(tree, Math.max(tops.get(tree) ?? 0, crown.top));

  const tints = new Map<number, readonly [number, number, number]>();
  const tintOf = (tree: number): readonly [number, number, number] => {
    const known = tints.get(tree);
    if (known !== undefined) return known;
    const rng = createRng(mixSeed(seed, tree, 90 + kindIndex));
    const warmth = rng.range(-1, 1) + (rng.next() < 0.07 ? 1.2 : 0);
    const brightness = rng.range(0.88, 1.1);
    const made: readonly [number, number, number] = [brightness * (1 + 0.1 * warmth), brightness * (1 + 0.03 * warmth), brightness * (1 - 0.12 * warmth)];
    tints.set(tree, made);
    return made;
  };

  const normals = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const original = geometry.getAttribute('normal');
  const centre = new Vector3();
  const normal = new Vector3();
  for (let v = 0; v < count; v += 1) {
    const tree = treeOfLabel.get(labels[v] ?? v) ?? -1;
    const base = bases[tree];
    const crown = crowns.get(tree);
    if (tree < 0 || base === undefined || crown === undefined) {
      colors[v * 3] = 1;
      colors[v * 3 + 1] = 1;
      colors[v * 3 + 2] = 1;
      normals[v * 3] = original?.getX(v) ?? 0;
      normals[v * 3 + 1] = original?.getY(v) ?? 1;
      normals[v * 3 + 2] = original?.getZ(v) ?? 0;
      continue;
    }
    const span = Math.max(0.5, crown.top - crown.bottom);
    centre.set(base.x, crown.bottom + 0.45 * span, base.z);
    point.set(wx[v] ?? 0, wy[v] ?? 0, wz[v] ?? 0);
    normal.copy(point).sub(centre).normalize();
    normal.y += 0.35;
    normal.normalize().transformDirection(inverse);
    normals[v * 3] = normal.x;
    normals[v * 3 + 1] = normal.y;
    normals[v * 3 + 2] = normal.z;

    const height = clamp01((point.y - crown.bottom) / span);
    const outer = clamp01(Math.hypot(point.x - base.x, point.z - base.z) / Math.max(0.5, crown.reach));
    const shade = (0.5 + 0.5 * Math.pow(height, 0.75)) * (0.82 + 0.3 * outer);
    const tint = tintOf(tree);
    colors[v * 3] = shade * tint[0];
    colors[v * 3 + 1] = shade * tint[1];
    colors[v * 3 + 2] = shade * tint[2];
  }
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return canopy;
}

/** Gives meshes that share a leaf material but are not part of the forest a plain white colour, so they are not drawn black. */
function ensureWhiteColors(mesh: Mesh): void {
  const geometry = mesh.geometry;
  if (geometry.getAttribute('color') !== undefined) return;
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('color', new Float32BufferAttribute(new Float32Array(count * 3).fill(1), 3));
}

/**
 * The trunks are thin prisms with flat faces. Give them round shading, and record for every vertex how far
 * above the root it is, so the shader can darken and moss the base.
 */
function shadeTrunkMesh(mesh: Mesh): void {
  const geometry = mesh.geometry;
  const position = geometry.getAttribute('position');
  const count = position.count;
  mesh.updateWorldMatrix(true, false);
  const world = mesh.matrixWorld;
  const inverse = world.clone().invert();
  const labels = labelVertices(geometry);
  const point = new Vector3();
  const pieces = new Map<number, { x: number; z: number; n: number; minY: number }>();
  for (let v = 0; v < count; v += 1) {
    point.fromBufferAttribute(position, v).applyMatrix4(world);
    const label = labels[v] ?? v;
    const piece = pieces.get(label);
    if (piece === undefined) pieces.set(label, { x: point.x, z: point.z, n: 1, minY: point.y });
    else {
      piece.x += point.x;
      piece.z += point.z;
      piece.n += 1;
      piece.minY = Math.min(piece.minY, point.y);
    }
  }
  const heights = new Float32Array(count);
  const normals = new Float32Array(count * 3);
  const normal = new Vector3();
  for (let v = 0; v < count; v += 1) {
    const piece = pieces.get(labels[v] ?? v);
    point.fromBufferAttribute(position, v).applyMatrix4(world);
    if (piece === undefined) continue;
    heights[v] = point.y - piece.minY;
    normal.set(point.x - piece.x / piece.n, 0.12, point.z - piece.z / piece.n);
    if (Math.hypot(normal.x, normal.z) < 1e-3) normal.set(0, 1, 0);
    normal.normalize().transformDirection(inverse);
    normals[v * 3] = normal.x;
    normals[v * 3 + 1] = normal.y;
    normals[v * 3 + 2] = normal.z;
  }
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('aTrunkHeight', new Float32BufferAttribute(heights, 1));
}

/**
 * Prepares the model's trees for the better foliage and bark shaders. Collision is not touched: it comes from separate data.
 * Returns where trunks and leaf cards are.
 */
export function prepareTrees(root: Object3D, kinds: readonly TreeKind[], seed: number): TreeLayout {
  const trunks: TreeBase[] = [];
  const sites: TreeSite[] = [];
  const canopy: { x: number; z: number; radius: number }[] = [];
  kinds.forEach((kind, kindIndex) => {
    const trunkMeshes = meshesWithMaterial(root, kind.trunk);
    for (const mesh of trunkMeshes) shadeTrunkMesh(mesh);
    const bases = findTreeBases(trunkMeshes, 3);
    trunks.push(...bases);
    const tops = new Map<number, number>();
    for (const mesh of meshesWithMaterial(root, kind.leaf)) {
      canopy.push(...shadeLeafMesh(mesh, bases, kindIndex, seed, tops));
    }
    bases.forEach((base, i) => {
      const top = tops.get(i);
      const height = top === undefined ? DEFAULT_TREE_HEIGHT : Math.max(3, top - base.y);
      sites.push({ ...base, height });
    });
  });
  root.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh !== true) return;
    if (kinds.some((kind) => kind.leaf === materialName(mesh.material))) ensureWhiteColors(mesh);
  });
  return { trunks, sites, canopy };
}
