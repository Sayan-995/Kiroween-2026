import { DynamicDrawUsage, Euler, Frustum, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Sphere, Vector3 } from 'three';
import type { BufferGeometry, Camera, Material } from 'three';
import { createRng, mixSeed } from './rng.js';
import { CELL_SKIP, blendBands, boxAgainstShadow, buildCellIndex, classifyCell, gather, sameView, sphereInShadow } from './tree-cells.js';
import type { BandBlend, CellIndex, CellLimits, ShadowBox, ViewPose } from './tree-cells.js';
import { FADE_FULL, fadeInValue, fadeOutValue } from './tree-fade.js';
import type { TreeImpostors } from './tree-impostor.js';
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
  readonly distances?: ForestDistances;
  /** Trees closer than this are drawn even when behind the camera, so their shadows still fall in view. */
  readonly shadowKeep?: number;
  /** Far trees as crossed quads. Without it the simplest mesh level is used for far trees. */
  readonly impostors?: TreeImpostors;
  /** Width in metres of the zone around each level change where two levels are drawn and fade into each other. Default 4. */
  readonly fadeMeters?: number;
}

/** Where the sun's shadow map lies: a square of side 2 * halfWidth on the plane through centre spanned by the unit vectors right and up. */
export interface ShadowArea {
  readonly centre: { readonly x: number; readonly y: number; readonly z: number };
  readonly right: { readonly x: number; readonly y: number; readonly z: number };
  readonly up: { readonly x: number; readonly y: number; readonly z: number };
  readonly halfWidth: number;
}

export interface Forest {
  readonly group: Group;
  /** Chooses what to draw for this camera. With the shadow area, only trees that touch it are drawn into the shadow map. */
  update(camera: Camera, shadowArea?: ShadowArea): void;
  setVisible(visible: boolean): void;
  setShadows(enabled: boolean): void;
  /** Changes the distances where trees switch level and stop being drawn. Takes effect on the next `update`. */
  setDistances(distances: ForestDistances): void;
  dispose(): void;
}

export interface ForestDistances {
  readonly detailed: number;
  readonly medium: number;
  readonly far: number;
}

const DEFAULT_DISTANCES = { detailed: 25, medium: 60, far: 240 } as const;
const STUMP_DISTANCE = 150;
const DEFAULT_FADE_METERS = 4;
const MIN_SCALE = 0.8;
const MAX_SCALE = 2.8;
/** Range of tree heights in metres, from root to the top of the crown. */
const MIN_HEIGHT = 15;
const MAX_HEIGHT = 24;
const STUMP_RADIUS = 0.26;
/** Side in metres of the map cells that trees are grouped into. */
const CELL_SIZE = 32;
/** The drawn set is only rebuilt when the camera has moved this far, or turned this much (cosine of 1 degree). */
const REBUILD_MOVE_METERS = 1;
const REBUILD_TURN_COS = Math.cos(Math.PI / 180);
/** The shadow area is widened by this much, since the drawn set is reused while the area moves less than REBUILD_MOVE_METERS. */
const SHADOW_PAD = 2 * REBUILD_MOVE_METERS;

/** The fade zone is never wider than a quarter of the gap between two level changes, so zones never touch. */
function fadeHalfFor(distances: ForestDistances, fadeMeters: number): number {
  return Math.max(0, Math.min(fadeMeters / 2, (distances.medium - distances.detailed) / 4, (distances.far - distances.medium) / 4));
}

function limitsFor(distances: ForestDistances, shadowKeep: number, fadeMeters: number): CellLimits {
  return { bands: [distances.detailed ** 2, distances.medium ** 2, distances.far ** 2], keep2: shadowKeep * shadowKeep, fadeHalf: fadeHalfFor(distances, fadeMeters) };
}

