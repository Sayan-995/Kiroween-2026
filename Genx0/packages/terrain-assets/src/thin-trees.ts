import type { Accessor, Document, Node as GltfNode, Primitive } from '@gltf-transform/core';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { z } from 'zod';

/** One kind of tree in the model: the leaf material and the trunk material that belong together. */
export interface TreeKindConfig {
  readonly trunk: string;
  readonly leaves: string;
}

export interface TreeThinningConfig {
  /** Share of the trees taken out of the model, 0 to 1. */
  readonly removeShare: number;
  /** Decides which trees go. The same seed and model always give the same result. */
  readonly seed: number;
  readonly kinds: readonly TreeKindConfig[];
  /** A connected piece of a trunk mesh counts as a tree when it has at least this many vertices (the client uses 3). */
  readonly minTrunkVertices: number;
  /** A leaf card belongs to the nearest trunk of its kind within this many metres. Cards with no trunk that close are kept. */
  readonly leafReachMeters: number;
}

export const treeThinningSchema = z.strictObject({
  removeShare: z.number().min(0).max(1),
  seed: z.number().int(),
  kinds: z.array(z.strictObject({ trunk: z.string().min(1), leaves: z.string().min(1) })).min(1),
  minTrunkVertices: z.number().int().min(1),
  leafReachMeters: z.number().positive(),
});

export interface TreeThinningReport {
  readonly treesBefore: number;
  readonly treesRemoved: number;
  readonly leafCardsRemoved: number;
  readonly trianglesRemoved: number;
}

const TRIANGLES_MODE = 4;

/** One connected piece of a primitive: the vertices and where it stands on the ground plane. */
interface Piece {
  readonly label: number;
  readonly vertexCount: number;
  readonly x: number;
  readonly z: number;
  /** Lowest point; trunks are placed by the points near it. */
  readonly minY: number;
}

interface Part {
  readonly primitive: Primitive;
  readonly kind: number;
  readonly labels: Int32Array;
  readonly pieces: Piece[];
}

interface Trunk {
  readonly part: Part;
  readonly label: number;
  readonly x: number;
  readonly z: number;
  /** Position in the random order in which trees are offered a place. */
  readonly rank: bigint;
}

function transformPoint(m: ArrayLike<number>, p: readonly number[], out: number[]): void {
  const x = p[0] ?? 0;
  const y = p[1] ?? 0;
  const z = p[2] ?? 0;
  out[0] = (m[0] ?? 0) * x + (m[4] ?? 0) * y + (m[8] ?? 0) * z + (m[12] ?? 0);
  out[1] = (m[1] ?? 0) * x + (m[5] ?? 0) * y + (m[9] ?? 0) * z + (m[13] ?? 0);
  out[2] = (m[2] ?? 0) * x + (m[6] ?? 0) * y + (m[10] ?? 0) * z + (m[14] ?? 0);
}

/** Labels each vertex with the connected piece it belongs to (vertices joined by triangles share a label). */
function labelPieces(vertexCount: number, indices: ArrayLike<number>): Int32Array {
  const parent = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i += 1) parent[i] = i;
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
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = find(indices[i] ?? 0);
    const b = find(indices[i + 1] ?? 0);
    const c = find(indices[i + 2] ?? 0);
    if (b !== a) parent[b] = a;
    if (c !== a) parent[c] = a;
  }
  const labels = new Int32Array(vertexCount);
  for (let i = 0; i < vertexCount; i += 1) labels[i] = find(i);
  return labels;
}

/** Measures each piece in world space. Trunks are placed by their points within 0.6 m of the lowest one, like the client does. */
function measurePieces(node: GltfNode, primitive: Primitive, labels: Int32Array, groundBand: boolean): Piece[] {
  const position = primitive.getAttribute('POSITION');
  if (position === null) return [];
  const world = node.getWorldMatrix();
  const count = position.getCount();
  const wx = new Float64Array(count);
  const wy = new Float64Array(count);
  const wz = new Float64Array(count);
  const element: number[] = [0, 0, 0];
  const point: number[] = [0, 0, 0];
  const minY = new Map<number, number>();
  for (let v = 0; v < count; v += 1) {
    position.getElement(v, element);
    transformPoint(world, element, point);
    wx[v] = point[0] ?? 0;
    wy[v] = point[1] ?? 0;
    wz[v] = point[2] ?? 0;
    const label = labels[v] ?? v;
    minY.set(label, Math.min(minY.get(label) ?? Infinity, wy[v] ?? 0));
  }
  const sums = new Map<number, { x: number; z: number; n: number; members: number }>();
  for (let v = 0; v < count; v += 1) {
    const label = labels[v] ?? v;
    let entry = sums.get(label);
    if (entry === undefined) {
      entry = { x: 0, z: 0, n: 0, members: 0 };
      sums.set(label, entry);
    }
    entry.members += 1;
    if (!groundBand || (wy[v] ?? 0) < (minY.get(label) ?? 0) + 0.6) {
      entry.x += wx[v] ?? 0;
      entry.z += wz[v] ?? 0;
      entry.n += 1;
    }
  }
  const pieces: Piece[] = [];
  for (const [label, entry] of sums) {
    if (entry.n === 0) continue;
    pieces.push({ label, vertexCount: entry.members, x: entry.x / entry.n, z: entry.z / entry.n, minY: minY.get(label) ?? 0 });
  }
  return pieces;
}

