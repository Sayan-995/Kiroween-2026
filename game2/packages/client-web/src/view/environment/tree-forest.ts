import { DynamicDrawUsage, Euler, Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three';
import type { BufferAttribute, BufferGeometry, Camera, Material } from 'three';
import { createRng, mixSeed } from './rng.js';
import type { TreeModels } from './tree-models.js';
import type { TreeSite } from './tree-crowns.js';

export interface ForestOptions {
  readonly sites: readonly TreeSite[];
  readonly models: TreeModels;
  readonly seed: number;
  /** Share of the old tree spots that get a tree. The rest get a stump, so the old trunk collider is not invisible. */
  readonly keepShare?: number;
  /** Trees are never closer than this, in metres. */
  readonly spacing?: number;
  /** Distances in metres where a tree switches to its next, simpler level, and where it stops being drawn. */
  readonly distances?: { readonly detailed: number; readonly medium: number; readonly far: number };
  /** Trees closer than this are drawn even when behind the camera, so their shadows still fall in view. */
  readonly shadowKeep?: number;
}

export interface Forest {
  readonly group: Group;
  update(camera: Camera): void;
  setVisible(visible: boolean): void;
  setShadows(enabled: boolean): void;
  dispose(): void;
}

const DEFAULT_DISTANCES = { detailed: 25, medium: 60, far: 240 } as const;
const STUMP_DISTANCE = 150;
const MIN_SCALE = 0.8;
const MAX_SCALE = 2.8;
/** Range of tree heights in metres, from root to the top of the crown. */
const MIN_HEIGHT = 15;
const MAX_HEIGHT = 24;
const STUMP_RADIUS = 0.26;

/** One group of instances: every item of one shape at one level of detail. Bark and leaves share the same instance data. */
interface Bucket {
  readonly meshes: readonly InstancedMesh[];
  count: number;
}

/** Instance data of a set of things: a matrix and a colour each, and a sphere around each for culling. */
interface Placements {
  readonly shape: Uint8Array;
  readonly matrices: Float32Array;
  readonly colors: Float32Array;
  readonly centres: Float32Array;
  readonly radii: Float32Array;
  readonly perShape: number[];
}

function createPlacements(count: number, shapes: number): Placements {
  return {
    shape: new Uint8Array(count),
    matrices: new Float32Array(count * 16),
    colors: new Float32Array(count * 3),
    centres: new Float32Array(count * 3),
    radii: new Float32Array(count),
    perShape: new Array<number>(shapes).fill(0),
  };
}

/** Picks which old tree spots get a tree: in a repeatable random order, a spot is taken when no taken spot is closer than `spacing`. */
function chooseStanding(sites: readonly TreeSite[], seed: number, keepShare: number, spacing: number): boolean[] {
  const order = sites.map((_, i) => i);
  const rng = createRng(mixSeed(seed, 31, 17));
  for (let i = order.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    const held = order[i] ?? 0;
    order[i] = order[j] ?? 0;
    order[j] = held;
  }
  const limit = Math.floor(sites.length * keepShare);
  const standing = new Array<boolean>(sites.length).fill(false);
  const grid = new Map<string, number[]>();
  const key = (x: number, z: number): string => `${Math.floor(x / spacing)},${Math.floor(z / spacing)}`;
  let taken = 0;
  for (const i of order) {
    if (taken >= limit) break;
    const site = sites[i];
    if (site === undefined) continue;
    const cx = Math.floor(site.x / spacing);
    const cz = Math.floor(site.z / spacing);
    let crowded = false;
    for (let dz = -1; dz <= 1 && !crowded; dz += 1) {
      for (let dx = -1; dx <= 1 && !crowded; dx += 1) {
        for (const other of grid.get(`${cx + dx},${cz + dz}`) ?? []) {
          const near = sites[other];
          if (near !== undefined && Math.hypot(near.x - site.x, near.z - site.z) < spacing) {
            crowded = true;
            break;
          }
        }
      }
    }
    if (crowded) continue;
    standing[i] = true;
    taken += 1;
    const cell = key(site.x, site.z);
    const list = grid.get(cell);
    if (list === undefined) grid.set(cell, [i]);
    else list.push(i);
  }
  return standing;
}

function instancedParts(parts: readonly { readonly geometry: BufferGeometry; readonly material: Material }[], capacity: number, group: Group, shadows: boolean): InstancedMesh[] {
  return parts.map(({ geometry, material }) => {
    const mesh = new InstancedMesh(geometry, material, Math.max(1, capacity));
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(Math.max(1, capacity) * 3), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    mesh.visible = false;
    group.add(mesh);
    return mesh;
  });
}

function copyInto(attribute: BufferAttribute, slot: number, source: Float32Array, from: number, size: number): void {
  const target = attribute.array as Float32Array;
  for (let k = 0; k < size; k += 1) target[slot * size + k] = source[from * size + k] ?? 0;
}

/** Sends only the filled part of an instance buffer to the graphics card. */
function publish(mesh: InstancedMesh, count: number): void {
  mesh.count = count;
  mesh.visible = count > 0;
  if (count === 0) return;
  mesh.instanceMatrix.clearUpdateRanges();
  mesh.instanceMatrix.addUpdateRange(0, count * 16);
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor !== null) {
    mesh.instanceColor.clearUpdateRanges();
    mesh.instanceColor.addUpdateRange(0, count * 3);
    mesh.instanceColor.needsUpdate = true;
  }
}

