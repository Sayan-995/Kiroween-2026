import { Color, Euler, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SRGBColorSpace, Vector2, Vector3 } from 'three';
import type { BufferGeometry, IUniform, Material } from 'three';
import type { QualitySettings } from '../../quality/quality-config.js';
import type { QualityController } from '../../quality/quality-controller.js';
import type { GroundMap, GroundSample, TreeBase } from './ground-map.js';
import type { NoiseField } from './noise.js';
import { createGrassTuftGeometry } from './plant-geometry.js';
import { createPlantMaterial } from './plant-material.js';
import { createRng, mixSeed } from './rng.js';
import type { Rng } from './rng.js';

export interface VegetationOptions {
  /** Where the plant draw distances and the grass density come from. Followed live, without rebuilding. Without it the High values are used. */
  readonly quality?: Pick<QualityController, 'settings' | 'subscribe'>;
  readonly ground: GroundMap;
  readonly noise: NoiseField;
  readonly time: IUniform<number>;
  readonly seed: number;
  /** Shape of the small stones, scaled to a unit box. Falls back to a rough ball. */
  readonly stoneGeometry: BufferGeometry | undefined;
  readonly stoneMaterial: Material | undefined;
  /** Scales how much is planted. 1 is the full amount. */
  readonly density: number;
  /** 0..1, how much a tree crown shades the ground here. Grass thins out in deep shade. */
  readonly canopyAt: (x: number, z: number) => number;
}

export interface Vegetation {
  readonly group: Group;
  /** Plants everything near this spot at once. Use before the first frame. */
  warmup(x: number, z: number): void;
  /** Plants and removes chunks as the player moves. */
  update(x: number, z: number): void;
  dispose(): void;
}

const CHUNK = 24;
const BUILDS_PER_UPDATE = 2;
const CLEANUP_EVERY = 20;
/** The values the High preset has. Used when no quality controller is given. */
const HIGH_VEGETATION = { drawDistanceMeters: 72, grassDrawDistanceMeters: 33, grassDensity: 1 } as const;
/** Share of the grass distance where grass starts to shrink and thin out. 18 of 33 metres on High, as before. */
const FADE_START_RATIO = 18 / 33;
/** Share of the grass kept at the very edge of the grass distance. */
const EDGE_SHARE = 0.1;
/** Share of the grass distance from where the cheaper far tuft is used. */
const FAR_TUFT_FROM = 0.5;
const FAR_TUFT_BLADES = 3;
const NEAR_TUFT_BLADES = 7;
/** The camera must move this far (metres) before the kept counts are worked out again. */
const MOVE_TO_RECOUNT = 0.5;

interface Instance {
  readonly matrix: Matrix4;
  readonly color: Color;
}

interface ChunkContext {
  readonly cx: number;
  readonly cz: number;
  readonly rng: Rng;
  readonly sample: GroundSample;
  readonly bases: readonly TreeBase[];
}

/** One built chunk: its meshes and the number of instances built (the most that can be drawn). */
interface Chunk {
  readonly x0: number;
  readonly z0: number;
  readonly total: number;
  readonly near: InstancedMesh;
  /** Same instance data as `near` with a cheaper tuft. Only grass has it. */
  readonly far: InstancedMesh | undefined;
}