/** A repeatable random rank for a tree, from the seed and the tree's place in the model. */
function rankOf(seed: number, key: string): bigint {
  const digest = sha256(utf8ToBytes(`${seed}:${key}`));
  let value = 0n;
  for (let i = 0; i < 8; i += 1) value = (value << 8n) | BigInt(digest[i] ?? 0);
  return value;
}

/** Distances to the nearest and second nearest kept tree, found in a grid of cells. */
function nearestTwo(trunks: readonly Trunk[], kept: Uint8Array, grid: Map<string, number[]>, cell: number, i: number): [number, number] {
  const trunk = trunks[i];
  if (trunk === undefined) return [Infinity, Infinity];
  let first = Infinity;
  let second = Infinity;
  const cx = Math.floor(trunk.x / cell);
  const cz = Math.floor(trunk.z / cell);
  // Grow the search ring until two neighbours are found and no closer one can lie farther out.
  for (let ring = 1; ring < 1024; ring += 1) {
    for (let dz = -ring; dz <= ring; dz += 1) {
      for (let dx = -ring; dx <= ring; dx += 1) {
        if (ring > 1 && Math.abs(dx) !== ring && Math.abs(dz) !== ring) continue;
        for (const j of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          if (j === i || kept[j] === 0) continue;
          const other = trunks[j];
          if (other === undefined) continue;
          const d = Math.hypot(other.x - trunk.x, other.z - trunk.z);
          if (d < first) {
            second = first;
            first = d;
          } else if (d < second) second = d;
        }
      }
    }
    // Anything not searched yet is at least ring * cell away.
    if (second <= ring * cell || ring * cell > 4096) break;
  }
  return [first, second];
}

/**
 * Chooses which trees stay by taking out the most crowded tree, one at a time: the one closest to another tree, then the one
 * whose second neighbour is closest, then the random rank. Dense clumps thin out first and open ground keeps its trees, so
 * what stays is spread evenly.
 */