/** One group of instances: every item of one shape at one level of detail. Bark and leaves share the same instance data. */
interface Bucket {
  readonly meshes: InstancedMesh[];
  /** Per instance fade, shared by the meshes (see tree-fade.ts). */
  readonly fade: InstancedBufferAttribute;
  /** Per instance shape number, for the one bucket that draws every shape (the impostors). */
  readonly variant?: InstancedBufferAttribute;
  readonly capacity: number;
  /** True when the bucket's meshes can cast shadows. */
  readonly casts: boolean;
  /**
   * Filling: 'front' items are written from the start (the ones that go into the shadow map) and 'back' items from the end.
   * Publishing moves the back items up against the front ones, so the shadow map draws the first 'shadowCount' and the view draws 'count'.
   */
  front: number;
  back: number;
  count: number;
  shadowCount: number;
}

/** Instance data of a set of things: a matrix and a colour each, and a sphere around each for culling. */
interface Placements {
  /** Shape number of each item, or -1 when the item is not of this kind. */
  readonly shape: Int16Array;
  readonly matrices: Float32Array;
  readonly colors: Float32Array;
  readonly centres: Float32Array;
  readonly radii: Float32Array;
  readonly perShape: number[];
}

function createPlacements(count: number, shapes: number): Placements {
  return {
    shape: new Int16Array(count).fill(-1),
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

function createBucket(
  parts: readonly { readonly geometry: BufferGeometry; readonly material: Material }[],
  capacity: number,
  group: Group,
  casts: boolean,
  withVariant = false,
): Bucket {
  const size = Math.max(1, capacity);
  const fade = new InstancedBufferAttribute(new Float32Array(size).fill(FADE_FULL), 1);
  fade.setUsage(DynamicDrawUsage);
  const variant = withVariant ? new InstancedBufferAttribute(new Float32Array(size), 1) : undefined;
  variant?.setUsage(DynamicDrawUsage);
  const bucket: Bucket =
    variant === undefined
      ? { meshes: [], fade, capacity: size, casts, front: 0, back: 0, count: 0, shadowCount: 0 }
      : { meshes: [], fade, variant, capacity: size, casts, front: 0, back: 0, count: 0, shadowCount: 0 };
  const meshes = parts.map(({ geometry, material }) => {
    const mesh = new InstancedMesh(geometry, material, size);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(size * 3), 3);
    mesh.instanceColor.setUsage(DynamicDrawUsage);
    geometry.setAttribute('instanceFade', fade);
    if (variant !== undefined) geometry.setAttribute('instanceVariant', variant);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = casts;
    mesh.receiveShadow = true;
    mesh.visible = false;
    // The shadow map draws only the items that touch it, which are the first ones; the view draws all of them.
    mesh.onBeforeShadow = (): void => {
      mesh.count = bucket.shadowCount;
    };
    mesh.onAfterShadow = (): void => {
      mesh.count = bucket.count;
    };
    group.add(mesh);
    return mesh;
  });
  bucket.meshes.push(...meshes);
  return bucket;
}

/** The same items with their data in cell order, so each run of a cell and shape is contiguous. */
function sortPlacements(placed: Placements, cells: CellIndex): Placements {
  return {
    shape: Int16Array.from(cells.order, (i) => placed.shape[i] ?? 0),
    matrices: gather(placed.matrices, cells.order, 16),
    colors: gather(placed.colors, cells.order, 3),
    centres: gather(placed.centres, cells.order, 3),
    radii: gather(placed.radii, cells.order, 1),
    perShape: placed.perShape,
  };
}

/** Sets whether a bucket's meshes are drawn into the shadow map: shadows are on, the bucket casts, and something in it touches the shadow area. */
function syncCasting(bucket: Bucket, shadows: boolean): void {
  for (const mesh of bucket.meshes) mesh.castShadow = shadows && bucket.casts && bucket.shadowCount > 0;
}

/** Moves the back items against the front ones, and sends only the filled part of an instance buffer to the graphics card. */
function publish(bucket: Bucket, shadows: boolean): void {
  const { front, back, capacity } = bucket;
  if (back > 0) {
    const from = capacity - back;
    for (const mesh of bucket.meshes) {
      (mesh.instanceMatrix.array as Float32Array).copyWithin(front * 16, from * 16, capacity * 16);
      if (mesh.instanceColor !== null) (mesh.instanceColor.array as Float32Array).copyWithin(front * 3, from * 3, capacity * 3);
    }
    (bucket.fade.array as Float32Array).copyWithin(front, from, capacity);
    if (bucket.variant !== undefined) (bucket.variant.array as Float32Array).copyWithin(front, from, capacity);
  }
  const count = front + back;
  bucket.count = count;
  bucket.shadowCount = front;
  syncCasting(bucket, shadows);
  for (const mesh of bucket.meshes) {
    mesh.count = count;
    mesh.visible = count > 0;
  }
  if (count === 0) return;
  for (const mesh of bucket.meshes) {
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) {
      mesh.instanceColor.clearUpdateRanges();
      mesh.instanceColor.addUpdateRange(0, count * 3);
      mesh.instanceColor.needsUpdate = true;
    }
  }
  for (const attribute of [bucket.fade, bucket.variant]) {
    if (attribute === undefined) continue;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, count);
    attribute.needsUpdate = true;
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
  const fadeMeters = options.fadeMeters ?? DEFAULT_FADE_METERS;
  const { impostors } = options;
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

  // Items sorted into map cells, with their instance data in the same order, so a run of items is one contiguous range.
  const treeCells = buildCellIndex({ centres: trees.centres, radii: trees.radii, shapes: trees.shape, shapeCount: models.variants.length, cellSize: CELL_SIZE });
  const stumpCells = buildCellIndex({ centres: stumps.centres, radii: stumps.radii, shapes: stumps.shape, shapeCount: models.stumps.length, cellSize: CELL_SIZE });
  const sortedTrees = sortPlacements(trees, treeCells);
  const sortedStumps = sortPlacements(stumps, stumpCells);

  // Instance buffers, one set per shape and level of detail. Stumps have a single level.
  // With impostors, the far level is one bucket for every shape and the simplest mesh level is not used.
  const meshLevels = impostors === undefined ? 3 : 2;
  const treeBuckets: Bucket[][] = models.variants.map((variant, shapeIndex) =>
    variant.levels.slice(0, meshLevels).map((level, lod) =>
      createBucket(
        [
          { geometry: level.bark, material: models.bark },
          { geometry: level.leaves, material: models.leaves },
        ],
        trees.perShape[shapeIndex] ?? 1,
        group,
        lod <= 1,
      ),
    ),
  );
  const impostorBucket =
    impostors === undefined ? undefined : createBucket([{ geometry: impostors.geometry, material: impostors.material }], trees.perShape.reduce((a, b) => a + b, 0), group, false, true);
  const stumpBuckets: Bucket[][] = models.stumps.map((geometry, shapeIndex) => [
    createBucket([{ geometry, material: models.bark }], stumps.perShape[shapeIndex] ?? 1, group, true),
  ]);
  const allBuckets: readonly Bucket[] = [...treeBuckets.flat(), ...stumpBuckets.flat(), ...(impostorBucket === undefined ? [] : [impostorBucket])];
  /** The bucket that draws a tree shape in a band: the two nearest bands are meshes, the farthest is the impostor (or the simplest mesh). */
  const treeBucketFor = (shape: number, band: number): Bucket | undefined => (band >= meshLevels ? impostorBucket : treeBuckets[shape]?.[band]);
  const stumpBucketFor = (shape: number, band: number): Bucket | undefined => stumpBuckets[shape]?.[band];

  const frustum = new Frustum();
  const projection = new Matrix4();
  const sphere = new Sphere();
  const stumpLimits: CellLimits = { bands: [STUMP_DISTANCE * STUMP_DISTANCE], keep2: shadowKeep * shadowKeep };
  let treeLimits = limitsFor(distances, shadowKeep, fadeMeters);
  let lastView: ViewPose | undefined;
  let stale = true;
  // The shadow area the drawn set was made for. `box.half` is widened by SHADOW_PAD.
  const box: { -readonly [K in keyof ShadowBox]: ShadowBox[K] } = { cx: 0, cy: 0, cz: 0, rx: 0, ry: 0, rz: 0, ux: 0, uy: 0, uz: 0, half: 0 };
  let boxKnown = false;
  const blend: BandBlend = { band: 0, next: -1, keep: 1 };

  /**
   * Whether item `k` of `placed` is drawn at all: it is close enough, and in the view, or near and touching the shadow area.
   * Gives 0 when it is not drawn, 1 when it is drawn but is not part of the shadow map, 2 when it goes into the shadow map too.
   */
  const itemVerdict = (placed: Placements, k: number, cx: number, cz: number, limits: CellLimits, shadow: ShadowBox | undefined): 0 | 1 | 2 => {
    const x = placed.centres[k * 3] ?? 0;
    const y = placed.centres[k * 3 + 1] ?? 0;
    const z = placed.centres[k * 3 + 2] ?? 0;
    const radius = placed.radii[k] ?? 1;
    const dx = x - cx;
    const dz = z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 > (limits.bands[limits.bands.length - 1] ?? 0)) return 0;
    const inShadow = shadow === undefined || sphereInShadow(shadow, x, y, z, radius);
    if (d2 <= limits.keep2 && inShadow) return 2;
    sphere.center.set(x, y, z);
    sphere.radius = radius;
    if (!frustum.intersectsSphere(sphere)) return 0;
    return inShadow ? 2 : 1;
  };

  /** Appends items `from` up to `to` of `placed` to the bucket as one contiguous copy. Items for the shadow map go first, the others last. */
  const addRun = (bucket: Bucket | undefined, placed: Placements, from: number, to: number, fade: number, shape: number, inShadow: boolean): void => {
    if (bucket === undefined || to <= from) return;
    const length = to - from;
    let slot: number;
    if (inShadow || !bucket.casts) {
      slot = bucket.front;
      bucket.front += length;
    } else {
      bucket.back += length;
      slot = bucket.capacity - bucket.back;
    }
    for (const mesh of bucket.meshes) {
      (mesh.instanceMatrix.array as Float32Array).set(placed.matrices.subarray(from * 16, to * 16), slot * 16);
      if (mesh.instanceColor !== null) (mesh.instanceColor.array as Float32Array).set(placed.colors.subarray(from * 3, to * 3), slot * 3);
    }
    (bucket.fade.array as Float32Array).fill(fade, slot, slot + length);
    if (bucket.variant !== undefined) (bucket.variant.array as Float32Array).fill(shape, slot, slot + length);
  };

  /**
   * Fills the buckets of one kind of item: whole cells are decided with one test, and only cells on a band, fade zone or view edge
   * test each item. Inside a fade zone an item goes into both neighbouring levels, each with its own fade.
   */
  const fill = (
    cells: CellIndex,
    placed: Placements,
    bucketFor: (shape: number, band: number) => Bucket | undefined,
    limits: CellLimits,
    cx: number,
    cz: number,
    shadow: ShadowBox | undefined,
  ): void => {
    const half = limits.fadeHalf ?? 0;
    for (let cell = 0; cell < cells.cellCount; cell += 1) {
      const verdict = classifyCell(cells, cell, cx, cz, frustum, limits, shadow);
      if (verdict === CELL_SKIP) continue;
      const area = shadow === undefined ? 'inside' : boxAgainstShadow(shadow, cells.sphereBox, cell * 6);
      for (let shape = 0; shape < cells.shapeCount; shape += 1) {
        const from = cells.starts[cell * cells.shapeCount + shape] ?? 0;
        const to = cells.starts[cell * cells.shapeCount + shape + 1] ?? 0;
        if (to === from) continue;
        if (verdict >= 0 && area !== 'partly') {
          addRun(bucketFor(shape, verdict), placed, from, to, FADE_FULL, shape, area === 'inside');
          continue;
        }
        for (let k = from; k < to; k += 1) {
          const wanted = itemVerdict(placed, k, cx, cz, limits, shadow);
          if (wanted === 0) continue;
          const dx = (placed.centres[k * 3] ?? 0) - cx;
          const dz = (placed.centres[k * 3 + 2] ?? 0) - cz;
          blendBands(limits.bands, half, Math.sqrt(dx * dx + dz * dz), blend);
          const inShadow = wanted === 2;
          if (blend.next < 0) {
            addRun(bucketFor(shape, blend.band), placed, k, k + 1, FADE_FULL, shape, inShadow);
          } else {
            addRun(bucketFor(shape, blend.band), placed, k, k + 1, fadeOutValue(blend.keep), shape, inShadow);
            addRun(bucketFor(shape, blend.next), placed, k, k + 1, fadeInValue(blend.keep), shape, inShadow);
          }
        }
      }
    }
  };

  const applyShadows = (): void => {
    for (const bucket of allBuckets) syncCasting(bucket, shadows);
  };

  return {
    group,
    update(camera, shadowArea): void {
      if (!group.visible) return;
      camera.updateMatrixWorld();
      const e = camera.matrixWorld.elements;
      const projectionElements = camera.projectionMatrix.elements;
      const pose: ViewPose = {
        x: e[12] ?? 0,
        y: e[13] ?? 0,
        z: e[14] ?? 0,
        dx: -(e[8] ?? 0),
        dy: -(e[9] ?? 0),
        dz: -(e[10] ?? 0),
        lens: (projectionElements[0] ?? 0) * 1e3 + (projectionElements[5] ?? 0),
      };
      // The shadow area moves with the player, so the drawn set is also rebuilt when the area has moved or appeared or gone.
      const areaMoved =
        shadowArea === undefined
          ? boxKnown
          : !boxKnown || Math.hypot(shadowArea.centre.x - box.cx, shadowArea.centre.y - box.cy, shadowArea.centre.z - box.cz) >= REBUILD_MOVE_METERS;
      if (!stale && !areaMoved && sameView(lastView, pose, REBUILD_MOVE_METERS, REBUILD_TURN_COS)) return;
      stale = false;
      lastView = pose;
      if (shadowArea === undefined) {
        boxKnown = false;
      } else {
        boxKnown = true;
        box.cx = shadowArea.centre.x;
        box.cy = shadowArea.centre.y;
        box.cz = shadowArea.centre.z;
        box.rx = shadowArea.right.x;
        box.ry = shadowArea.right.y;
        box.rz = shadowArea.right.z;
        box.ux = shadowArea.up.x;
        box.uy = shadowArea.up.y;
        box.uz = shadowArea.up.z;
        box.half = shadowArea.halfWidth + SHADOW_PAD;
      }
      const area = boxKnown ? box : undefined;
      projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      frustum.setFromProjectionMatrix(projection);
      for (const bucket of allBuckets) {
        bucket.front = 0;
        bucket.back = 0;
      }
      fill(treeCells, sortedTrees, treeBucketFor, treeLimits, pose.x, pose.z, area);
      fill(stumpCells, sortedStumps, stumpBucketFor, stumpLimits, pose.x, pose.z, area);
      for (const bucket of allBuckets) publish(bucket, shadows);
    },
    setVisible(visible): void {
      group.visible = visible;
    },
    setShadows(enabled): void {
      shadows = enabled;
      applyShadows();
    },
    setDistances(next): void {
      treeLimits = limitsFor(next, shadowKeep, fadeMeters);
      stale = true;
    },
    dispose(): void {
      for (const bucket of allBuckets) for (const mesh of bucket.meshes) mesh.dispose();
      group.removeFromParent();
      impostors?.dispose();
      models.dispose();
    },
  };
}
