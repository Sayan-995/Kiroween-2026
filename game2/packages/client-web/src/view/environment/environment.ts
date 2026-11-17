import {
  Color,
  DirectionalLight,
  FogExp2,
  HemisphereLight,
  PCFShadowMap,
  PMREMGenerator,
  Scene,
  Vector3,
} from 'three';
import type { BufferGeometry, Camera, IUniform, Material, Mesh, Object3D, WebGLRenderer } from 'three';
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
import type { Forest } from './tree-forest.js';
import { loadTreeModels } from './tree-models.js';
import { enhanceBark, enhanceGround, enhanceLeaves, enhanceRock, isStandardMaterial } from './terrain-materials.js';
import type { TerrainShaderInputs } from './terrain-materials.js';
import { createVegetation } from './vegetation.js';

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
}

export interface Environment {
  update(deltaSeconds: number, camera: Camera, feet: { readonly x: number; readonly y: number; readonly z: number }): void;
  /** Lets characters and other moving things throw shadows. Safe to call repeatedly. */
  castShadowsFrom(root: Object3D): void;
  /** A bullet or other impact at a world point. Splashes if the point is on water. */
  impactAt(x: number, y: number, z: number): void;
  /** Debug: shows or hides the drawn trees. */
  toggleTrees(): void;
  /** Debug: switches the trees' shadows on or off. */
  toggleTreeShadows(): void;
  dispose(): void;
}

const SKY = { zenith: 0x2f6fc6, horizon: 0xbdd5ea, ground: 0x6d7d58, sun: 0xfff1d6 } as const;
const SUN_DIRECTION = new Vector3(0.55, 0.72, 0.42).normalize();
const FOG_DENSITY = 0.0026;
const TRUNK_MATERIALS: readonly string[] = ['Bark', 'Bark2'];
const LEAF_MATERIALS: readonly string[] = ['Leaves2', 'Leaves.001'];
const TREE_KINDS: readonly TreeKind[] = [
  { leaf: 'Leaves2', trunk: 'Bark2' },
  { leaf: 'Leaves.001', trunk: 'Bark' },
];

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

async function readGroundColor(doc: Document, url: string): Promise<{ width: number; height: number; data: Uint8ClampedArray } | undefined> {
  try {
    const response = await fetch(url);
    if (!response.ok) return undefined;
    const bitmap = await createImageBitmap(await response.blob());
    const bytes = readImageBytes(doc, bitmap, 1024);
    bitmap.close();
    return bytes;
  } catch {
    return undefined;
  }
}

/** Sky, haze, sunlight with shadows, better ground, tree and rock materials, and scattered plants. Visual only. */
export async function createEnvironment(options: EnvironmentOptions): Promise<Environment> {
  const { renderer, scene, terrain, doc } = options;
  const seed = options.seed ?? 20260;
  const extent = options.shadowExtent ?? 80;
  const shadowMapSize = options.shadowMapSize ?? 2048;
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
  renderer.toneMappingExposure = 1.0;

  // Sky dome, haze and a lighting environment captured from the sky itself.
  const sky = createSky(SKY, SUN_DIRECTION, noise.texture);
  scene.background = null;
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
  sun.castShadow = true;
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
      if (patched.has(material)) continue;
      patched.add(material);
      if (material.name === 'TerrainShader') enhanceGround(material, inputs);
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
  const colorImage = await readGroundColor(doc, `${options.assetBase}/terrain/textures/TerrainShader_baseColor.png`);
  const ground: GroundMap = buildGroundMap({
    root: terrain,
    bounds: mapBounds,
    cellSize: 0.5,
    colorImage,
    trunkMaterials: TRUNK_MATERIALS,
  });
  const stone = extractStone(terrain);
  const vegetation = createVegetation({
    ground,
    noise,
    time,
    seed,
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
  let treeShadows = true;
  try {
    const models = await loadTreeModels(`${options.assetBase}/trees/trees.glb`, doc, maxAnisotropy, time);
    forest = createTreeForest({ sites: layout.sites, models, seed });
    scene.add(forest.group);
    terrain.traverse((child) => {
      const mesh = child as Mesh;
      if (mesh.isMesh !== true) return;
      const name = materialsOf(mesh)[0]?.name ?? '';
      if (LEAF_MATERIALS.includes(name) || TRUNK_MATERIALS.includes(name)) mesh.visible = false;
    });
  } catch (cause) {
    console.warn(`Tree models not used: ${String(cause)}`);
  }

  // Light shafts, drifting pollen, and rings and splashes on the water.
  const atmosphere = createAtmosphere({
    sunDirection: SUN_DIRECTION,
    time,
    seed,
    anchors: layout.sites.map((site) => ({ x: site.x, y: site.y, z: site.z })),
  });
  scene.add(atmosphere.group);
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
  const texel = (2 * extent) / shadowMapSize;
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

  return {
    update(deltaSeconds, camera, feet): void {
      time.value += deltaSeconds;
      sky.setTime(time.value);
      sky.dome.position.copy(camera.position);
      follow(feet.x, feet.y, feet.z);
      vegetation.update(feet.x, feet.z);
      forest?.update(camera);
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
        else if (moved > 0.01 && time.value >= nextWadeRipple && moved < 5) {
          waterEffects.ripple(feet.x, waterSample.height, feet.z, 2.4, 0.6);
          nextWadeRipple = time.value + 0.42;
        }
      }
      wasWading = wading;
    },
    impactAt(x, y, z): void {
      if (waterAt(x, z) && Math.abs(y - waterSample.height) < 0.8) waterEffects.splash(x, waterSample.height, z);
    },
    toggleTrees(): void {
      treesShown = !treesShown;
      forest?.setVisible(treesShown);
    },
    toggleTreeShadows(): void {
      treeShadows = !treeShadows;
      forest?.setShadows(treeShadows);
    },
    castShadowsFrom(root): void {
      root.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh === true && !mesh.castShadow) mesh.castShadow = true;
      });
    },
    dispose(): void {
      vegetation.dispose();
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