/**
 * Draws the model's trees as real trees. Some of the old tree spots get a tree with a repeatable random shape, turn, size and
 * tint, and the others get a stump where the old trunk collider is. Nearby trees get the full model, distant ones get fewer leaves.
 * Collision is not touched.
 */
export function createTreeForest(options: ForestOptions): Forest {
  const { sites, models } = options;
  const distances = options.distances ?? DEFAULT_DISTANCES;
  const shadowKeep = options.shadowKeep ?? 50;
  const standing = chooseStanding(sites, options.seed, options.keepShare ?? 1, options.spacing ?? 0);
  const group = new Group();
  group.name = 'forest';
  let shadows = true;

  const position = new Vector3();
  const quaternion = new Quaternion();
  const euler = new Euler();
  const scale = new Vector3();
  const matrix = new Matrix4();

  // One fixed look per tree and per stump.
  const trees = createPlacements(sites.length, models.variants.length);
  const stumps = createPlacements(sites.length, models.stumps.length);
  const stumpHeights = models.stumps.map((geometry) => {
    geometry.computeBoundingBox();
    return Math.max(0.5, geometry.boundingBox?.max.y ?? 1);
  });
  sites.forEach((site, i) => {
    const rng = createRng(mixSeed(options.seed, i, 777));
    if (standing[i] === true) {
      const shapeIndex = Math.min(models.variants.length - 1, Math.floor(rng.next() * models.variants.length));
      const variant = models.variants[shapeIndex];
      if (variant === undefined) return;
      trees.shape[i] = shapeIndex;
      trees.perShape[shapeIndex] = (trees.perShape[shapeIndex] ?? 0) + 1;
      // Taller than the old crown, and never short on high ground, where the old crowns were small.
      const wanted = Math.max(site.height * 1.15, rng.range(MIN_HEIGHT, MAX_HEIGHT));
      const fit = Math.min(MAX_SCALE, Math.max(MIN_SCALE, wanted / variant.height));
      // Width grows more slowly than height, so tall trees stay slender.
      const stretch = Math.pow(fit, -0.2);
      // Each tree has its own build: slimmer or fuller, taller or squatter, and a little off the vertical.
      const fullness = rng.range(0.8, 1.25);
      const depth = fullness * rng.range(0.88, 1.12);
      const tallness = rng.range(0.9, 1.12);
      euler.set(rng.range(-0.07, 0.07), rng.range(0, Math.PI * 2), rng.range(-0.07, 0.07), 'YXZ');
      quaternion.setFromEuler(euler);
      position.set(site.x, site.y, site.z);
      scale.set(fit * stretch * fullness, fit * tallness, fit * stretch * depth);
      matrix.compose(position, quaternion, scale);
      matrix.toArray(trees.matrices, i * 16);
      // Tints stay within shades of green, from yellowish to bluish, and none is bright.
      const warmth = rng.range(-1, 1);
      const brightness = rng.range(0.78, 1);
      trees.colors[i * 3] = brightness * (1 + 0.1 * warmth);
      trees.colors[i * 3 + 1] = brightness * (1 + 0.02 * warmth);
      trees.colors[i * 3 + 2] = brightness * (1 - 0.1 * warmth);
      trees.centres[i * 3] = site.x;
      trees.centres[i * 3 + 1] = site.y + variant.height * fit * tallness * 0.5;
      trees.centres[i * 3 + 2] = site.z;
      trees.radii[i] = Math.hypot(variant.reach * fit * stretch * Math.max(fullness, depth) + 1.5, variant.height * fit * tallness * 0.5);
    } else if (models.stumps.length > 0) {
      const shapeIndex = Math.min(models.stumps.length - 1, Math.floor(rng.next() * models.stumps.length));
      stumps.shape[i] = shapeIndex;
      stumps.perShape[shapeIndex] = (stumps.perShape[shapeIndex] ?? 0) + 1;
      const width = Math.min(1.4, Math.max(0.8, site.radius / STUMP_RADIUS));
      const high = rng.range(0.8, 1.2);
      euler.set(0, rng.range(0, Math.PI * 2), 0, 'YXZ');
      quaternion.setFromEuler(euler);
      position.set(site.x, site.y, site.z);
      scale.set(width, high, width);
      matrix.compose(position, quaternion, scale);
      matrix.toArray(stumps.matrices, i * 16);
      const brightness = rng.range(0.75, 1);
      stumps.colors[i * 3] = brightness;
      stumps.colors[i * 3 + 1] = brightness;
      stumps.colors[i * 3 + 2] = brightness;
      const tall = (stumpHeights[shapeIndex] ?? 1) * high;
      stumps.centres[i * 3] = site.x;
      stumps.centres[i * 3 + 1] = site.y + tall * 0.5;
      stumps.centres[i * 3 + 2] = site.z;
      stumps.radii[i] = Math.hypot(width * STUMP_RADIUS, tall * 0.5) + 0.2;
    }
  });

  // Instance buffers, one set per shape and level of detail.
  const treeBuckets: Bucket[][] = models.variants.map((variant, shapeIndex) =>
    variant.levels.map((level, lod) => ({
      meshes: instancedParts(
        [
          { geometry: level.bark, material: models.bark },
          { geometry: level.leaves, material: models.leaves },
        ],
        trees.perShape[shapeIndex] ?? 1,
        group,
        lod <= 1,
      ),
      count: 0,
    })),
  );
  const stumpBuckets: Bucket[] = models.stumps.map((geometry, shapeIndex) => ({
    meshes: instancedParts([{ geometry, material: models.bark }], stumps.perShape[shapeIndex] ?? 1, group, true),
    count: 0,
  }));

  const frustum = new Frustum();
  const projection = new Matrix4();
  const sphere = new Sphere();
  const detailed2 = distances.detailed * distances.detailed;
  const medium2 = distances.medium * distances.medium;
  const far2 = distances.far * distances.far;
  const keep2 = shadowKeep * shadowKeep;
  const stumpFar2 = STUMP_DISTANCE * STUMP_DISTANCE;

  /** True when the item at `i` is close enough to draw and either near or inside the view. Gives the squared distance through `out`. */
  const wanted = (placed: Placements, i: number, cx: number, cz: number, limit2: number, out: { d2: number }): boolean => {
    const dx = (placed.centres[i * 3] ?? 0) - cx;
    const dz = (placed.centres[i * 3 + 2] ?? 0) - cz;
    out.d2 = dx * dx + dz * dz;
    if (out.d2 > limit2) return false;
    if (out.d2 <= keep2) return true;
    sphere.center.set(placed.centres[i * 3] ?? 0, placed.centres[i * 3 + 1] ?? 0, placed.centres[i * 3 + 2] ?? 0);
    sphere.radius = placed.radii[i] ?? 1;
    return frustum.intersectsSphere(sphere);
  };

  const add = (bucket: Bucket | undefined, placed: Placements, i: number): void => {
    if (bucket === undefined) return;
    const slot = bucket.count;
    bucket.count += 1;
    for (const mesh of bucket.meshes) {
      copyInto(mesh.instanceMatrix, slot, placed.matrices, i, 16);
      if (mesh.instanceColor !== null) copyInto(mesh.instanceColor, slot, placed.colors, i, 3);
    }
  };

  return {
    group,
    update(camera): void {
      if (!group.visible) return;
      camera.updateMatrixWorld();
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      const cx = camera.matrixWorld.elements[12] ?? 0;
      const cz = camera.matrixWorld.elements[14] ?? 0;
      for (const row of treeBuckets) for (const bucket of row) bucket.count = 0;
      for (const bucket of stumpBuckets) bucket.count = 0;
      const out = { d2: 0 };
      for (let i = 0; i < sites.length; i += 1) {
        if (standing[i] === true) {
          if (!wanted(trees, i, cx, cz, far2, out)) continue;
          const lod = out.d2 < detailed2 ? 0 : out.d2 < medium2 ? 1 : 2;
          add(treeBuckets[trees.shape[i] ?? 0]?.[lod], trees, i);
        } else if (stumpBuckets.length > 0 && wanted(stumps, i, cx, cz, stumpFar2, out)) {
          add(stumpBuckets[stumps.shape[i] ?? 0], stumps, i);
        }
      }
      for (const row of treeBuckets) for (const bucket of row) for (const mesh of bucket.meshes) publish(mesh, bucket.count);
      for (const bucket of stumpBuckets) for (const mesh of bucket.meshes) publish(mesh, bucket.count);
    },
    setVisible(visible): void {
      group.visible = visible;
    },
    setShadows(enabled): void {
      shadows = enabled;
      treeBuckets.forEach((row) =>
        row.forEach((bucket, lod) => {
          for (const mesh of bucket.meshes) mesh.castShadow = shadows && lod <= 1;
        }),
      );
      for (const bucket of stumpBuckets) for (const mesh of bucket.meshes) mesh.castShadow = shadows;
    },
    dispose(): void {
      for (const row of treeBuckets) for (const bucket of row) for (const mesh of bucket.meshes) mesh.dispose();
      for (const bucket of stumpBuckets) for (const mesh of bucket.meshes) mesh.dispose();
      group.removeFromParent();
      models.dispose();
    },
  };
}
