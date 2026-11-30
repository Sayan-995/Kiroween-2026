import {
  Color,
  DefaultLoadingManager,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  Mesh,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  Vector3,
} from 'three';
import type { BufferGeometry, Camera, IUniform, Material, MeshStandardMaterial, Object3D, WebGLRenderer } from 'three';
import { createAtmosphere } from './atmosphere.js';
import { buildGroundMap, readImageBytes } from './ground-map.js';
import type { GroundMap, GroundSample } from './ground-map.js';
import { installHaze } from './haze.js';
import { createWaterEffects } from './water-effects.js';
import { createBarkNormalMap } from './bark-normal.js';
import { createNoiseField } from './noise.js';
import { createTreeMask } from './tree-mask.js';
import { prepareTrees } from './tree-crowns.js';
import type { TreeKind } from './tree-crowns.js';
import { createSky } from './sky.js';
import { shrinkTexture } from './texture-size.js';
import { createTreeForest } from './tree-forest.js';
import { createTreeImpostors } from './tree-impostor.js';
import type { Forest, ForestDistances, ShadowArea } from './tree-forest.js';
import type { TreeImpostors } from './tree-impostor.js';
import { downloadTreeModels, loadTreeModels } from './tree-models.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { startEarly } from '../../start-early.js';
import {
  SEA_LEVEL_M,
  SEA_NONE_M,
  SEA_SHORE_M,
  createGroundShadowMaterial,
  createWaterBedMaterial,
  enhanceBark,
  enhanceGround,
  enhanceLeaves,
  enhanceRock,
  isStandardMaterial,
} from './terrain-materials.js';
import { buildWaterBedGeometry } from './water-bed.js';
import { createSea, loadSeaPack } from './sea.js';
import type { Sea, SeaPack } from './sea.js';
import type { BedSource } from './water-bed.js';
import type { TerrainShaderInputs } from './terrain-materials.js';
import { createShadowSchedule } from './shadow-schedule.js';
import { createVegetation } from './vegetation.js';
import type { QualitySettings } from '../../quality/quality-config.js';
import type { QualityController } from '../../quality/quality-controller.js';
import type { TextureSource } from '../texture-source.js';

export interface EnvironmentOptions {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  /** The loaded terrain model, already added to `scene`. */
  readonly terrain: Object3D;
  readonly bounds: { readonly min: { readonly x: number; readonly z: number }; readonly max: { readonly x: number; readonly z: number } };
  readonly doc: Document;
  /** Folder holding terrain/, for reading the ground colour picture. */
  readonly assetBase: string;
  /** Where the player starts, so the first frame already has plants around it. */
  readonly focus: { readonly x: number; readonly z: number };
  readonly seed?: number;
  /** Half-width in metres of the area around the player that gets sun shadows. */
  readonly shadowExtent?: number;
  /** Shadow map width in pixels. */
  readonly shadowMapSize?: number;
  /** 0 to 1. Scales how many plants are placed. */
  readonly plantDensity?: number;
  /** Where the tree level distances and the tree shadow setting come from. Followed live. Without it the High values are used. */
  readonly quality?: Pick<QualityController, 'settings' | 'subscribe'>;
  /** Source of the compressed tree textures. Without it the plain tree file is loaded. */
  readonly textures?: TextureSource;
  /** Downloads already started with `startEnvironmentDownloads`. Without them they start here. */
  readonly downloads?: EnvironmentDownloads;
  /**
   * The solid ground (the Collision_Mesh arrays), whose bed under the painted water is drawn below a see-through water
   * surface. Without it the water stays an opaque painted surface.
   */
  readonly collision?: BedSource;
}
/** The files the scenery reads, started early so that they download while other parts load. */
export interface EnvironmentDownloads {
  /** The ground colours for placing plants, or undefined when no picture could be read. */
  readonly groundColor: Promise<GroundColorImage | undefined>;
  readonly trees: Promise<GLTF>;
  /** The water pack (the slab and its pictures) for the sea; never fails (a missing part is left out). */
  readonly sea: Promise<SeaPack>;
}