function chooseKept(trunks: readonly Trunk[], keepCount: number): Set<Trunk> {
  const n = trunks.length;
  const kept = new Uint8Array(n).fill(1);
  if (keepCount < n) {
    const cell = 8;
    const grid = new Map<string, number[]>();
    trunks.forEach((trunk, i) => {
      const key = `${Math.floor(trunk.x / cell)},${Math.floor(trunk.z / cell)}`;
      const list = grid.get(key);
      if (list === undefined) grid.set(key, [i]);
      else list.push(i);
    });
    const first = new Float64Array(n);
    const second = new Float64Array(n);
    const nearestOf = new Int32Array(n).fill(-1);
    const refresh = (i: number): void => {
      const [a, b] = nearestTwo(trunks, kept, grid, cell, i);
      first[i] = a;
      second[i] = b;
    };
    for (let i = 0; i < n; i += 1) refresh(i);
    // Which tree is each tree's nearest, so only the trees that lost a neighbour need a new search.
    const findNearest = (i: number): void => {
      const trunk = trunks[i];
      if (trunk === undefined) return;
      let best = -1;
      let bestDistance = Infinity;
      const cx = Math.floor(trunk.x / cell);
      const cz = Math.floor(trunk.z / cell);
      const reach = Math.ceil((first[i] ?? Infinity) / cell);
      const span = Number.isFinite(reach) ? Math.min(reach, 1024) : 0;
      for (let dz = -span; dz <= span; dz += 1) {
        for (let dx = -span; dx <= span; dx += 1) {
          for (const j of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
            if (j === i || kept[j] === 0) continue;
            const other = trunks[j];
            if (other === undefined) continue;
            const d = Math.hypot(other.x - trunk.x, other.z - trunk.z);
            if (d < bestDistance) {
              bestDistance = d;
              best = j;
            }
          }
        }
      }
      nearestOf[i] = best;
    };
    for (let i = 0; i < n; i += 1) findNearest(i);
    const before = (a: number, b: number): boolean => {
      const fa = first[a] ?? Infinity;
      const fb = first[b] ?? Infinity;
      if (fa !== fb) return fa < fb;
      const sa = second[a] ?? Infinity;
      const sb = second[b] ?? Infinity;
      if (sa !== sb) return sa < sb;
      return (trunks[a]?.rank ?? 0n) < (trunks[b]?.rank ?? 0n);
    };
    for (let left = n; left > keepCount; left -= 1) {
      let worst = -1;
      for (let i = 0; i < n; i += 1) if (kept[i] === 1 && (worst < 0 || before(i, worst))) worst = i;
      if (worst < 0) break;
      kept[worst] = 0;
      const removed = trunks[worst];
      if (removed === undefined) continue;
      // Trees near the removed one may have lost their first or second neighbour.
      const limit = Math.max(second[worst] ?? 0, first[worst] ?? 0);
      for (let i = 0; i < n; i += 1) {
        if (kept[i] === 0) continue;
        const trunk = trunks[i];
        if (trunk === undefined) continue;
        const d = Math.hypot(trunk.x - removed.x, trunk.z - removed.z);
        if (nearestOf[i] === worst || d <= (second[i] ?? Infinity) || d <= limit) {
          refresh(i);
          findNearest(i);
        }
      }
    }
  }
  const result = new Set<Trunk>();
  trunks.forEach((trunk, i) => {
    if (kept[i] === 1) result.add(trunk);
  });
  return result;
}
/** Copies the listed vertices of an accessor into a new accessor of the same kind. */
function compactAccessor(document: Document, source: Accessor, keep: readonly number[]): Accessor {
  const size = source.getElementSize();
  const array = source.getArray();
  if (array === null) throw new Error(`accessor ${source.getName()} has no data`);
  const Ctor = array.constructor as new (length: number) => NonNullable<ReturnType<Accessor['getArray']>>;
  const next = new Ctor(keep.length * size);
  keep.forEach((from, to) => {
    for (let j = 0; j < size; j += 1) next[to * size + j] = array[from * size + j] ?? 0;
  });
  const created = document
    .createAccessor(source.getName())
    .setType(source.getType())
    .setNormalized(source.getNormalized())
    .setArray(next);
  const buffer = source.getBuffer();
  if (buffer !== null) created.setBuffer(buffer);
  return created;
}

/** Drops the triangles of the removed pieces and the vertices nothing uses any more. Returns the number of triangles dropped. */
function removePieces(document: Document, part: Part, removed: ReadonlySet<number>): number {
  if (removed.size === 0) return 0;
  const { primitive, labels } = part;
  const indexAccessor = primitive.getIndices();
  const indices = indexAccessor?.getArray();
  if (indexAccessor === null || indices === null || indices === undefined) return 0;
  if (primitive.listTargets().length > 0) throw new Error('tree meshes with morph targets are not supported');
  const kept: number[] = [];
  let dropped = 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    if (removed.has(labels[a] ?? a)) {
      dropped += 1;
      continue;
    }
    kept.push(a, indices[i + 1] ?? 0, indices[i + 2] ?? 0);
  }
  if (dropped === 0) return 0;
  const vertexCount = primitive.getAttribute('POSITION')?.getCount() ?? 0;
  const remap = new Int32Array(vertexCount).fill(-1);
  const order: number[] = [];
  for (const v of kept) {
    if (remap[v] === -1) {
      remap[v] = order.length;
      order.push(v);
    }
  }
  for (const semantic of primitive.listSemantics()) {
    const attribute = primitive.getAttribute(semantic);
    if (attribute === null) continue;
    primitive.setAttribute(semantic, compactAccessor(document, attribute, order));
    if (attribute.listParents().every((parent) => parent === document.getRoot())) attribute.dispose();
  }
  const newIndices = order.length <= 0xffff ? new Uint16Array(kept.length) : new Uint32Array(kept.length);
  kept.forEach((v, i) => {
    newIndices[i] = remap[v] ?? 0;
  });
  const indexBuffer = indexAccessor.getBuffer();
  const createdIndices = document.createAccessor(indexAccessor.getName()).setType('SCALAR').setArray(newIndices);
  if (indexBuffer !== null) createdIndices.setBuffer(indexBuffer);
  primitive.setIndices(createdIndices);
  if (indexAccessor.listParents().every((parent) => parent === document.getRoot())) indexAccessor.dispose();
  return dropped;
}