interface Layer {
  /** Chunks closer than this are built, farther ones are removed. Read live. */
  readonly radius: () => number;
  readonly build: (context: ChunkContext) => Chunk | undefined;
  readonly chunks: Map<string, Chunk | null>;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

/** Distance in the ground plane from a point to the nearest point of the chunk at (x0, z0). Zero inside it. */
export function distanceToChunk(px: number, pz: number, x0: number, z0: number): number {
  const dx = Math.max(x0 - px, 0, px - (x0 + CHUNK));
  const dz = Math.max(z0 - pz, 0, pz - (z0 + CHUNK));
  return Math.hypot(dx, dz);
}

/**
 * Share (0..1) of a grass chunk's instances to draw, from the distance to its nearest point.
 * All of them up to the fade start, falling to `EDGE_SHARE` at the grass distance, none beyond. Scaled by the preset's density.
 */
export function grassShare(nearest: number, radius: number, density: number): number {
  if (nearest >= radius) return 0;
  const start = FADE_START_RATIO * radius;
  const t = clamp01((nearest - start) / (radius - start));
  return clamp01(density) * (1 - (1 - EDGE_SHARE) * t);
}

/** Puts the items in a random order from the given source (Fisher-Yates), so any leading part is an even sample of the whole. */
function shuffle<T>(items: T[], rng: Rng): void {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng.next() * (i + 1));
    const held = items[i];
    const other = items[j];
    if (held === undefined || other === undefined) continue;
    items[i] = other;
    items[j] = held;
  }
}
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function newSample(): GroundSample {
  return { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };
}