export interface Environment {
  /** What the placed scenery knows about the ground (blocked spots, large water). Read-only, for tools such as the test route. */
  readonly ground: GroundMap;
  /** Where the trees stand. */
  readonly treeSites: readonly { readonly x: number; readonly z: number }[];
  /** `wadeRipples` false leaves out the rings that spread from the feet while wading (a form that moves under the surface). */
  update(deltaSeconds: number, camera: Camera, feet: { readonly x: number; readonly y: number; readonly z: number }, wadeRipples?: boolean): void;
  /** Lets characters and other moving things throw shadows. Safe to call repeatedly. */
  castShadowsFrom(root: Object3D): void;
  /** A bullet or other impact at a world point. Splashes if the point is on water. */
  impactAt(x: number, y: number, z: number): void;
  /**
   * A heavy landing whose blow reaches `radius` metres. In large water it makes a big splash and returns the water
   * surface height; on land it does nothing and returns undefined.
   */
  slamAt(x: number, y: number, z: number, radius: number): number | undefined;
  /** Height of the water surface over a point (the sea, or a lake that is higher), or undefined where no water covers it. */
  waterSurfaceAt(x: number, z: number): number | undefined;
  /** True when the point is among the leaves of a tree: over a crown on the map and not higher than the tallest tree. */
  insideCanopy(x: number, y: number, z: number): boolean;
  /** Debug: shows or hides the drawn trees. */
  toggleTrees(): void;
  /** Debug: switches the trees' shadows on or off. */
  toggleTreeShadows(): void;
  /** Settles when the real trees are in the scene, or could not be made (then the terrain model's own trees stay). */
  readonly treesReady: Promise<void>;
  dispose(): void;
}

const SKY = { zenith: 0x2f6fc6, horizon: 0xbdd5ea, ground: 0x6d7d58, sun: 0xfff1d6 } as const;
const SUN_DIRECTION = new Vector3(0.55, 0.72, 0.42).normalize();
const FOG_DENSITY = 0.0026;
/** How much of a spot a crown must cover (tree mask, 0..1) for the point to count as inside the leaves. */
const CANOPY_MIN_COVER = 0.5;
const TRUNK_MATERIALS: readonly string[] = ['Bark', 'Bark2'];
const LEAF_MATERIALS: readonly string[] = ['Leaves2', 'Leaves.001'];
const TREE_KINDS: readonly TreeKind[] = [
  { leaf: 'Leaves2', trunk: 'Bark2' },
  { leaf: 'Leaves.001', trunk: 'Bark' },
];

/** The value of the ground shader's water switch for a preset: 1 for the simple water, 0 for the full one. */
export function waterSimpleOf(settings: QualitySettings | undefined): number {
  return settings?.water === 'simple' ? 1 : 0;
}

/** The distances where trees change level and stop being drawn, from a preset. */
function treeDistancesOf(settings: QualitySettings): ForestDistances {
  return { detailed: settings.treeLod.detailedMeters, medium: settings.treeLod.mediumMeters, far: settings.treeLod.farMeters };
}

function materialsOf(mesh: Mesh): Material[] {
  return Array.isArray(mesh.material) ? mesh.material : [mesh.material];
}

/** The small loose rock in the terrain model, baked into world space and scaled to fit a unit box. */
function extractStone(root: Object3D): { geometry: BufferGeometry; material: Material } | undefined {
  const node = root.getObjectByName('Rock_9');
  let found: Mesh | undefined;
  node?.traverse((child) => {
    if (found === undefined && (child as Mesh).isMesh === true) found = child as Mesh;
  });
  if (found === undefined) return undefined;
  const mesh: Mesh = found;
  mesh.updateWorldMatrix(true, false);
  const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  if (box === null) return undefined;
  const size = box.getSize(new Vector3());
  const centre = box.getCenter(new Vector3());
  const largest = Math.max(size.x, size.y, size.z, 1e-6);
  geometry.translate(-centre.x, -centre.y, -centre.z);
  geometry.scale(1 / largest, 1 / largest, 1 / largest);
  const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
  return material === undefined ? undefined : { geometry, material };
}