/** Every triangle-list primitive whose material has one of the names, with the node that places it. */
function primitivesWithMaterial(document: Document, name: string): { node: GltfNode; primitive: Primitive }[] {
  const found: { node: GltfNode; primitive: Primitive }[] = [];
  for (const node of document.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (mesh === null) continue;
    for (const primitive of mesh.listPrimitives()) {
      if (primitive.getMode() === TRIANGLES_MODE && primitive.getMaterial()?.getName() === name && primitive.getIndices() !== null) {
        found.push({ node, primitive });
      }
    }
  }
  return found;
}

function partOf(node: GltfNode, primitive: Primitive, kind: number, groundBand: boolean): Part {
  const vertexCount = primitive.getAttribute('POSITION')?.getCount() ?? 0;
  const indices = primitive.getIndices()?.getArray() ?? new Uint32Array(0);
  const labels = labelPieces(vertexCount, indices);
  return { primitive, kind, labels, pieces: measurePieces(node, primitive, labels, groundBand) };
}

/**
 * Takes a share of the trees out of the model: their trunks and the leaf cards around them. The trunks are part of
 * the collision set, so a collision file built from the same document loses them too. The document is changed in place.
 */
export function thinTrees(document: Document, config: TreeThinningConfig): TreeThinningReport {
  const trunks: Trunk[] = [];
  const trunkParts: Part[] = [];
  const leafParts: Part[] = [];
  config.kinds.forEach((kind, kindIndex) => {
    for (const { node, primitive } of primitivesWithMaterial(document, kind.trunk)) {
      const part = partOf(node, primitive, kindIndex, true);
      trunkParts.push(part);
      for (const piece of part.pieces) {
        if (piece.vertexCount < config.minTrunkVertices) continue;
        const key = `${kind.trunk}:${node.getName()}:${Math.round(piece.x * 100)}:${Math.round(piece.z * 100)}:${Math.round(piece.minY * 100)}`;
        trunks.push({ part, label: piece.label, x: piece.x, z: piece.z, rank: rankOf(config.seed, key) });
      }
    }
    for (const { node, primitive } of primitivesWithMaterial(document, kind.leaves)) leafParts.push(partOf(node, primitive, kindIndex, false));
  });

  const keepCount = Math.round(trunks.length * (1 - config.removeShare));
  const kept = chooseKept(trunks, keepCount);
  const removedTrunks = trunks.filter((trunk) => !kept.has(trunk));

  // Leaf cards go with their tree: the nearest trunk of the same kind, kept or not, within reach.
  const leafRemovals = new Map<Part, Set<number>>();
  let leafCardsRemoved = 0;
  const cell = config.leafReachMeters;
  const grids = config.kinds.map(() => new Map<string, Trunk[]>());
  for (const trunk of trunks) {
    const grid = grids[trunk.part.kind];
    if (grid === undefined) continue;
    const key = `${Math.floor(trunk.x / cell)},${Math.floor(trunk.z / cell)}`;
    const list = grid.get(key);
    if (list === undefined) grid.set(key, [trunk]);
    else list.push(trunk);
  }
  for (const part of leafParts) {
    const grid = grids[part.kind];
    if (grid === undefined) continue;
    const removed = new Set<number>();
    for (const piece of part.pieces) {
      const cx = Math.floor(piece.x / cell);
      const cz = Math.floor(piece.z / cell);
      let best: Trunk | undefined;
      let bestDistance = config.leafReachMeters;
      for (let dz = -1; dz <= 1; dz += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          for (const trunk of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
            const d = Math.hypot(trunk.x - piece.x, trunk.z - piece.z);
            if (d < bestDistance) {
              bestDistance = d;
              best = trunk;
            }
          }
        }
      }
      if (best !== undefined && !kept.has(best)) removed.add(piece.label);
    }
    leafCardsRemoved += removed.size;
    leafRemovals.set(part, removed);
  }

  let trianglesRemoved = 0;
  for (const part of trunkParts) {
    const removed = new Set(removedTrunks.filter((trunk) => trunk.part === part).map((trunk) => trunk.label));
    trianglesRemoved += removePieces(document, part, removed);
  }
  for (const [part, removed] of leafRemovals) trianglesRemoved += removePieces(document, part, removed);

  return { treesBefore: trunks.length, treesRemoved: removedTrunks.length, leafCardsRemoved, trianglesRemoved };
}