export function createVegetation(options: VegetationOptions): Vegetation {
  const { ground, noise, time } = options;
  const group = new Group();
  group.name = 'vegetation';

  // Live settings. Chunks are built once at full density; these only change which of their instances are drawn.
  let stoneRadius: number = HIGH_VEGETATION.drawDistanceMeters;
  let grassRadius: number = HIGH_VEGETATION.grassDrawDistanceMeters;
  let grassDensity: number = HIGH_VEGETATION.grassDensity;
  const fade: IUniform<Vector2> = { value: new Vector2(FADE_START_RATIO * grassRadius, grassRadius) };
  let offsets: { dx: number; dz: number }[] = [];
  let recount = true;
  const takeSettings = (vegetation: QualitySettings['vegetation']): void => {
    stoneRadius = vegetation.drawDistanceMeters;
    grassRadius = vegetation.grassDrawDistanceMeters;
    grassDensity = vegetation.grassDensity;
    fade.value.set(FADE_START_RATIO * grassRadius, grassRadius);
    const span = Math.ceil((Math.max(stoneRadius, grassRadius) + CHUNK) / CHUNK);
    const next: { dx: number; dz: number }[] = [];
    for (let dz = -span; dz <= span; dz += 1) for (let dx = -span; dx <= span; dx += 1) next.push({ dx, dz });
    next.sort((a, b) => Math.hypot(a.dx, a.dz) - Math.hypot(b.dx, b.dz));
    offsets = next;
    recount = true;
  };
  takeSettings(options.quality?.settings.vegetation ?? HIGH_VEGETATION);
  const stopQuality = options.quality?.subscribe((next) => takeSettings(next.vegetation));

  const grassGeometry = createGrassTuftGeometry(createRng(mixSeed(options.seed, 41, 0)), NEAR_TUFT_BLADES);
  // Far tuft: fewer blades, each wider so the patch still looks as full.
  const farGrassGeometry = createGrassTuftGeometry(createRng(mixSeed(options.seed, 43, 0)), FAR_TUFT_BLADES, NEAR_TUFT_BLADES / FAR_TUFT_BLADES);
  const grassMaterial = createPlantMaterial({ time, fadeStart: fade.value.x, fadeEnd: fade.value.y, fade, sway: 0.07, cloudNoise: noise.texture });

  const ownStoneGeometry = options.stoneGeometry === undefined ? new IcosahedronGeometry(0.5, 1) : undefined;
  const stoneGeometry = options.stoneGeometry ?? ownStoneGeometry ?? new IcosahedronGeometry(0.5, 1);
  const ownStoneMaterial = options.stoneMaterial === undefined ? new MeshStandardMaterial({ color: 0x77736c, roughness: 0.95, metalness: 0 }) : undefined;
  const stoneMaterial = options.stoneMaterial ?? ownStoneMaterial ?? new MeshStandardMaterial({ color: 0x77736c });

  const basesByChunk = new Map<string, TreeBase[]>();
  for (const base of ground.treeBases) {
    const key = `${Math.floor(base.x / CHUNK)},${Math.floor(base.z / CHUNK)}`;
    const list = basesByChunk.get(key);
    if (list === undefined) basesByChunk.set(key, [base]);
    else list.push(base);
  }

  const dummyPosition = new Vector3();
  const dummyQuaternion = new Quaternion();
  const dummyScale = new Vector3();
  const dummyEuler = new Euler();
  const compose = (x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number): Matrix4 => {
    dummyPosition.set(x, y, z);
    dummyEuler.set(0, yaw, 0);
    dummyQuaternion.setFromEuler(dummyEuler);
    dummyScale.set(sx, sy, sz);
    return new Matrix4().compose(dummyPosition, dummyQuaternion, dummyScale);
  };

  const finish = (geometry: BufferGeometry, material: Material, list: readonly Instance[], castShadow: boolean): InstancedMesh | undefined => {
    if (list.length === 0) return undefined;
    const mesh = new InstancedMesh(geometry, material, list.length);
    list.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix);
      mesh.setColorAt(i, item.color);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor !== null) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    mesh.computeBoundingSphere();
    return mesh;
  };

  const groundColor = new Color();
  const tint = (h: number, s: number, l: number, s2: GroundSample, mixIn: number): Color => {
    const color = new Color().setHSL(h, clamp01(s), clamp01(l), SRGBColorSpace);
    groundColor.setRGB(s2.r, s2.g, s2.b, SRGBColorSpace);
    return color.lerp(groundColor, mixIn);
  };

  // Jittered grid over a chunk: even coverage without visible rows.
  const forEachSpot = (context: ChunkContext, step: number, visit: (x: number, z: number) => void): void => {
    const count = Math.ceil(CHUNK / step);
    const x0 = context.cx * CHUNK;
    const z0 = context.cz * CHUNK;
    for (let iz = 0; iz < count; iz += 1) {
      for (let ix = 0; ix < count; ix += 1) {
        visit(x0 + (ix + context.rng.next()) * step, z0 + (iz + context.rng.next()) * step);
      }
    }
  };

  const toChunk = (context: ChunkContext, near: InstancedMesh | undefined, withFar: boolean): Chunk | undefined => {
    if (near === undefined) return undefined;
    let far: InstancedMesh | undefined;
    if (withFar) {
      // The far tuft draws the same instances: it shares the matrix and colour buffers of the near one.
      far = new InstancedMesh(farGrassGeometry, grassMaterial, near.count);
      far.instanceMatrix = near.instanceMatrix;
      far.instanceColor = near.instanceColor;
      far.castShadow = false;
      far.receiveShadow = true;
      far.matrixAutoUpdate = false;
      far.computeBoundingSphere();
      far.visible = false;
    }
    return { x0: context.cx * CHUNK, z0: context.cz * CHUNK, total: near.count, near, far };
  };

  const grassLayer = (context: ChunkContext): Chunk | undefined => {
    const { rng, sample } = context;
    const list: Instance[] = [];
    const add = (x: number, z: number, boost: number): void => {
      if (!ground.sample(x, z, sample) || sample.blocked || sample.water > 0.12 || sample.normalY < 0.72) return;
      const patch = noise.sample(2, x, z, 1 / 90);
      const thick = noise.sample(1, x, z, 1 / 37);
      const green = clamp01((sample.g - Math.max(sample.r, sample.b)) * 6);
      const luma = 0.299 * sample.r + 0.587 * sample.g + 0.114 * sample.b;
      const sand = smooth(0.55, 0.75, luma);
      let p = 0.62 + 0.38 * green + (patch - 0.5) * 0.7 + boost;
      p *= 1 - 0.85 * sand;
      p *= 1 - 0.55 * options.canopyAt(x, z);
      if (sample.nearRock) p *= 0.55;
      if (sample.normalY < 0.85) p *= 0.6;
      if (rng.next() > p) return;
      const dry = smooth(0.62, 0.9, patch) * 0.7;
      const height = rng.range(0.28, 0.5) * (0.8 + 0.5 * thick);
      const width = rng.range(0.9, 1.3);
      const color = tint(0.245 - 0.06 * dry + rng.range(-0.015, 0.015), 0.4 - 0.1 * dry, 0.34 + 0.05 * dry + rng.range(-0.04, 0.05), sample, 0.1);
      list.push({ matrix: compose(x, sample.height - 0.04, z, rng.next() * Math.PI * 2, width, height, width), color });
    };
    forEachSpot(context, 0.45 / Math.sqrt(options.density), (x, z) => add(x, z, 0));
    for (const base of context.bases) {
      for (let i = 0; i < 14; i += 1) {
        const angle = rng.next() * Math.PI * 2;
        const distance = base.radius + rng.range(0.25, 2.8);
        add(base.x + Math.cos(angle) * distance, base.z + Math.sin(angle) * distance, 0.45);
      }
    }
    // Random order, so drawing only the first n gives an even thinning of the chunk.
    shuffle(list, rng);
    return toChunk(context, finish(grassGeometry, grassMaterial, list, false), true);
  };

  const stoneLayer = (context: ChunkContext): Chunk | undefined => {
    const { rng, sample } = context;
    const list: Instance[] = [];
    const place = (x: number, z: number, scatter: number): void => {
      const size = 0.07 + 0.45 * Math.pow(rng.next(), 3) * scatter;
      const sy = rng.range(0.55, 0.9);
      const shade = rng.range(0.75, 1.1);
      const matrix = new Matrix4().compose(
        new Vector3(x, sample.height + size * sy * 0.12, z),
        new Quaternion().setFromEuler(new Euler(rng.range(-0.4, 0.4), rng.next() * Math.PI * 2, rng.range(-0.4, 0.4))),
        new Vector3(size * rng.range(0.8, 1.3), size * sy, size * rng.range(0.8, 1.3)),
      );
      list.push({ matrix, color: new Color(shade, shade, shade) });
    };
    forEachSpot(context, 2.4 / Math.sqrt(options.density), (x, z) => {
      if (!ground.sample(x, z, sample) || sample.blocked || sample.water > 0.1 || sample.normalY < 0.6) return;
      const chance = sample.nearRock ? 0.7 : sample.normalY < 0.9 ? 0.2 : 0.06;
      if (rng.next() > chance) return;
      place(x, z, sample.nearRock ? 1.25 : 0.8);
      if (sample.nearRock && rng.next() < 0.5) place(x + rng.range(-0.5, 0.5), z + rng.range(-0.5, 0.5), 0.6);
    });
    for (const base of context.bases) {
      const count = Math.floor(rng.next() * 3);
      for (let i = 0; i < count; i += 1) {
        const angle = rng.next() * Math.PI * 2;
        const distance = base.radius + rng.range(0.4, 2);
        const x = base.x + Math.cos(angle) * distance;
        const z = base.z + Math.sin(angle) * distance;
        if (ground.sample(x, z, sample) && !sample.blocked && sample.water < 0.1 && sample.normalY > 0.7) place(x, z, 0.6);
      }
    }
    return toChunk(context, finish(stoneGeometry, stoneMaterial, list, false), false);
  };

  const grass: Layer = { radius: () => grassRadius, build: grassLayer, chunks: new Map() };
  const stones: Layer = { radius: () => stoneRadius, build: stoneLayer, chunks: new Map() };
  const layers: readonly Layer[] = [grass, stones];

  const sample = newSample();
  const layerSeeds: readonly number[] = [101, 404];

  const build = (layer: Layer, seedSalt: number, cx: number, cz: number, key: string): void => {
    const context: ChunkContext = {
      cx,
      cz,
      rng: createRng(mixSeed(options.seed + seedSalt, cx, cz)),
      sample,
      bases: basesByChunk.get(key) ?? [],
    };
    const chunk = layer.build(context);
    layer.chunks.set(key, chunk ?? null);
    if (chunk !== undefined) {
      group.add(chunk.near);
      if (chunk.far !== undefined) group.add(chunk.far);
      recount = true;
    }
  };

  const removeChunk = (chunk: Chunk): void => {
    group.remove(chunk.near);
    chunk.near.dispose();
    if (chunk.far !== undefined) {
      group.remove(chunk.far);
      chunk.far.dispose();
    }
  };

  const removeFar = (px: number, pz: number): void => {
    for (const layer of layers) {
      const radius = layer.radius();
      for (const [key, chunk] of layer.chunks) {
        const [sx, sz] = key.split(',');
        const cx = Number(sx);
        const cz = Number(sz);
        const distance = Math.hypot((cx + 0.5) * CHUNK - px, (cz + 0.5) * CHUNK - pz);
        if (distance > radius + CHUNK * 1.4) {
          if (chunk !== null) removeChunk(chunk);
          layer.chunks.delete(key);
        }
      }
    }
  };

  /** Sets how many instances of each chunk are drawn, and which tuft the grass uses, from the distance to the camera. */
  const applyCounts = (px: number, pz: number): void => {
    for (const chunk of grass.chunks.values()) {
      if (chunk === null) continue;
      const nearest = distanceToChunk(px, pz, chunk.x0, chunk.z0);
      const count = Math.round(chunk.total * grassShare(nearest, grassRadius, grassDensity));
      const useFar = chunk.far !== undefined && nearest >= FAR_TUFT_FROM * grassRadius;
      chunk.near.count = useFar ? 0 : count;
      chunk.near.visible = !useFar && count > 0;
      if (chunk.far !== undefined) {
        chunk.far.count = useFar ? count : 0;
        chunk.far.visible = useFar && count > 0;
      }
    }
    // Stones are not thinned. They are shown out to the same reach at which they are built.
    for (const chunk of stones.chunks.values()) {
      if (chunk === null) continue;
      const centre = Math.hypot(chunk.x0 + CHUNK / 2 - px, chunk.z0 + CHUNK / 2 - pz);
      chunk.near.visible = centre <= stoneRadius + CHUNK * 0.71;
    }
  };

  let countedX = Number.NaN;
  let countedZ = Number.NaN;
  const recountIfNeeded = (px: number, pz: number): void => {
    if (!recount && Math.hypot(px - countedX, pz - countedZ) < MOVE_TO_RECOUNT) return;
    recount = false;
    countedX = px;
    countedZ = pz;
    applyCounts(px, pz);
  };

  let frame = 0;
  const run = (px: number, pz: number, budget: number): void => {
    const pcx = Math.floor(px / CHUNK);
    const pcz = Math.floor(pz / CHUNK);
    let left = budget;
    const maxRadius = Math.max(grassRadius, stoneRadius);
    for (const offset of offsets) {
      const cx = pcx + offset.dx;
      const cz = pcz + offset.dz;
      const distance = Math.hypot((cx + 0.5) * CHUNK - px, (cz + 0.5) * CHUNK - pz);
      if (distance > maxRadius + CHUNK * 0.71) continue;
      const key = `${cx},${cz}`;
      for (let i = 0; i < layers.length; i += 1) {
        const layer = layers[i];
        if (layer === undefined || layer.chunks.has(key) || distance > layer.radius() + CHUNK * 0.71) continue;
        if (left <= 0) return;
        build(layer, layerSeeds[i] ?? 0, cx, cz, key);
        left -= 1;
      }
    }
  };

  return {
    group,
    warmup(x: number, z: number): void {
      run(x, z, Number.POSITIVE_INFINITY);
      recount = true;
      recountIfNeeded(x, z);
    },
    update(x: number, z: number): void {
      frame += 1;
      if (frame % CLEANUP_EVERY === 0) removeFar(x, z);
      run(x, z, BUILDS_PER_UPDATE);
      recountIfNeeded(x, z);
    },
    dispose(): void {
      stopQuality?.();
      for (const layer of layers) {
        for (const chunk of layer.chunks.values()) {
          if (chunk === null) continue;
          chunk.near.dispose();
          chunk.far?.dispose();
        }
        layer.chunks.clear();
      }
      grassGeometry.dispose();
      farGrassGeometry.dispose();
      ownStoneGeometry?.dispose();
      grassMaterial.dispose();
      ownStoneMaterial?.dispose();
      group.clear();
    },
  };
}