/** The drawn bed under the water, or undefined without collision data or water. */
function createBed(
  collision: BedSource | undefined,
  ground: GroundMap,
  bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number },
  inputs: TerrainShaderInputs,
  waterSimple: IUniform<number>,
): { mesh: Mesh; dispose(): void } | undefined {
  if (collision === undefined) return undefined;
  const geometry = buildWaterBedGeometry({ collision, ground, bounds, maxSurfaceHeight: SEA_NONE_M, sea: { level: SEA_LEVEL_M, shore: SEA_SHORE_M } });
  if (geometry === undefined) return undefined;
  const material = createWaterBedMaterial(inputs, waterSimple);
  const mesh = new Mesh(geometry, material);
  mesh.name = 'water-bed';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return {
    mesh,
    dispose(): void {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}

export interface GroundColorImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}
async function readGroundColor(doc: Document, url: string): Promise<GroundColorImage | undefined> {
  try {
    // Through three's loading manager, so a file from a downloaded asset pack is read from memory.
    const response = await fetch(DefaultLoadingManager.resolveURL(url));
    if (!response.ok) return undefined;
    const bitmap = await createImageBitmap(await response.blob());
    const bytes = readImageBytes(doc, bitmap, 1024);
    bitmap.close();
    return bytes;
  } catch {
    return undefined;
  }
}

/** Starts the downloads of `createEnvironment`. Neither promise is reported as unhandled when the scenery is never built. */
export function startEnvironmentDownloads(assetBase: string, doc: Document, textures?: TextureSource, treesAfter?: Promise<void>): EnvironmentDownloads {
  // `pnpm assets:prepare` writes a 1024 pixel copy for this; without it the full picture is read and shrunk here.
  const groundTextures = `${assetBase}/terrain/textures`;
  return {
    groundColor: startEarly(async () => (await readGroundColor(doc, `${groundTextures}/TerrainShader_baseColor.ground-1024.png`)) ?? (await readGroundColor(doc, `${groundTextures}/TerrainShader_baseColor.png`))),
    // The tree file is in the extras pack: it is asked for once that pack is in, not before.
    trees: startEarly(async () => {
      await treesAfter;
      return downloadTreeModels(`${assetBase}/trees/trees.glb`, textures);
    }),
    sea: startEarly(() => loadSeaPack(assetBase)),
  };
}
/** Sky, haze, sunlight with shadows, better ground, tree and rock materials, and scattered plants. Visual only. */
export async function createEnvironment(options: EnvironmentOptions): Promise<Environment> {
  const { renderer, scene, terrain, doc } = options;
  const downloads = options.downloads ?? startEnvironmentDownloads(options.assetBase, doc, options.textures);
  const seed = options.seed ?? 20260;
  // Shadow size and map resolution come from the preset when there is one, and follow it live. The options are the fallback.
  const initialShadows = options.quality?.settings.shadows;
  let extent = initialShadows?.extentMeters ?? options.shadowExtent ?? 80;
  let shadowMapSize = initialShadows?.mapSize ?? options.shadowMapSize ?? 2048;
  const maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const noise = createNoiseField(256, seed);
  noise.texture.anisotropy = maxAnisotropy;
  noise.gradient.anisotropy = maxAnisotropy;
  const time: IUniform<number> = { value: 0 };

  // Trees: give leaf cards and trunks their shading data, and paint where they stand onto a map-sized picture.
  terrain.updateMatrixWorld(true);
  const layout = prepareTrees(terrain, TREE_KINDS, seed);
  const mapBounds = { minX: options.bounds.min.x, maxX: options.bounds.max.x, minZ: options.bounds.min.z, maxZ: options.bounds.max.z };
  const treeMask = createTreeMask({ layout, bounds: mapBounds, size: 1024 });
  const inputs: TerrainShaderInputs = { time, noise: noise.texture, gradient: noise.gradient, treeMask: treeMask.texture, treeMaskRect: treeMask.rect };

  // Renderer: soft shadows, daylight exposure.
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // The shadow map is drawn when the schedule says so (every frame on High), not on every render.
  const previousShadowAutoUpdate = renderer.shadowMap.autoUpdate;
  renderer.shadowMap.autoUpdate = false;
  const schedule = createShadowSchedule(initialShadows?.updateEveryFrames, initialShadows?.staleMeters);
  renderer.toneMappingExposure = 1.0;

  // Sky dome, haze and a lighting environment captured from the sky itself.
  const sky = createSky(SKY, SUN_DIRECTION, noise.texture);
  scene.background = null;
  sky.dome.name = 'sky-dome';
  scene.add(sky.dome);
  const restoreFog = installHaze(SUN_DIRECTION);
  scene.fog = new FogExp2(new Color(SKY.horizon), FOG_DENSITY);
  const probeScene = new Scene();
  probeScene.add(sky.createProbeDome());
  const pmrem = new PMREMGenerator(renderer);
  const environmentMap = pmrem.fromScene(probeScene, 0.02, 0.1, 200);
  pmrem.dispose();
  scene.environment = environmentMap.texture;
  scene.environmentIntensity = 0.55;

  // Light: a warm sun and a sky-and-grass fill.
  const hemisphere = new HemisphereLight(0xcfe2ff, 0x6c7a47, 1.05);
  scene.add(hemisphere);
  const sun = new DirectionalLight(SKY.sun, 3.1);
  sun.castShadow = initialShadows?.enabled ?? true;
  sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
  const shadowCamera = sun.shadow.camera;
  shadowCamera.left = -extent;
  shadowCamera.right = extent;
  shadowCamera.top = extent;
  shadowCamera.bottom = -extent;
  shadowCamera.near = 1;
  shadowCamera.far = 420;
  shadowCamera.updateProjectionMatrix();
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2;
  // Shadows keep some of the sunlight, so they do not turn black next to the sky-lit areas.
  sun.shadow.intensity = 0.62;
  scene.add(sun, sun.target);

  // 1 draws the cheaper water, 0 the full look (also when there is no preset). Followed live from the preset.
  const waterSimple: IUniform<number> = { value: waterSimpleOf(options.quality?.settings) };
  const stopWaterQuality = options.quality?.subscribe((next) => {
    waterSimple.value = waterSimpleOf(next);
  });

  // 1 once the bed under the water is drawn, which makes the painted water a see-through surface, and leaves the painted
  // sea to the sea plane.
  const seeThrough: IUniform<number> = { value: 0 };
  const seaOn: IUniform<number> = { value: 0 };
  const groundMeshes: Mesh[] = [];
  const groundMaterials = new Set<MeshStandardMaterial>();

  // Materials of the terrain model, found by name so a different model is simply left alone.
  const patched = new Set<Material>();
  terrain.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh !== true) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    for (const material of materialsOf(mesh)) {
      if (!isStandardMaterial(material)) continue;
      for (const map of [material.map, material.normalMap, material.roughnessMap]) {
        if (map !== null) map.anisotropy = maxAnisotropy;
      }
      if (material.name === 'TerrainShader' && !groundMeshes.includes(mesh)) groundMeshes.push(mesh);
      if (patched.has(material)) continue;
      patched.add(material);
      if (material.name === 'TerrainShader') {
        enhanceGround(material, inputs, waterSimple, seeThrough, seaOn);
        groundMaterials.add(material);
      }
      else if (material.name === 'Rock') enhanceRock(material, inputs);
      else if (LEAF_MATERIALS.includes(material.name)) enhanceLeaves(material, inputs);
      else if (TRUNK_MATERIALS.includes(material.name)) {
        if (material.map !== null) shrinkTexture(doc, material.map, 2048);
        const relief = material.map === null ? undefined : createBarkNormalMap(doc, material.map, 1024, 2.4, maxAnisotropy);
        enhanceBark(material, inputs, relief);
      }
    }
  });

  // Ground map for placing plants, then the plants.
  const colorImage = await downloads.groundColor;
  const ground: GroundMap = buildGroundMap({
    root: terrain,
    bounds: mapBounds,
    cellSize: 0.5,
    colorImage,
    trunkMaterials: TRUNK_MATERIALS,
  });

  // The bed under the water, from the solid ground, so whatever stands in the water shows through the surface.
  const bed = createBed(options.collision, ground, mapBounds, inputs, waterSimple);
  // The sea: the water pack's slab over the map, its top at sea level. Over the island it is only seen where the ground
  // leaves the painted sea to it (with the bed); otherwise the painted sea stays in front of it.
  const sea: Sea | undefined = createSea({ inputs, waterSimple, bounds: mapBounds, level: SEA_LEVEL_M, pack: await downloads.sea });
  if (sea !== undefined) scene.add(sea.root);
  if (bed !== undefined) {
    scene.add(bed.mesh);
    seeThrough.value = 1;
    // Without the slab the ground keeps drawing its painted sea, see-through over the bed.
    seaOn.value = sea === undefined ? 0 : 1;
    // The ground is blended now. It is drawn first among the blended things, so the water rings and the light shafts
    // still land on top of it, and its water throws no shadow.
    for (const material of groundMaterials) {
      material.transparent = true;
      material.needsUpdate = true;
    }
    for (const mesh of groundMeshes) {
      mesh.renderOrder = -1;
      const material = materialsOf(mesh)[0];
      mesh.customDepthMaterial = createGroundShadowMaterial(material !== undefined && isStandardMaterial(material) ? material.map : null);
    }
  }
  const stone = extractStone(terrain);
  const vegetation = createVegetation({
    ground,
    noise,
    time,
    seed,
    ...(options.quality === undefined ? {} : { quality: options.quality }),
    stoneGeometry: stone?.geometry,
    stoneMaterial: stone?.material,
    density: Math.min(1, Math.max(0.2, options.plantDensity ?? 1)),
    canopyAt: treeMask.canopyAt,
  });
  scene.add(vegetation.group);
  vegetation.warmup(options.focus.x, options.focus.z);

  // Real trees in place of the model's flat leaf cards. If the tree file is missing, the model's own trees stay.
  let forest: Forest | undefined;
  let treesShown = true;
  // Tree shadows need both the preset and the debug switch (F7).
  let presetTreeShadows = initialShadows === undefined ? true : initialShadows.enabled && initialShadows.treeShadows;
  let debugTreeShadows = true;
  let stopQuality: (() => void) | undefined;
  let disposed = false;
  // The tree file comes with the background download pack, so the island does not wait for it: until the real trees
  // are in, the terrain model's own trees are drawn.
  const plantTrees = async (): Promise<void> => {
    const models = await loadTreeModels(downloads.trees, doc, maxAnisotropy, time);
    if (disposed) return;
    // Far trees are crossed quads textured from a picture of each tree made now. If that is not possible the simplest mesh level stays.
    let impostors: TreeImpostors | undefined;
    try {
      impostors = createTreeImpostors({ renderer, models, anisotropy: maxAnisotropy });
    } catch (cause) {
      console.warn(`Tree impostors not used: ${String(cause)}`);
    }
    const settings = options.quality?.settings;
    const created = createTreeForest({
      sites: layout.sites,
      models,
      seed,
      ...(impostors === undefined ? {} : { impostors }),
      ...(settings === undefined ? {} : { distances: treeDistancesOf(settings) }),
    });
    forest = created;
    created.setShadows(presetTreeShadows && debugTreeShadows);
    created.setVisible(treesShown);
    stopQuality = options.quality?.subscribe((next) => {
      created.setDistances(treeDistancesOf(next));
      presetTreeShadows = next.shadows.enabled && next.shadows.treeShadows;
      created.setShadows(presetTreeShadows && debugTreeShadows);
    });
    scene.add(created.group);
    terrain.traverse((child) => {
      const mesh = child as Mesh;
      if (mesh.isMesh !== true) return;
      const name = materialsOf(mesh)[0]?.name ?? '';
      if (LEAF_MATERIALS.includes(name) || TRUNK_MATERIALS.includes(name)) mesh.visible = false;
    });
    // The new trees change what the sun's shadow map holds.
    renderer.shadowMap.needsUpdate = true;
  };
  const treesReady = plantTrees().catch((cause: unknown) => console.warn(`Tree models not used: ${String(cause)}`));

  // Light shafts, drifting pollen, and rings and splashes on the water.
  const atmosphere = createAtmosphere({
    sunDirection: SUN_DIRECTION,
    time,
    seed,
    anchors: layout.sites.map((site) => ({ x: site.x, y: site.y, z: site.z })),
  });
  scene.add(atmosphere.group);
  const canopySample: GroundSample = { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };
  const tallestTree = layout.sites.reduce((tallest, site) => Math.max(tallest, site.height), 0);
  const waterEffects = createWaterEffects(time, seed);
  scene.add(waterEffects.group);
  const waterSample: GroundSample = { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };
  // Splashes and rings are for the sea and other big water, not for the small pools on the hills.
  const waterAt = (x: number, z: number): boolean => ground.sample(x, z, waterSample) && waterSample.water > 0.6 && ground.inLargeWater(x, z);
  let lastFeetX = options.focus.x;
  let lastFeetZ = options.focus.z;
  let wasWading = false;
  let nextWadeRipple = 0;

  // The shadow box follows the player
  // The shadow box follows the player in whole shadow-map texels, so shadow edges do not crawl.
  let texel = (2 * extent) / shadowMapSize;
  const lightDirection = SUN_DIRECTION.clone();
  const right = new Vector3(0, 1, 0).cross(lightDirection).normalize();
  const up = lightDirection.clone().cross(right).normalize();
  const centre = new Vector3();
  const follow = (x: number, y: number, z: number): void => {
    centre.set(x, y, z);
    const r = Math.round(centre.dot(right) / texel) * texel;
    const u = Math.round(centre.dot(up) / texel) * texel;
    const l = centre.dot(lightDirection);
    centre.set(0, 0, 0).addScaledVector(right, r).addScaledVector(up, u).addScaledVector(lightDirection, l);
    sun.target.position.copy(centre);
    sun.position.copy(centre).addScaledVector(lightDirection, 200);
    sun.target.updateMatrixWorld();
  };
  follow(options.focus.x, 0, options.focus.z);
  // Where the shadow map lies, for the trees. The vectors and the centre are the live ones, so this object is made once.
  const shadowArea: { -readonly [K in keyof ShadowArea]: ShadowArea[K] } = { centre: sun.target.position, right, up, halfWidth: extent };

  // Characters and other movers that were handed over, so their shadow setting can change live.
  const shadowCasters = new Set<Object3D>();
  let characterShadows = initialShadows === undefined ? true : initialShadows.enabled && initialShadows.characterShadows;
  const applyCharacterShadows = (root: Object3D): void => {
    root.traverse((child) => {
      const mesh = child as Mesh;
      if (mesh.isMesh === true && mesh.castShadow !== characterShadows) mesh.castShadow = characterShadows;
    });
  };

  /** Takes over the shadow fields of a preset: area, map resolution, redraw rate, and whether characters cast. */
  const applyShadowSettings = (shadows: QualitySettings['shadows']): void => {
    sun.castShadow = shadows.enabled;
    characterShadows = shadows.enabled && shadows.characterShadows;
    for (const root of shadowCasters) applyCharacterShadows(root);
    schedule.configure(shadows.updateEveryFrames, shadows.staleMeters);
    schedule.invalidate();
    if (shadows.extentMeters !== extent) {
      extent = shadows.extentMeters;
      shadowCamera.left = -extent;
      shadowCamera.right = extent;
      shadowCamera.top = extent;
      shadowCamera.bottom = -extent;
      shadowCamera.updateProjectionMatrix();
      shadowArea.halfWidth = extent;
    }
    if (shadows.mapSize !== shadowMapSize) {
      shadowMapSize = shadows.mapSize;
      sun.shadow.mapSize.set(shadowMapSize, shadowMapSize);
      // The map is made again at the new size on the next draw.
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    texel = (2 * extent) / shadowMapSize;
    follow(shadowArea.centre.x, shadowArea.centre.y, shadowArea.centre.z);
  };
  const stopShadowQuality = options.quality?.subscribe((next) => applyShadowSettings(next.shadows));
  return {
    ground,
    treeSites: layout.sites,
    treesReady,
    update(deltaSeconds, camera, feet, wadeRipples = true): void {
      time.value += deltaSeconds;
      sky.setTime(time.value);
      sky.dome.position.copy(camera.position);
      follow(feet.x, feet.y, feet.z);
      if (sun.castShadow && schedule.due(centre.x, centre.y, centre.z, lightDirection.x, lightDirection.y, lightDirection.z)) renderer.shadowMap.needsUpdate = true;
      vegetation.update(feet.x, feet.z);
      forest?.update(camera, shadowArea);
      const viewHeight = options.renderer.domElement.height;
      atmosphere.update(camera, viewHeight);
      waterEffects.setViewHeight(viewHeight);

      // Wading: rings spread from the feet while moving through water, and a splash when stepping in.
      const wading = waterAt(feet.x, feet.z) && Math.abs(feet.y - waterSample.height) < 1.2;
      const moved = Math.hypot(feet.x - lastFeetX, feet.z - lastFeetZ);
      lastFeetX = feet.x;
      lastFeetZ = feet.z;
      if (wading) {
        if (!wasWading && moved < 5) waterEffects.splash(feet.x, waterSample.height, feet.z);
        else if (wadeRipples && moved > 0.01 && time.value >= nextWadeRipple && moved < 5) {
          waterEffects.ripple(feet.x, waterSample.height, feet.z, 2.4, 0.6);
          nextWadeRipple = time.value + 0.42;
        }
      }
      wasWading = wading;
    },
    impactAt(x, y, z): void {
      // Under the water the solid ground is a bed up to about a metre below the drawn surface (see config/collision-set.json),
      // so a bullet that stops there splashes on the surface above it.
      if (waterAt(x, z) && y < waterSample.height + 0.8 && y > waterSample.height - 1.6) waterEffects.splash(x, waterSample.height, z);
    },
    slamAt(x, y, z, radius): number | undefined {
      // Feet a little above the surface still splash, and so do feet on the bed of water up to about a body deep.
      if (!waterAt(x, z) || y > waterSample.height + 0.8 || y < waterSample.height - 3) return undefined;
      waterEffects.splash(x, waterSample.height, z, radius / 1.8);
      return waterSample.height;
    },
    waterSurfaceAt(x, z): number | undefined {
      const lake = waterAt(x, z) ? waterSample.height : undefined;
      const seaLevel = sea === undefined ? undefined : SEA_LEVEL_M;
      if (lake === undefined) return seaLevel;
      return seaLevel === undefined ? lake : Math.max(lake, seaLevel);
    },
    insideCanopy(x, y, z): boolean {
      if (treeMask.canopyAt(x, z) < CANOPY_MIN_COVER || !ground.sample(x, z, canopySample)) return false;
      return y <= canopySample.height + tallestTree;
    },
    toggleTrees(): void {
      treesShown = !treesShown;
      forest?.setVisible(treesShown);
    },
    toggleTreeShadows(): void {
      debugTreeShadows = !debugTreeShadows;
      forest?.setShadows(presetTreeShadows && debugTreeShadows);
    },
    castShadowsFrom(root): void {
      shadowCasters.add(root);
      applyCharacterShadows(root);
    },
    dispose(): void {
      disposed = true;
      stopQuality?.();
      stopWaterQuality?.();
      stopShadowQuality?.();
      renderer.shadowMap.autoUpdate = previousShadowAutoUpdate;
      vegetation.dispose();
      bed?.dispose();
      sea?.dispose();
      for (const mesh of groundMeshes) mesh.customDepthMaterial?.dispose();
      forest?.dispose();
      atmosphere.dispose();
      waterEffects.dispose();
      restoreFog();
      scene.remove(vegetation.group, sky.dome, sun, sun.target, hemisphere);
      sky.dispose();
      environmentMap.dispose();
      noise.texture.dispose();
      noise.gradient.dispose();
      treeMask.texture.dispose();
      sun.shadow.dispose();
      stone?.geometry.dispose();
    },
  };
}
