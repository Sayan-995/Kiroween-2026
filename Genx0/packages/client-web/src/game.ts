import type { ActorEvent, Bounds3, ByteSource, Clock, FormId, InputFrame, MovementConfig, PhysicsWorld, PhysicsWorldFactory, PlayerState, RayHit, Vec3 } from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';
import { DEFAULT_RULE_NUMBERS, hitDamage } from '@game2/match-app';
import { DEFAULT_WEAPON_CONFIG, chargedLaunch, createFormedPlayerSim, createStepAccumulator, createWeaponSim, findActorHit, flatJumpDistance, isSprinting, MIN_DIVE_ANGLE, predictLanding, resolveSpawn } from '@game2/sim';
import type { FormedPlayerSim, TransformResult, WeaponEvent, WeaponState } from '@game2/sim';
import { readCollisionFile } from '@game2/terrain-assets';
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  HemisphereLight,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Mesh, Object3D } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createActorRegistry } from './actors/actor-registry.js';
import type { ActorRegistry } from './actors/actor-registry.js';
import { createFormSounds } from './audio/form-sounds.js';
import { REACH, createOthersSounds } from './audio/others-sounds.js';
import { hear } from './audio/stance.js';
import { createSoundDirector } from './audio/sound-director.js';
import type { SoundPlayer } from './audio/sound-player.js';
import { createChaseCamera } from './camera/chase-camera.js';
import { createFppCamera } from './camera/fpp-camera.js';
import { createViewBlend } from './camera/view-blend.js';
import { DEFAULT_CLIENT_OPTIONS, validateClientOptions } from './client-options.js';
import type { ClientOptions } from './client-options.js';
import { animalOptions } from './forms/animal-choice.js';
import { createAnimalWheel } from './forms/animal-wheel.js';
import { characterObstacles } from './forms/character-obstacles.js';
import { createBiteAttack } from './forms/bite-attack.js';
import { createDiveAttack } from './forms/dive-attack.js';
import { createSlamAttack } from './forms/slam-attack.js';
import { loadFormBodies } from './forms/form-bodies.js';
import { loadForms } from './forms/forms-config.js';
import { WHEEL_RADIUS_PX, createAnimalWheelView } from './hud/animal-wheel.js';
import { createCreditsPanel } from './hud/credits-panel.js';
import { createGearButton } from './hud/gear-button.js';
import { createHud } from './hud/hud.js';
import { createPlayerPanel } from './hud/player-panel.js';
import { createSettingsPanel } from './hud/settings-panel.js';
import { FIRST_RUN_PRESET } from './quality/quality-preferences.js';
import type { QualityController } from './quality/quality-controller.js';
import { createPlayerInput } from './input/player-input.js';
import type { ModeContext } from './modes/game-mode.js';
import { createBiteMarker } from './view/bite-marker.js';
import { createCollisionOverlay } from './view/collision-overlay.js';
import type { BodyFactory } from './view/character/actor-body.js';
import { loadCharacterAssets } from './view/character/character-assets.js';
import { createSoldierBodyFactory } from './view/character/soldier-body.js';
import { loadRifleAsset } from './view/character/rifle-asset.js';
import type { RifleAsset } from './view/character/rifle-asset.js';
import { createEnvironment, startEnvironmentDownloads } from './view/environment/environment.js';
import type { Environment } from './view/environment/environment.js';
import { createImpactEffects } from './view/impact-effects.js';
import { createLandingMarker } from './view/landing-marker.js';
import { createMenuCamera } from './view/menu-camera.js';
import type { MenuCamera, MenuOrbit } from './view/menu-camera.js';
import { createPostProcessing } from './view/post-processing.js';
import type { PostProcessing } from './view/post-processing.js';
import { createRenderStats, formatRenderStats } from './view/render-stats.js';
import { createFrameTimer, formatFrameTiming } from './view/frame-timing.js';
import type { TimerGl } from './view/frame-timing.js';
import { createCompass } from './hud/compass.js';
import { createMiniMap } from './hud/mini-map.js';
import type { MapPainter } from './hud/mini-map.js';
import { createShotTracers } from './view/shot-tracers.js';
import { createTestRoute, resolveTestSpots } from './view/test-route.js';
import type { TestRoute, TestRouteConfig, TestSpot } from './view/test-route.js';
import type { GroundSample } from './view/environment/ground-map.js';
import { createTransformSky, downloadTransformSky } from './view/transform-sky.js';
import { warmUpFirstUse } from './view/warm-up.js';
import type { TransformSky } from './view/transform-sky.js';
import { loadTerrainView } from './view/terrain-view.js';
import { createTextureSource } from './view/texture-source.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { loadViewmodel } from './view/viewmodel.js';
import type { Viewmodel } from './view/viewmodel.js';
import type { LoadReporter } from './hud/load-progress.js';
import type { EntrancePanels } from './hud/panel-handle.js';
import type { ChosenMode } from './modes/game-mode.js';
import type { VolumeControl } from './audio/volume.js';
import { createVolumeControl } from './audio/volume.js';
import type { QualityPresetName } from './quality/quality-config.js';
import { stageNameAt } from './start/entrance-theme.js';

export interface GameDeps {
  readonly win: Window;
  readonly doc: Document;
  readonly canvas: HTMLCanvasElement;
  readonly hudRoot: HTMLElement;
  /** Reads the Collision_File (terrain.collision.json and .bin). */
  readonly bytes: ByteSource;
  readonly clock: Clock;
  readonly worldFactory: PhysicsWorldFactory;
  readonly movementConfig: MovementConfig;
  readonly spawnPoint: { readonly x: number; readonly z: number };
  /**
   * Offline (the NPC) or match (other players). Everything else in the loop is shared. The island loads while the
   * player is still choosing (start screen, lobby), and the game starts once both are done. Undefined: nothing to play.
   */
  readonly mode: Promise<ChosenMode | undefined>;
  /** Picks the next mode once the player has left one and is back on Home. Without it, leaving leaves the island on screen. */
  readonly nextMode?: () => Promise<ChosenMode | undefined>;
  /** The loudness chosen in Settings. Without it the client options' master volume is used and does not change. */
  readonly volume?: VolumeControl;
  /** What Reset to defaults in Settings puts back. Default: Medium and the client options' master volume. */
  readonly settingsDefaults?: { readonly preset: QualityPresetName; readonly volume: number };
  /** Makes the sound player. `warn` shows a non-fatal problem, such as a sound file that failed to load. */
  readonly createSoundPlayer: (settings: { readonly masterVolume: number; readonly warn: (message: string) => void }) => SoundPlayer;
  readonly options?: ClientOptions;
  /** The chosen quality preset. The game reads its settings (for now the render scale) and follows later changes. */
  readonly quality: QualityController;
  /** The fixed views F9 jumps to, for comparing frame cost on the same view. Only used in offline mode. */
  readonly testRoute?: TestRouteConfig;
  /** Told how far loading has got, and when the game starts or loading fails. */
  readonly loader?: LoadReporter;
  /**
   * Settles when the pack holding the third-person characters, the rifle, the animals, the trees and the transformation
   * picture is in, or has failed. Those files are asked for after it, so they never load one by one beside the pack.
   * Without it they are asked for at once. The game waits for them before it starts either way.
   */
  readonly extrasReady?: Promise<void>;
  /** The visitor asked for less motion: the menu camera holds still instead of orbiting. Default: false. */
  readonly reducedMotion?: boolean;
  /** Where the menu camera circles (`config/menu-camera.json`). Default: `DEFAULT_MENU_ORBIT`. */
  readonly menuOrbit?: MenuOrbit;
  /** Called once, when the menu camera has drawn its first frame of the island. */
  readonly onBackdropReady?: () => void;
  /** Called once, after the first frame of the real game loop has been drawn (the entrance lowers its black dip then). */
  readonly onFirstFrame?: () => void;
  /** Called once, when the Settings and Credits panels exist, so the entrance can open them. */
  readonly onPanels?: (panels: EntrancePanels) => void;
}

export interface GameHandle {
  dispose(): void;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** How far below its start a ray looks for the ground under a body part or the bite marker (metres). */
const GROUND_PROBE_DEPTH = 4;

/**
 * Lets a load run from now on, to be awaited later where its result is used; awaiting it still throws its failure.
 * A load that is never awaited because startup stopped early does not report an unhandled rejection.
 */
function startEarly<T>(load: Promise<T>): Promise<T> {
  load.catch(() => undefined);
  return load;
}

/**
 * Lets the page handle input, network messages and drawing before the next heavy loading step, so the start screen and
 * the lobby stay usable while the island loads behind them. A message channel is used because, unlike a timer, it is
 * not slowed down when the tab is in the background.
 */
function yieldToPage(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

/** Height of the ground under the island centre, found with a ray from above; the lowest point when the ray misses. */
function groundAtCenter(world: PhysicsWorld, bounds: Bounds3): number {
  const x = (bounds.min.x + bounds.max.x) / 2;
  const z = (bounds.min.z + bounds.max.z) / 2;
  const hit = world.raycast({ x, y: bounds.max.y + 1, z }, { x: 0, y: -1, z: 0 }, bounds.max.y - bounds.min.y + 2);
  return hit === null ? bounds.min.y : hit.point.y;
}

/**
 * Loads the island, then wires the simulation, the physics, the first-person views and the input into one fixed-step
 * game loop. Everything that does not depend on the mode loads first, while the player is still choosing the mode.
 */
export async function startGame(deps: GameDeps): Promise<GameHandle | undefined> {
  const { win, doc, canvas, clock, movementConfig } = deps;
  const options = deps.options ?? DEFAULT_CLIENT_OPTIONS;
  const hud = createHud(doc, deps.hudRoot);
  // The forms (soldier, eagle, ...) and their numbers. A bad config leaves only the soldier and says why.
  const loadedForms = loadForms(movementConfig);
  const forms = loadedForms.registry;
  for (const warning of loadedForms.warnings) hud.addWarning(warning);
  const formCredits = forms.ids().flatMap((id) => {
    const asset = forms.spec(id).asset;
    return asset === undefined ? [] : [{ label: id, url: `${options.assetBase}/${asset.folder}/license.txt` }];
  });
  const creditsPanel = createCreditsPanel(doc, deps.hudRoot, [
    { label: 'Terrain', url: `${options.assetBase}/terrain/license.txt` },
    { label: 'First-person weapon', url: `${options.assetBase}/fpp/license.txt` },
    { label: 'Third-person character', url: `${options.assetBase}/tpp/license.txt` },
    { label: 'Trees', url: `${options.assetBase}/trees/license.txt` },
    { label: 'Water', url: `${options.assetBase}/water/license.txt` },
    { label: 'Sounds', url: `${options.assetBase}/audio/license.txt` },
    ...formCredits,
  ]);

  const compass = createCompass(doc, deps.hudRoot, 8);

  const problems = validateClientOptions(options);
  if (problems.length > 0) {
    deps.loader?.dispose();
    hud.fatal(`Invalid client options: ${problems.join('; ')}`);
    return undefined;
  }

  deps.loader?.setProgress(0.12, stageNameAt(0.12), 'Configuring WebGL 2.0 ACES tone mapping & postprocessing...');

  // Renderer with two layers: the world, then the weapon on top (so it never clips into walls).
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(win.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.autoClear = false;

  const scene = new Scene();
  // The sky, sun, haze and shadows of the world scene come from the environment (created once the terrain is loaded).
  // The weapon scene keeps its own studio lighting below.
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

  const viewScene = new Scene();
  viewScene.environment = environment;
  viewScene.environmentIntensity = 1;
  viewScene.add(new AmbientLight(0xffffff, 0.6));
  const viewLight = new DirectionalLight(0xffffff, 2);
  viewLight.position.set(0.5, 1, 0.8);
  viewScene.add(viewLight);

  const camera = new PerspectiveCamera(options.fovDeg, 1, 0.05, 2500);
  const viewCamera = new PerspectiveCamera(options.viewmodelFovDeg, 1, 0.005, 10);
  const quality = deps.quality;
  // The menu is drawn light: Low at full render scale until a mode is chosen. The player's choice is kept.
  let releaseMenuQuality = quality.hold('low', 1);
  // The world is drawn at a fraction of the canvas size and scaled up; the HUD is DOM on top of the canvas and the weapon is drawn after the world, both at full size.
  const post = createPostProcessing(renderer, scene, camera, win.innerWidth, win.innerHeight, quality.renderScale, quality.settings.bloom);
  const stopQuality = quality.subscribe(() => {
    post.setRenderScale(quality.renderScale);
    post.setBloomAllowed(quality.settings.bloom);
  });
  const volume = deps.volume ?? createVolumeControl(options.masterVolume);
  const settingsPanel = createSettingsPanel(doc, deps.hudRoot, { quality, volume, defaults: deps.settingsDefaults ?? { preset: FIRST_RUN_PRESET, volume: options.masterVolume } });
  // One panel at a time: opening one closes the other.
  settingsPanel.onOpen(() => creditsPanel.close());
  creditsPanel.onOpen(() => settingsPanel.close());
  // Bottom right in a game; the entrance hides it with the other HUD pieces.
  const gear = createGearButton(doc, deps.hudRoot, () => settingsPanel.open());
  deps.onPanels?.({ settings: settingsPanel, credits: creditsPanel });
  const resize = (): void => {
    renderer.setSize(win.innerWidth, win.innerHeight, false);
    post.resize(win.innerWidth, win.innerHeight);
    const aspect = win.innerWidth / Math.max(1, win.innerHeight);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    viewCamera.aspect = aspect;
    viewCamera.updateProjectionMatrix();
  };
  resize();
  win.addEventListener('resize', resize);

  // GPU-compressed textures and meshopt-compressed models made by `pnpm assets:prepare`, with the plain files as the fallback.
  // The transcoder is served by the game; the mesh decoder is part of three (WebAssembly inside the script, no extra file).
  const textures = createTextureSource({
    renderer,
    transcoderPath: `${options.assetBase}/basis/`,
    enabled: options.compressedTextures,
    warn: (message) => console.warn(message),
    ...(options.compressedMeshes ? { meshDecoder: MeshoptDecoder } : {}),
  });

  // Every model and picture starts downloading now, side by side instead of one after the other. Each is awaited
  // below where it is used, in the same order as before.
  // The parts in the background download pack are asked for once it is in, so they never load file by file beside it.
  const extrasReady = (deps.extrasReady ?? Promise.resolve()).catch(() => undefined);
  const afterExtras = <T>(load: () => Promise<T>): Promise<T> => startEarly(extrasReady.then(load));
  const sceneryDownloads = startEnvironmentDownloads(options.assetBase, doc, textures, extrasReady);
  const terrainUrl = `${options.assetBase}/terrain/scene.gltf`;
  const terrainLoad = startEarly(loadTerrainView(terrainUrl, textures));
  const collisionLoad = startEarly(readCollisionFile(deps.bytes, 'terrain.collision.json'));
  const viewmodelLoad = startEarly(loadViewmodel(`${options.assetBase}/fpp/weapon.fbx`, { warn: (message) => hud.addWarning(message), textures }));
  const characterLoad = afterExtras(() => loadCharacterAssets({ baseUrl: `${options.assetBase}/tpp` }));
  const rifleLoad = afterExtras(() => loadRifleAsset({ baseUrl: `${options.assetBase}/m16`, textures }));
  // The animals' bodies. The soldier's body is made from the character and the rifle when both are in.
  // The scenery and the physics world are made later; a body asks them only once the game runs.
  /** Plays one of Kong's steps where a drawn foot of his lands; set once the sound is made. */
  let kongFootstep: ((feet: Vec3) => void) | undefined;
  const animalBodiesLoad = afterExtras(() =>
    loadFormBodies(forms, undefined, options.assetBase, textures, {
      onFootstep: (feet) => kongFootstep?.(feet),
      slamWater: (x, y, z, radius) => scenery?.slamAt(x, y, z, radius),
      secondsToLanding: (feet, velocity, gravity, airAcceleration) => predictLanding(world, feet, velocity, gravity, airAcceleration)?.seconds,
    }),
  );
  const transformSkyLoad = afterExtras(() => createTransformSky(scene, downloadTransformSky(`${options.assetBase}/transform/panorama.jpeg`, textures), forms.transform.effectSeconds));
  const rifleOrNothing: Promise<RifleAsset | undefined> = rifleLoad.catch((cause: unknown) => {
    hud.addWarning(`Rifle model failed to load: ${String(cause)}`);
    return undefined;
  });

  // Terrain (visual). Without it nothing starts.
  deps.loader?.setProgress(0.28, stageNameAt(0.28), 'Parsing 3D terrain glTF & KTX2 surface textures...');
  let terrainView: Object3D;
  try {
    terrainView = await terrainLoad;
    scene.add(terrainView);
  } catch (cause) {
    deps.loader?.dispose();
    hud.fatal(`Could not load ${terrainUrl}: ${String(cause)}`);
    textures.dispose();
    renderer.dispose();
    return undefined;
  }

  // Collision data and physics.
  deps.loader?.setProgress(0.48, stageNameAt(0.48), 'Generating spatial BVH trimesh (102,683 triangles)...');
  await yieldToPage();
  const file = await collisionLoad;
  if (!file.ok) {
    deps.loader?.dispose();
    hud.fatal(`Collision data error (${file.error.field}): ${file.error.message}`);
    textures.dispose();
    renderer.dispose();
    return undefined;
  }
  const { mesh, manifest } = file.value;
  await yieldToPage();
  const created = await deps.worldFactory.create(mesh);
  if (!created.ok) {
    deps.loader?.dispose();
    hud.fatal(`Physics error: ${created.error.message}`);
    textures.dispose();
    renderer.dispose();
    return undefined;
  }
  const world = created.value;
  const spawn = resolveSpawn(world, mesh.bounds, deps.spawnPoint, movementConfig);
  if (!spawn.ok) {
    deps.loader?.dispose();
    hud.fatal(`Spawn error: ${spawn.error.message}`);
    world.dispose();
    textures.dispose();
    renderer.dispose();
    return undefined;
  }

  // Look of the world: sky, haze, sun and shadows, ground and foliage materials, scattered plants. The game plays without it.
  deps.loader?.setProgress(0.66, stageNameAt(0.66), 'Generating dynamic atmospheric haze, sun shadows & flora...');
  await yieldToPage();
  let scenery: Environment | undefined;
  try {
    scenery = await createEnvironment({
      renderer,
      scene,
      terrain: terrainView,
      bounds: mesh.bounds,
      doc,
      assetBase: options.assetBase,
      focus: { x: spawn.value.x, z: spawn.value.z },
      quality,
      textures,
      downloads: sceneryDownloads,
      collision: mesh,
    });
  } catch (cause) {
    hud.addWarning(`Scenery failed to load: ${String(cause)}`);
    scene.background = new Color(0x87b4e0);
    scene.add(new HemisphereLight(0xdfeaff, 0x556644, 1.4));
    const fallbackSun = new DirectionalLight(0xffffff, 2.2);
    fallbackSun.position.set(120, 220, 80);
    scene.add(fallbackSun);
  }

  const miniMap = createMiniMap(doc, deps.hudRoot, { minX: mesh.bounds.min.x, maxX: mesh.bounds.max.x, minZ: mesh.bounds.min.z, maxZ: mesh.bounds.max.z }, mapPainter(scenery, world, mesh.bounds));

  const overlay = createCollisionOverlay(mesh);
  scene.add(overlay);
  const impacts = createImpactEffects();
  scene.add(impacts.root);
  const tracers = createShotTracers();
  const landingMarker = createLandingMarker();
  scene.add(landingMarker.root);
  scene.add(tracers.root);

  // While the player chooses a mode, the island is drawn from a slow orbit through the same camera, sky and post path as
  // the game, without the weapon layer. It runs beside the remaining loading steps and stops when the mode is known.
  const menuCamera: MenuCamera = createMenuCamera({
    render: (pose) => {
      camera.position.set(pose.position.x, pose.position.y, pose.position.z);
      camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
      camera.updateMatrixWorld();
      scenery?.update(0, camera, pose.position);
      post.render();
    },
    raf: (callback) => win.requestAnimationFrame(callback),
    cancel: (handle) => win.cancelAnimationFrame(handle),
    now: () => clock.nowMs(),
    bounds: {
      minX: mesh.bounds.min.x,
      maxX: mesh.bounds.max.x,
      minZ: mesh.bounds.min.z,
      maxZ: mesh.bounds.max.z,
      centerGroundY: groundAtCenter(world, mesh.bounds),
    },
    ...(deps.menuOrbit === undefined ? {} : { orbit: deps.menuOrbit }),
    reducedMotion: deps.reducedMotion ?? false,
    onFirstFrame: () => deps.onBackdropReady?.(),
    onError: (cause) => console.warn(`The menu view of the island could not be drawn: ${String(cause)}`),
  });
  menuCamera.start();

  // First-person weapon. The game stays playable (without the weapon picture) if it cannot be loaded.
  deps.loader?.setProgress(0.82, stageNameAt(0.82), 'Loading first-person M16 weapon rig & CQB optics...');
  await yieldToPage();
  let viewmodel: Viewmodel | undefined;
  try {
    viewmodel = await viewmodelLoad;
    viewScene.add(viewmodel.root);
  } catch (cause) {
    hud.addWarning(`Weapon model failed to load: ${String(cause)}`);
  }

  // Other characters (an NPC, remote players), the animals, the transformation picture and the real trees: the game starts
  // with all of them in, so everything is drawn together from the first frame.
  deps.loader?.setProgress(0.92, stageNameAt(0.92), 'Binding third-person characters, the eagle and the trees...');
  await yieldToPage();
  // One body per form. A form whose body fails to load is left out of the game, with a warning.
  const bodies = new Map<FormId, BodyFactory>();
  try {
    // Without the rifle, characters carry a plain box rifle.
    bodies.set(SOLDIER_FORM, createSoldierBodyFactory(await characterLoad, await rifleOrNothing));
  } catch (cause) {
    hud.addWarning(`Character failed to load: ${String(cause)}`);
  }
  const animalBodies = await animalBodiesLoad;
  for (const [id, body] of animalBodies.bodies) bodies.set(id, body);
  for (const [id, reason] of animalBodies.failures) hud.addWarning(`The form "${id}" is not available: ${reason}`);
  // The panorama that fills the view during a change of form. The game works without it if it cannot be loaded.
  let transformSky: TransformSky | undefined;
  try {
    transformSky = await transformSkyLoad;
  } catch (cause) {
    hud.addWarning(`The transformation picture failed to load: ${String(cause)}`);
  }
  await scenery?.treesReady;

  // The first change of form would otherwise compile the animal's and the orb's shaders and upload the panorama mid-game.
  // Do it now, while loading. A failure here only means the first change of form may stutter.
  deps.loader?.setProgress(0.97, stageNameAt(0.97), 'Compiling character, animal & transformation shaders...');
  await yieldToPage();
  try {
    const sky = transformSky;
    await warmUpFirstUse({
      renderer,
      scene,
      camera,
      bodies: bodies.values(),
      extras: sky === undefined ? [] : [{ show: () => sky.showForWarmUp(), hide: () => sky.hideAfterWarmUp() }],
    });
  } catch (cause) {
    console.warn(`Warm-up before the first change of form failed: ${String(cause)}`);
  }
  // One frame drawn the way the loop draws it, from the spawn point, behind whatever screen is up. Without it the first
  // real frame compiles the glow and first-person weapon shaders, sends their pictures to the graphics card and grows
  // the plants around the player, which freezes the start for a second or more.
  await yieldToPage();
  try {
    camera.position.set(spawn.value.x, spawn.value.y + options.eyeHeight, spawn.value.z);
    camera.updateMatrixWorld();
    scenery?.update(0, camera, spawn.value);
    await renderer.compileAsync(viewScene, viewCamera);
    post.render();
    renderer.clearDepth();
    renderer.render(viewScene, viewCamera);
  } catch (cause) {
    console.warn(`The first frame could not be drawn ahead: ${String(cause)}`);
  }
  await yieldToPage();
  deps.loader?.setProgress(1, stageNameAt(1), 'Standing by for deployment...');

  // The island is loaded. The rest depends on how the player plays, which the start screen and the lobby decide.
  const first = await deps.mode;
  if (first === undefined) {
    menuCamera.stop();
    releaseMenuQuality();
    deps.hudRoot.classList.remove('entrance-active');
    // Nothing to play: the start screen or the address had a problem, which is shown already.
    win.removeEventListener('resize', resize);
    stopQuality();
    settingsPanel.dispose();
    compass.dispose();
    gear.dispose();
    transformSky?.dispose();
    scenery?.dispose();
    post.dispose();
    world.dispose();
    textures.dispose();
    renderer.dispose();
    deps.hudRoot.replaceChildren();
    return undefined;
  }

  /**
   * One mode from its start until the player leaves it: the characters, the input, the sound and the loop. The island,
   * the renderer and the scenery stay, so going back to Home and into another game needs no reload.
   * Returns the function that ends it.
   */
  const runSession = async (chosen: ChosenMode): Promise<() => void> => {
    const mode = chosen.mode;
    // Practice has no ammo packs to find, so its reserve never runs out; a match starts with 50 rounds and packs.
    const weaponConfig = mode.name === 'offline' ? { ...DEFAULT_WEAPON_CONFIG, infiniteReserve: true } : DEFAULT_WEAPON_CONFIG;
    const weapon = createWeaponSim(weaponConfig);
    // Bodies that lie along the ground (the snake) find it with a short ray straight down on the collision mesh.
    const probeFrom = { x: 0, y: 0, z: 0 };
    const down = { x: 0, y: -1, z: 0 };
    const groundHeight = (x: number, z: number, fromY: number): number | undefined => {
      probeFrom.x = x;
      probeFrom.y = fromY;
      probeFrom.z = z;
      return world.raycast(probeFrom, down, GROUND_PROBE_DEPTH)?.point.y;
    };
    const actors: ActorRegistry | undefined = createActorRegistry(bodies, { showHealthBar: mode.showHealthBars, effectSeconds: forms.transform.effectSeconds, localId: mode.selfId, groundHeight, lookYaw: () => rig.yaw });
    scene.add(actors.root);
    // The player may change into every form that can be drawn, when the mode allows it at all. Asked at each change of
    // form, so an animal becomes available as soon as its body has loaded.
    const enabledForms = (): readonly FormId[] => (mode.formsEnabled ? forms.ids().filter((id) => id === SOLDIER_FORM || bodies.has(id)) : [SOLDIER_FORM]);
    const sim: FormedPlayerSim = createFormedPlayerSim({ world, bounds: mesh.bounds, spawn: spawn.value, registry: forms, enabledForms, owner: mode.selfId });
    // Characters cannot walk through each other: before every step the physics gets the bodies of all living characters.
    // The local player's own body is in the list too (the NPC must not walk through it); each character passes through its own.
    const updateObstacles = (): void => {
      const all = actors?.snapshots() ?? [];
      world.setObstacles(characterObstacles(all, forms, (snapshot) => snapshot.id === mode.selfId || actors?.shown(snapshot.id) === true));
    };
    // Sound. The files load in the background, and the browser starts the sound after the first click or key press.
    const sound = deps.createSoundPlayer({ masterVolume: volume.volume, warn: (message) => hud.addWarning(message) });
    const stopVolume = volume.subscribe((next) => sound.setVolume(next));
    const director = createSoundDirector({
      player: sound,
      stepSeconds: 1 / movementConfig.fixedStepHz,
      reloadSeconds: weaponConfig.reloadTicks / movementConfig.fixedStepHz,
      walkSpeed: movementConfig.moveSpeed,
      sprintSpeed: movementConfig.sprintSpeed,
      surroundings:
        scenery === undefined
          ? undefined
          : { waterSurfaceAt: (x, z) => scenery?.waterSurfaceAt(x, z), insideCanopy: (x, y, z) => scenery?.insideCanopy(x, y, z) === true },
    });
    sound.setLoop('ambience', true);
    // The animals' own sounds (the snake's slither, bite and hiss) for the local player.
    const waterAt = (x: number, z: number): number | undefined => scenery?.waterSurfaceAt(x, z);
    const formSounds = createFormSounds(sound, waterAt);
    // Every other character's sounds (other players, the NPC), from its stance, as loud as its distance allows.
    const othersSounds = createOthersSounds({
      player: sound,
      stepSeconds: 1 / movementConfig.fixedStepHz,
      reloadSeconds: weaponConfig.reloadTicks / movementConfig.fixedStepHz,
      walkSpeed: movementConfig.moveSpeed,
      sprintSpeed: movementConfig.sprintSpeed,
      waterAt,
    });
    const listenerForward = new Vector3();
    kongFootstep = (feet): void => {
      // Heard from the player's own place and facing, as the other characters' sounds are; the own Kong is at full loudness.
      const level = hear({ position: sim.state.position, forward: { x: listenerForward.x, z: listenerForward.z } }, feet, REACH.kongStep);
      if (level !== undefined) sound.playOneShot('kongStep', { volume: level.volume, pan: level.pan });
    };
    let muted = false;
    const unlockSound = (): void => {
      sound.resume();
      win.removeEventListener('pointerdown', unlockSound);
      win.removeEventListener('keydown', unlockSound);
    };
    win.addEventListener('pointerdown', unlockSound);
    win.addEventListener('keydown', unlockSound);

    // Cost per group (debug panel). The terrain model is split by material; the other groups are found by their names.
    const stats = createRenderStats();
    const materialNameOf = (object: Object3D): string => {
      const material = (object as Mesh).material;
      return (Array.isArray(material) ? material[0]?.name : material.name) ?? '';
    };
    const MODEL_TREE_MATERIALS: readonly string[] = ['Leaves2', 'Bark2', 'Leaves.001', 'Bark'];
    const KNOWN_TERRAIN_MATERIALS: readonly string[] = ['TerrainShader', 'Rock', ...MODEL_TREE_MATERIALS];
    stats.track('terrain ground and water', terrainView, (m) => materialNameOf(m) === 'TerrainShader');
    stats.track('terrain rocks', terrainView, (m) => materialNameOf(m) === 'Rock');
    stats.track('terrain model trees (unused)', terrainView, (m) => MODEL_TREE_MATERIALS.includes(materialNameOf(m)));
    stats.track('terrain other props', terrainView, (m) => !KNOWN_TERRAIN_MATERIALS.includes(materialNameOf(m)));
    const trackNamed = (label: string, name: string): void => {
      const root = scene.getObjectByName(name);
      if (root !== undefined) stats.track(label, root);
    };
    trackNamed('sky', 'sky-dome');
    trackNamed('trees', 'forest');
    trackNamed('grass, plants, stones', 'vegetation');
    trackNamed('light shafts and pollen', 'atmosphere');
    trackNamed('water effects', 'water-effects');
    trackNamed('impact marks', 'impact-marks');
    trackNamed('shot tracers', 'shot-tracers');
    trackNamed('transformation sky', 'transform-sky');
    stats.track('collision overlay', overlay);
    if (actors !== undefined) stats.track('characters', actors.root);
    if (viewmodel !== undefined) stats.track('first-person weapon', viewmodel.root);
    let breakdown = '';
    // GPU time (timer query when the browser has it), CPU time and the 1% low frame rate.
    const frameTimer = createFrameTimer({ clock, gl: renderer.getContext() as unknown as TimerGl });
    let timingText = '';

    // Input and camera.
    const input = createPlayerInput(win, doc, canvas);
    const rig = createFppCamera(canvas, doc, options, {
      onLockChange: (locked) => hud.setHint(locked ? '' : 'Click the game to look around'),
      onLockError: () => hud.setHint('Click the game to look around'),
    });
    input.attach();
    rig.attach();
    hud.setHint('Click the game to look around');

    // Test route: fixed views (spawn, dense forest, open water, the whole map) that F9 jumps to. It moves the player, so it is for offline play only.
    let route: TestRoute | undefined;
    if (deps.testRoute !== undefined && mode.name === 'offline') {
      const probe: GroundSample = { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };
      const ground = scenery?.ground;
      const resolved = resolveTestSpots(
        deps.testRoute,
        {
          bounds: { minX: mesh.bounds.min.x, maxX: mesh.bounds.max.x, minZ: mesh.bounds.min.z, maxZ: mesh.bounds.max.z },
          feetAt: (x, z) => {
            const found = resolveSpawn(world, mesh.bounds, { x, z }, movementConfig);
            return found.ok ? found.value : undefined;
          },
          isClear: (x, z) => ground === undefined || (ground.sample(x, z, probe) && !probe.blocked),
          inLargeWater: (x, z) => ground !== undefined && ground.inLargeWater(x, z),
          treeSites: scenery?.treeSites ?? [],
        },
        deps.spawnPoint,
      );
      for (const problem of resolved.problems) hud.addWarning(problem);
      route = createTestRoute(resolved.spots, (spot: TestSpot) => {
        const placed = sim.placeAt(spot.feet);
        // Both ends of the interpolation are the new place, so the view does not sweep across the map.
        previous = placed;
        current = placed;
        rig.setYaw(spot.yaw);
        rig.setPitch(spot.pitch);
      });
    }

    const onFunctionKey = (event: KeyboardEvent): void => {
      if (event.code === 'F3') {
        event.preventDefault();
        hud.toggle();
      } else if (event.code === 'F4') {
        event.preventDefault();
        overlay.visible = !overlay.visible;
      } else if (event.code === 'F2') {
        event.preventDefault();
        quality.cycle();
      } else if (event.code === 'F8') {
        event.preventDefault();
        post.cycleQuality();
      } else if (event.code === 'F9') {
        event.preventDefault();
        route?.next();
      } else if (event.code === 'F6') {
        event.preventDefault();
        scenery?.toggleTrees();
      } else if (event.code === 'F7') {
        event.preventDefault();
        scenery?.toggleTreeShadows();
      } else if (event.code === 'KeyM') {
        muted = !muted;
        sound.setMuted(muted);
      }
    };
    win.addEventListener('keydown', onFunctionKey);
    // Esc while the pointer is free opens Settings (the first Esc frees the pointer). A panel that closed on this press says so.
    const onEscape = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || doc.pointerLockElement !== null || wheel.isOpen) return;
      event.preventDefault();
      settingsPanel.open();
    };
    win.addEventListener('keydown', onEscape);

    // Puts a bullet mark on the surface a shot reached.
    // Reused every frame or shot, so the effects cause no garbage.
    const skyCenter = { x: 0, y: 0, z: 0 };
    const impactNormal = { x: 0, y: 0, z: 0 };
    const markImpact = (hit: RayHit, direction: Vec3): void => {
      const facing = hit.normal.x * direction.x + hit.normal.y * direction.y + hit.normal.z * direction.z > 0 ? -1 : 1;
      scenery?.impactAt(hit.point.x, hit.point.y, hit.point.z);
      impactNormal.x = hit.normal.x * facing;
      impactNormal.y = hit.normal.y * facing;
      impactNormal.z = hit.normal.z * facing;
      impacts.spawn(hit.point, impactNormal, clock.nowMs() / 1000);
    };

    // A shot is a ray from the eyes along the view direction. It hits a character or the terrain, whichever is nearer.
    const fireShot = (from: PlayerState): void => {
      const cosPitch = Math.cos(rig.pitch);
      const direction: Vec3 = { x: -Math.sin(rig.yaw) * cosPitch, y: Math.sin(rig.pitch), z: -Math.cos(rig.yaw) * cosPitch };
      const eye: Vec3 = { x: from.position.x, y: from.position.y + options.eyeHeight, z: from.position.z };
      const worldHit = world.raycast(eye, direction, options.shotRange);
      const reach = worldHit === null ? options.shotRange : worldHit.distance;
      // The local player's own body is not a target.
      const actorHit =
        actors === undefined
          ? null
          : findActorHit(
              eye,
              direction,
              reach,
              actors
                .snapshots()
                .filter((snapshot) => snapshot.id !== mode.selfId)
                .map((snapshot) => ({ id: snapshot.id, position: snapshot.position, alive: snapshot.alive, height: snapshot.height, hitbox: forms.hitboxFor(snapshot.form) })),
            );
      const along = (distance: number): Vec3 => ({ x: eye.x + direction.x * distance, y: eye.y + direction.y * distance, z: eye.z + direction.z * distance });
      if (actors !== undefined && actorHit !== null) {
        const head = actorHit.part === 'head';
        // Less damage from farther away, and never more than the cap. In a match the room works it out the same way.
        const damage = hitDamage(DEFAULT_RULE_NUMBERS, actorHit.part, Math.round(actorHit.distance * 100));
        const answer = actors.feed(actorHit.id)?.reportHit({ shooter: mode.selfId, target: actorHit.id, part: actorHit.part, damage, distanceMeters: actorHit.distance });
        // The marker shows once the actor says the hit counted: at once for the NPC, after the room's answer for a remote player.
        void Promise.resolve(answer).then((result) => {
          if (result?.accepted === true) hud.flashHit(head);
        });
        mode.onLocalShot({ origin: eye, end: actorHit.point, surfaceNormal: null });
        return;
      }
      if (worldHit !== null) markImpact(worldHit, direction);
      mode.onLocalShot({ origin: eye, end: worldHit === null ? along(options.shotRange) : worldHit.point, surfaceNormal: worldHit === null ? null : facingNormal(worldHit, direction) });
    };

    // Shots of other characters: a short streak from the barrel and a bullet mark on the terrain.
    const muzzle = new Vector3();
    const handleActorEvents = (events: readonly ActorEvent[]): void => {
      for (const event of events) {
        if (event.kind !== 'shot') continue;
        const from = actors?.muzzleWorld(event.actor, muzzle);
        tracers.spawn(from ?? event.origin, event.end, clock.nowMs() / 1000);
        if (!event.hitTarget && event.worldHit !== null) markImpact(event.worldHit, event.direction);
      }
      mode.onActorEvents(events);
    };

    const handleWeaponEvent = (event: WeaponEvent, from: PlayerState): void => {
      if (event === 'shot') {
        viewmodel?.onShot();
        rig.kick(options.recoilPitchRad);
        fireShot(from);
      } else if (event === 'reload-start') {
        viewmodel?.startReload(weaponConfig.reloadTicks / movementConfig.fixedStepHz);
      }
    };

    // Forms: the dive hit test, the chase camera, the blend between views and the HUD pieces that depend on the form.
    const diveAttack = createDiveAttack({ sim, registry: forms, actors: () => actors, selfId: mode.selfId });
    // The same switch that keeps the dive from starting where a mode forbids form attacks.
    const slamAttack = createSlamAttack({ sim, registry: forms, actors: () => actors, selfId: mode.selfId, hurts: mode.formAttacks });
    const SHAKE_SECONDS = 0.45;
    const SHAKE_METRES = 0.2;
    /** The bite's jolt: shorter and smaller than Kong's landing. */
    const BITE_SHAKE_SECONDS = 0.15;
    const BITE_SHAKE_METRES = 0.06;
    let shakeLeft = 0;
    let shakeSeconds = SHAKE_SECONDS;
    let shakeMetres = SHAKE_METRES;
    const shake = (seconds: number, metres: number): void => {
      shakeLeft = seconds;
      shakeSeconds = seconds;
      shakeMetres = metres;
    };
    /** 0 to 1: how far the chase camera has risen to look over Kong at the ground ahead while a jump charges. */
    let chargeLift = 0;
    const CHARGE_LIFT_SECONDS = 0.25;
    /** 0 to 1: how far the chase camera has risen and pulled back to look over the eagle at its dive marker. */
    let diveLift = 0;
    /** The pitch that looks at the marker, kept after the dive so the view eases back from it. */
    let diveMarkPitch = 0;
    /** While a dive is aimed or runs, the camera rises this far above the eagle and pulls back this much more, and looks at the marker. */
    const DIVE_VIEW_RISE = 1.8;
    const DIVE_VIEW_BACK = 1;
    const DIVE_VIEW_EASE_SECONDS = 0.15;
    // The snake's bite on Space: its hit test, its cooldown and the ring on the ground where it would land.
    const biteAttack = createBiteAttack({
      sim,
      registry: forms,
      actors: () => actors,
      selfId: mode.selfId,
      world,
      // The feel of the hit plays at once; the notice waits for the room to accept the bite.
      onContact: () => {
        actors?.onBiteHit(mode.selfId);
        shake(BITE_SHAKE_SECONDS, BITE_SHAKE_METRES);
      },
      onBite: () => hud.showNotice('Venom bite!', 1.2),
    });
    const biteMarker = createBiteMarker();
    scene.add(biteMarker.root);
    const markerFrom = { x: 0, y: 0, z: 0 };
    const markerDown = { x: 0, y: -1, z: 0 };
    /** The ground point that the aimed bite reaches: `heading` from the snake's head. */
    const bitePoint = (feet: Vec3, heading: number): Vec3 | undefined => {
      const spec = forms.spec(sim.form);
      const bite = spec.bite;
      if (bite === undefined) return undefined;
      const reach = (sim.biteAim ?? spec.ground.sprintSpeed * bite.lungeSeconds) + bite.reach;
      return surfaceBelow(feet.x - Math.sin(heading) * reach, feet.z - Math.cos(heading) * reach, feet.y + 1.5, feet.y);
    };
    /** The ground under (x, z), looking down from `fromY` as far as `depth`; `fallbackY` when there is none. */
    const surfaceBelow = (x: number, z: number, fromY: number, fallbackY: number, depth = GROUND_PROBE_DEPTH): Vec3 => {
      markerFrom.x = x;
      markerFrom.y = fromY;
      markerFrom.z = z;
      const ground = world.raycast(markerFrom, markerDown, depth);
      const y = ground?.point.y ?? fallbackY;
      // Under see-through water the ground is the bed: markers float on the surface instead.
      const surface = scenery?.waterSurfaceAt(x, z);
      return { x, y: surface !== undefined && surface > y ? surface : y, z };
    };
    /**
     * Aiming with the fire button held (the snake's bite, Kong's leap): left and right still turn the view, and the ring or
     * the landing marker with it; up and down no longer tilt the camera but move it farther and closer. Space and W A S D
     * still move the body.
     */
    let biteAimTravel: number | undefined;
    /** Metres of travel the mouse moves the ring per pixel of up and down. */
    const BITE_AIM_METRES_PER_PIXEL = 0.02;
    /** Metres the mouse moves the leap's landing per pixel of up and down. */
    const LEAP_AIM_METRES_PER_PIXEL = 0.06;
    /** Flat-ground distance of the leap being aimed; undefined when none is. */
    let leapAimDistance: number | undefined;
    /** Heading of the leap being aimed or under way: the view's, as the walker takes it at the release. */
    let leapYaw = 0;
    /** Radians the mouse tilts the dive line per pixel of up and down (up is shallower, so farther). */
    const DIVE_AIM_RADIANS_PER_PIXEL = 0.003;
    /** The steepest dive line, below the horizontal; the shallowest is the simulation's weakest dive. */
    const MAX_DIVE_ANGLE = (80 * Math.PI) / 180;
    /** How far down the eagle looks for the ground under itself, for the first angle: more than the highest it flies. */
    const DIVE_PROBE_DEPTH = 120;
    /** Angle below the horizontal of the dive being aimed, its marker and the surface's normal there; undefined when none is. */
    let diveAimAngle: number | undefined;
    let diveAimPoint: Vec3 | undefined;
    let diveAimNormal: Vec3 = { x: 0, y: 1, z: 0 };
    /**
     * The dive's marker: where the dive line, from the eagle along the view at `angle` below the horizontal, first meets the
     * ground or a water surface, at most `maxMeters` along it. A slope or ridge in the way catches it, as it would the dive.
     * A line that ends in the air (a shallow aim from high up) puts the marker on the ground under its end: the dive is then
     * a little steeper and longer, and still strikes the ground.
     */
    const diveMarker = (angle: number, maxMeters: number): { readonly point: Vec3; readonly normal: Vec3 } => {
      const from = current.position;
      const direction = { x: -Math.sin(rig.yaw) * Math.cos(angle), y: -Math.sin(angle), z: -Math.cos(rig.yaw) * Math.cos(angle) };
      const hit = world.raycast(from, direction, maxMeters);
      const along = hit?.distance ?? maxMeters;
      const end = { x: from.x + direction.x * along, y: from.y + direction.y * along, z: from.z + direction.z * along };
      if (hit === null) return { point: surfaceBelow(end.x, end.z, end.y, end.y, DIVE_PROBE_DEPTH), normal: { x: 0, y: 1, z: 0 } };
      // Under see-through water the ground is the bed: the line stops where it crosses the surface instead.
      const surface = scenery?.waterSurfaceAt(end.x, end.z);
      if (surface !== undefined && surface > end.y && from.y > surface) {
        const t = (from.y - surface) / -direction.y;
        return { point: { x: from.x + direction.x * t, y: surface, z: from.z + direction.z * t }, normal: { x: 0, y: 1, z: 0 } };
      }
      return { point: end, normal: hit?.normal ?? { x: 0, y: 1, z: 0 } };
    };
    /** The first angle of an aim: the one that reaches `metres` ahead on the ground under the eagle, within the legal angles. */
    const firstDiveAngle = (metres: number): number => {
      const ground = surfaceBelow(current.position.x, current.position.z, current.position.y, current.position.y - metres, DIVE_PROBE_DEPTH);
      return Math.max(MIN_DIVE_ANGLE, Math.min(MAX_DIVE_ANGLE, Math.atan2(current.position.y - ground.y, metres)));
    };
    let wheelOpen = false;
    const aimWithMouse = (): void => {
      const spec = forms.spec(sim.form);
      const bite = spec.bite;
      const aiming = bite !== undefined && sim.biteAim !== undefined;
      const aimingLeap = spec.jumpCharge !== undefined && sim.jumpCharge !== undefined && current.grounded && sim.motion !== 'leapWindup';
      const dive = spec.dive;
      const aimingDive = dive !== undefined && sim.diveAiming;
      rig.setPitchFrozen((aiming || aimingLeap || aimingDive) && !wheelOpen);
      if (!aimingDive) {
        diveAimAngle = undefined;
        diveAimPoint = undefined;
      } else {
        const moved = rig.takeFrozenMovement();
        // A new aim starts at the first spot; what the mouse did before belongs to the view. Up flattens the line, so farther.
        diveAimAngle = diveAimAngle === undefined ? firstDiveAngle(dive.startMeters) : Math.max(MIN_DIVE_ANGLE, Math.min(MAX_DIVE_ANGLE, diveAimAngle + moved.y * DIVE_AIM_RADIANS_PER_PIXEL));
        const marker = diveMarker(diveAimAngle, dive.maxMeters);
        diveAimPoint = marker.point;
        diveAimNormal = marker.normal;
      }
      if (!aimingLeap) {
        leapAimDistance = undefined;
      } else {
        const moved = rig.takeFrozenMovement();
        leapYaw = rig.yaw;
        // A new aim starts at the nearest leap's distance; what the mouse did before belongs to the view. Up pushes it farther.
        const nearest = flatJumpDistance(spec, 0);
        leapAimDistance = leapAimDistance === undefined ? nearest : Math.max(nearest, Math.min(flatJumpDistance(spec, 1), leapAimDistance - moved.y * LEAP_AIM_METRES_PER_PIXEL));
      }
      if (!aiming) {
        biteAimTravel = undefined;
        return;
      }
      const moved = rig.takeFrozenMovement();
      if (biteAimTravel === undefined) {
        // A new aim starts at the plain distance; what the mouse did before belongs to the view.
        biteAimTravel = sim.biteAim;
        return;
      }
      // Up pushes the ring farther, down brings it closer.
      const nearest = forms.spec(sim.form).ground.sprintSpeed * bite.lungeSeconds;
      const farthest = Math.max(nearest, bite.charge?.maxLungeMeters ?? nearest);
      biteAimTravel = Math.max(nearest, Math.min(farthest, (biteAimTravel ?? nearest) - moved.y * BITE_AIM_METRES_PER_PIXEL));
    };
    const chaseCamera = createChaseCamera(world);
    const viewBlend = createViewBlend(forms.transform.cameraBlendSeconds);
    // Top left: the weapon or the animal, health and the animal bar. The mode fills in health, weapon and the bar.
    const playerPanel = createPlayerPanel(doc, deps.hudRoot);
    hud.setStatsOffset(playerPanel.bottomPx + 8);
    const badgeAnimals = new Map(animalOptions(forms, options.assetBase).map((option) => [option.id, { name: option.label, iconUrl: option.icon }]));
    const applyFormUi = (id: string): void => {
      const spec = forms.spec(id);
      playerPanel.showAnimal(id === SOLDIER_FORM ? undefined : (badgeAnimals.get(id) ?? { name: id, iconUrl: undefined }));
      hud.setAmmoVisible(spec.canFire);
      // The crosshair and the hit marker belong to the rifle: a form that cannot fire has neither.
      hud.setCrosshairVisible(spec.canFire);
      hud.setKeyHint(mode.keyHint(spec));
    };
    const onTransform = (result: TransformResult): void => {
      mode.onTransformResult(result);
      if (!result.ok) return;
      // The orb belongs to the change into an animal: the way back to the soldier has none.
      if (result.to !== SOLDIER_FORM) transformSky?.play();
      formSounds.transformed(result.to);
      viewBlend.begin(camera);
      chaseCamera.reset();
      applyFormUi(result.to);
    };
    const diveTopSpeed = (): number => forms.dive()?.speed ?? 0;
    const DIVE_FOV_BONUS_DEG = 12;
    const AIM_RANGE = 150;
    /** Pitch from the middle of the body to the point under the screen centre, which is where a dive is aimed. */
    const chaseAimPitch = (position: Vec3): number => {
      const cosPitch = Math.cos(rig.pitch);
      const direction: Vec3 = { x: -Math.sin(rig.yaw) * cosPitch, y: Math.sin(rig.pitch), z: -Math.cos(rig.yaw) * cosPitch };
      const origin: Vec3 = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
      const hit = world.raycast(origin, direction, AIM_RANGE);
      const point: Vec3 = hit === null ? { x: origin.x + direction.x * AIM_RANGE, y: origin.y + direction.y * AIM_RANGE, z: origin.z + direction.z * AIM_RANGE } : hit.point;
      const centre = position.y + 0.4 * forms.spec(sim.form).heightMeters;
      return Math.atan2(point.y - centre, Math.max(1e-6, Math.hypot(point.x - position.x, point.z - position.z)));
    };

    // Fixed-step loop with interpolated drawing.
    const accumulator = createStepAccumulator(1 / movementConfig.fixedStepHz, movementConfig.maxStepsPerFrame);
    let previous: PlayerState = sim.state;
    let current: PlayerState = sim.state;
    let weaponState: WeaponState = weapon.state;
    let lastFrame: InputFrame | undefined;
    let controlsLocked = false;
    /** A change of form the mode asked for, fed to the simulation on the next step. */
    let pendingTransform = false;
    /** The animal the wheel picked, turned into on the next step. Only used when the T key changes the form here (offline). */
    let pickedTransform = false;
    // T as the soldier opens a ring of animals while it is held; letting go of T changes into the lit one (or 1, 2, 3 pick the
    // eagle, the snake and Kong at once). The view stays still while it is open.
    const wheelView = createAnimalWheelView(doc, deps.hudRoot);
    const wheel = createAnimalWheel({
      win,
      doc,
      options: () => animalOptions(forms, options.assetBase).filter((option) => sim.enabledForms.includes(option.id) && (mode.allowedAnimals?.includes(option.id) ?? true)),
      canOpen: () => mode.formsEnabled && !controlsLocked && sim.form === SOLDIER_FORM && !sim.transforming && (mode.transformReady?.() ?? true),
      onPick: (id) => {
        if (!mode.selectAnimal(id)) {
          hud.showNotice(`The ${id} is not available`, 2);
          return;
        }
        if (mode.transformsBy === 'mode') mode.onTransformKey();
        else pickedTransform = true;
      },
      onOpenChange: (open) => {
        wheelOpen = open;
        rig.setLookFrozen(open);
      },
      view: wheelView,
      radius: WHEEL_RADIUS_PX,
    });
    // Load the animal icons now, so the first time T opens the wheel it does not fetch and decode them mid-frame.
    wheelView.preload(animalOptions(forms, options.assetBase).flatMap((option) => (option.icon === undefined ? [] : [option.icon])));
    let moveFov = options.fovDeg;
    let last = clock.nowMs();
    let fps = 60;
    let frameCount = 0;
    let renderStats = '';
    renderer.info.autoReset = false;
    let frameHandle = 0;
    let running = true;

    const modeContext: ModeContext = {
      win,
      doc,
      hudRoot: deps.hudRoot,
      hud,
      playerPanel,
      options,
      clock,
      world,
      bounds: mesh.bounds,
      movementConfig,
      spawnPoint: deps.spawnPoint,
      sim,
      forms,
      weapon,
      rig,
      registry: actors,
      rifle: rifleOrNothing,
      player: () => current,
      scene,
      setMapMarkers: (markers) => miniMap.setMarkers(markers),
    };
    mode.attach(modeContext);
    if (enabledForms().length > 1) applyFormUi(sim.form);

    if (deps.loader !== undefined) {
      await deps.loader.finish();
    }

    const onVisibility = (): void => {
      if (!doc.hidden) last = clock.nowMs();
      if (doc.hidden) sound.suspend();
      else sound.resume();
    };
    doc.addEventListener('visibilitychange', onVisibility);

    let firstFrameAnnounced = false;
    const frame = (): void => {
      if (!running) return;
      frameHandle = win.requestAnimationFrame(frame);
      const now = clock.nowMs();
      const deltaSeconds = Math.max(0, (now - last) / 1000);
      last = now;
      if (doc.hidden) return;
      frameTimer.beginFrame();
      // A bite or a leap being aimed takes the mouse from the view (and gives it back once it is let go).
      aimWithMouse();
      // The arrow keys turn the view as the mouse does, before this frame's steps read the heading.
      rig.steer(deltaSeconds);

      const plan = accumulator.advance(deltaSeconds);
      for (let i = 0; i < plan.steps; i += 1) {
        const stepSpec = forms.spec(sim.form);
        // A form seen from behind aims at the point under the screen centre, a first-person form along its view.
        const raw = input.sample(rig.yaw, stepSpec.view === 'chase' ? chaseAimPitch(current.position) : rig.pitch);
        // The T press that opened the wheel belongs to the wheel; the animal it picked asks for the change of form instead.
        const openedWheel = raw.transform && wheel.takeOpeningPress();
        const sampled: InputFrame = {
          ...raw,
          transform: (raw.transform && !openedWheel) || pickedTransform,
          fire: raw.fire && !wheel.isOpen,
          ...(biteAimTravel === undefined ? {} : { biteAim: biteAimTravel }),
          ...(leapAimDistance === undefined ? {} : { jumpAim: leapAimDistance }),
          ...(diveAimPoint === undefined ? {} : { diveTarget: diveAimPoint }),
        };
        pickedTransform = false;
        // In a match the T key is a request to the room; the form changes when the mode says so.
        const modeDecides = mode.transformsBy === 'mode';
        if (modeDecides && sampled.transform) mode.onTransformKey();
        // While the mode locks the controls (for example when dead), presses are read and dropped.
        const lockedOrSampled: InputFrame = controlsLocked
          ? { moveX: 0, moveZ: 0, jump: false, yaw: sampled.yaw, sprint: false, aim: false, fire: false, reload: false, pitch: sampled.pitch, transform: false }
          : sampled;
        const stepInput: InputFrame = modeDecides ? { ...lockedOrSampled, transform: pendingTransform } : lockedOrSampled;
        pendingTransform = false;
        lastFrame = stepInput;
        // Any move or jump gives the view back to the player.
        if (route?.current !== undefined && (stepInput.moveX !== 0 || stepInput.moveZ !== 0 || stepInput.jump)) route.release();
        previous = current;
        // A form without a rifle uses the fire button for its attack, unless the mode forbids attacks in that form. Kong's
        // leap is movement, so it stays; where attacks are forbidden its slam hurts no one.
        const simInput = !mode.formAttacks && !stepSpec.canFire && stepSpec.jumpCharge === undefined ? { ...stepInput, fire: false } : stepInput;
        updateObstacles();
        current = sim.step(simInput);
        const transformResult = sim.takeTransformResult();
        if (transformResult !== undefined) onTransform(transformResult);
        const spec = forms.spec(sim.form);
        // A form that cannot fire never reaches the weapon: its left click is its own ability.
        const weaponStep = weapon.step(spec.canFire ? stepInput : { ...stepInput, fire: false, reload: false, aim: false });
        weaponState = weaponStep.state;
        for (const event of weaponStep.events) handleWeaponEvent(event, current);
        const actorEvents = actors.step();
        handleActorEvents(actorEvents);
        const diveEnd = diveAttack.step(current);
        if (diveEnd !== undefined) {
          // The dive strikes the ground: a splash where it is water, and a small shake.
          scenery?.slamAt(diveEnd.x, diveEnd.y, diveEnd.z, forms.dive()?.radius ?? 1);
          shake(BITE_SHAKE_SECONDS * 2, BITE_SHAKE_METRES * 2);
        }
        biteAttack.step(previous, current);
        if (slamAttack.step(current)) shake(SHAKE_SECONDS, SHAKE_METRES);
        const modeStep = mode.onFixedStep(current);
        controlsLocked = modeStep.controls === 'locked';
        pendingTransform = modeStep.transform === true;
        director.step({ previous, current, frame: stepInput, weaponEvents: weaponStep.events, form: sim.form, motion: sim.motion });
        formSounds.stepLocal({ form: sim.form, motion: sim.motion, current });
        // The player hears from where it stands, facing where the view looks (first person or from behind).
        camera.getWorldDirection(listenerForward);
        othersSounds.step({
          snapshots: actors.snapshots(),
          events: actorEvents,
          selfId: mode.selfId,
          shown: (id) => actors.shown(id),
          listener: { position: current.position, forward: { x: listenerForward.x, z: listenerForward.z } },
        });
      }
      const view = forms.spec(sim.form);
      const chase = view.view === 'chase' ? view.chase : undefined;

      // Do not sweep the drawn position across the map after a respawn.
      const t = previous.respawns === current.respawns ? plan.alpha : 1;
      const feet: Vec3 = {
        x: lerp(previous.position.x, current.position.x, t),
        y: lerp(previous.position.y, current.position.y, t),
        z: lerp(previous.position.z, current.position.z, t),
      };
      const speed = Math.hypot(current.velocity.x, current.velocity.z);
      const sprinting = chase === undefined && lastFrame !== undefined && isSprinting(lastFrame) && current.grounded && speed > 1;

      const aiming = chase === undefined && lastFrame?.aim === true;
      if (chase === undefined) {
        rig.update(camera, feet, deltaSeconds);
        viewmodel?.update(deltaSeconds, { speed, sprinting, grounded: current.grounded, aiming });
      } else {
        // While a jump charges on the ground the camera eases up and back and looks down more, to see the landing marker over Kong.
        const charging = sim.jumpCharge !== undefined && current.grounded;
        chargeLift += ((charging ? 1 : 0) - chargeLift) * (1 - Math.exp(-deltaSeconds / CHARGE_LIFT_SECONDS));
        const lifted =
          chargeLift < 0.001
            ? chase
            : { ...chase, groundHeight: chase.groundHeight + 2.2 * chargeLift, groundDistance: chase.groundDistance + 1.5 * chargeLift, groundMaxPitchDeg: chase.groundMaxPitchDeg - 15 * chargeLift };
        // While a dive is aimed or runs, the camera rises above the eagle and looks at the marker: the bird sits low in the
        // view, out of the way, and the marker stays in sight however high it flies.
        const diveMark = diveAimPoint ?? sim.diveTarget;
        diveLift += ((diveMark !== undefined ? 1 : 0) - diveLift) * (1 - Math.exp(-deltaSeconds / CHARGE_LIFT_SECONDS));
        let viewPitch = rig.pitch;
        let viewed = lifted;
        if (diveLift > 0.001) {
          viewed = { ...lifted, height: lifted.height + DIVE_VIEW_RISE * diveLift, distance: lifted.distance + DIVE_VIEW_BACK * diveLift };
          if (diveMark !== undefined) {
            // Eased, so a marker that jumps (onto a ridge in the way) does not jerk the view.
            const wanted = Math.atan2(diveMark.y - (feet.y + viewed.height), Math.max(0.5, Math.hypot(diveMark.x - feet.x, diveMark.z - feet.z)));
            diveMarkPitch = diveLift < 0.05 ? wanted : diveMarkPitch + (wanted - diveMarkPitch) * (1 - Math.exp(-deltaSeconds / DIVE_VIEW_EASE_SECONDS));
          }
          viewPitch = rig.pitch + (diveMarkPitch - rig.pitch) * diveLift;
        }
        chaseCamera.update(camera, feet, rig.yaw, viewPitch, deltaSeconds, viewed, !current.grounded);
      }
      viewBlend.apply(camera, deltaSeconds);
      if (shakeLeft > 0) {
        // A slight shake that dies out; the chase camera sets its position fresh each frame, so the offset does not build up.
        shakeLeft = Math.max(0, shakeLeft - deltaSeconds);
        const amount = (shakeMetres * shakeLeft) / shakeSeconds;
        camera.position.y += amount * Math.sin(shakeLeft * 90);
        camera.position.x += 0.5 * amount * Math.sin(shakeLeft * 70);
      }
      // A test spot over the whole map puts the camera away from the eyes; the look angles still come from the rig.
      const routeEye = route?.eye;
      if (routeEye !== undefined) camera.position.set(routeEye.x, routeEye.y, routeEye.z);

      // The aim zoom follows the viewmodel's blend, so the sights and the zoom arrive together.
      const aimAmount = chase === undefined ? (viewmodel?.aimAmount ?? (aiming ? 1 : 0)) : 0;
      // The view opens up as a dive speeds up.
      const diveSpeed = diveTopSpeed();
      const diveWiden = sim.diveActive && diveSpeed > 0 ? DIVE_FOV_BONUS_DEG * Math.min(1, Math.hypot(current.velocity.x, current.velocity.y, current.velocity.z) / diveSpeed) : 0;
      const sprintTarget = options.fovDeg + (sprinting ? options.sprintFovBonusDeg : 0) + diveWiden;
      moveFov = lerp(moveFov, sprintTarget, 1 - Math.exp(-deltaSeconds * 8));
      const worldFov = lerp(moveFov, options.aimFovDeg, aimAmount);
      const weaponFov = lerp(options.viewmodelFovDeg, options.aimViewmodelFovDeg, aimAmount);
      if (Math.abs(camera.fov - worldFov) > 0.001 || Math.abs(viewCamera.fov - weaponFov) > 0.001) {
        camera.fov = worldFov;
        camera.updateProjectionMatrix();
        viewCamera.fov = weaponFov;
        viewCamera.updateProjectionMatrix();
      }
      rig.setLookScale(Math.tan((worldFov * Math.PI) / 360) / Math.tan((options.fovDeg * Math.PI) / 360));
      impacts.update(now / 1000);
      // A charged jump shows where it will land: from the launch it would get now while charging, from the real arc in the air.
      // An aimed dive shows its marker while it is aimed and while it dives.
      const jumpCharge = sim.jumpCharge;
      const diveMark = diveAimPoint ?? sim.diveTarget;
      if (diveMark !== undefined) {
        // It lies along the slope it was aimed at, also while the dive runs.
        landingMarker.show(diveMark, diveAimNormal);
      } else if (jumpCharge === undefined) {
        landingMarker.hide();
      } else {
        let velocity = current.velocity;
        if (current.grounded) {
          const launch = chargedLaunch(view, jumpCharge);
          velocity = { x: -Math.sin(leapYaw) * launch.forwardSpeed, y: launch.upSpeed, z: -Math.cos(leapYaw) * launch.forwardSpeed };
        }
        const landing = predictLanding(world, current.position, velocity, view.ground.gravity, view.ground.airAcceleration);
        // The arc lands on the solid ground, which under see-through water is the bed: the marker floats on the surface instead.
        const surface = landing === null ? undefined : scenery?.waterSurfaceAt(landing.point.x, landing.point.z);
        if (landing === null) landingMarker.hide();
        else if (surface !== undefined && surface > landing.point.y) landingMarker.show({ x: landing.point.x, y: surface, z: landing.point.z }, { x: 0, y: 1, z: 0 });
        else landingMarker.show(landing.point, landing.normal);
      }
      tracers.update(now / 1000);
      actors?.update(plan.alpha, deltaSeconds);
      skyCenter.x = feet.x;
      skyCenter.y = feet.y + 0.5 * forms.spec(sim.form).heightMeters;
      skyCenter.z = feet.z;
      transformSky?.update(skyCenter, deltaSeconds);
      compass.update(rig.yaw);
      miniMap.update(feet, rig.yaw);
      mode.onFrame(feet, deltaSeconds);
      if (scenery !== undefined) {
        // The snake moves under the surface, so no rings spread from it.
        scenery.update(deltaSeconds, camera, feet, sim.form !== 'snake');
        // Characters appear and leave while playing, so look for new ones now and then.
        if (actors !== undefined && frameCount % 30 === 0) scenery.castShadowsFrom(actors.root);
      }
      // Plant chunks and characters appear while playing: count their meshes too.
      if (frameCount % 10 === 0) stats.refresh();
      frameCount += 1;

      if (deltaSeconds > 0) fps = lerp(fps, 1 / deltaSeconds, 0.1);
      hud.update({
        state: current,
        weapon: weaponState,
        aimAmount,
        reserveCapacity: weaponConfig.reserveAmmo,
        infiniteReserve: weaponConfig.infiniteReserve,
        fps,
        triangles: manifest.triangleCount,
        renderStats,
      });

      // The ring in the badge: full when the form's attack is ready, empty right after it, filling again with the cooldown.
      // Kong's leap is movement, so its ring shows even where form attacks are off (the leap still waits for its cooldown).
      const attackCooldown =
        view.dive !== undefined && mode.formAttacks ? sim.diveCooldown : view.bite !== undefined ? sim.biteCooldown : view.jumpCharge !== undefined ? sim.leapCooldown : undefined;
      playerPanel.setAttackMeter(attackCooldown === undefined ? undefined : attackCooldown.ticksTotal > 0 ? 1 - attackCooldown.ticksLeft / attackCooldown.ticksTotal : 1);
      // The ring shows where the aimed bite lands, only while left click is held to aim it: red when a character is in reach.
      const aimingBite = view.bite !== undefined && !controlsLocked && !sim.transforming && sim.biteAim !== undefined;
      const ringAt = aimingBite ? bitePoint(feet, rig.yaw) : undefined;
      const ringState = !aimingBite || sim.biteCooldown.ticksLeft > 0 ? 'cooldown' : biteAttack.preview(feet, rig.yaw) !== undefined ? 'target' : 'ready';
      biteMarker.update(ringAt, ringState, now / 1000);

      renderer.info.reset();
      stats.beginFrame();
      frameTimer.beginRender();
      post.render();
      // The weapon is drawn on top of the world, and only from the eyes of a first-person form.
      if (chase === undefined) {
        renderer.clearDepth();
        renderer.render(viewScene, viewCamera);
      }
      frameTimer.endRender();
      stats.endFrame(renderer.info.render);
      if (!firstFrameAnnounced) {
        firstFrameAnnounced = true;
        deps.onFirstFrame?.();
      }
      // The per-group list and the timing lines are rebuilt a few times a second: they make new strings, and the numbers need no more than that to be read.
      if (frameCount % 15 === 0) {
        breakdown = formatRenderStats(stats).join('\n');
        timingText = formatFrameTiming(frameTimer.refresh()).join('\n');
      }
      renderStats = `${route === undefined ? '' : `${route.label}\n`}${timingText}\nquality ${quality.preset} (F2)   render scale ${formatRenderScale(post)}\nglow ${post.quality}${post.bloomAllowed ? "" : " (off by preset)"} (F8)   draw calls ${renderer.info.render.calls}   triangles ${(renderer.info.render.triangles / 1000).toFixed(0)}k\n${breakdown}`;
    };
    frameHandle = win.requestAnimationFrame(frame);

    return () => {
      running = false;
      win.cancelAnimationFrame(frameHandle);
      win.removeEventListener('keydown', onFunctionKey);
      win.removeEventListener('keydown', onEscape);
      doc.removeEventListener('visibilitychange', onVisibility);
      win.removeEventListener('pointerdown', unlockSound);
      win.removeEventListener('keydown', unlockSound);
      stopVolume();
      mode.dispose();
      playerPanel.dispose();
      biteMarker.dispose();
      landingMarker.hide();
      wheel.dispose();
      wheelView.dispose();
      actors?.dispose();
      stats.dispose();
      frameTimer.dispose();
      sound.dispose();
      input.dispose();
      rig.dispose();
      world.setObstacles([]);
      miniMap.setMarkers([]);
      hud.setHint('');
    };
  };

  let disposed = false;
  let endSession: (() => void) | undefined;
  /** Resume in Settings: the click lets the game take the pointer again at once. */
  const takePointer = (): void => {
    try {
      void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
    } catch {
      // The next click on the game takes it.
    }
  };

  /** Starts a mode over the loaded island, and goes back to Home when the player leaves it. */
  const startSession = async (chosen: ChosenMode): Promise<void> => {
    menuCamera.stop();
    releaseMenuQuality();
    // The entrance is over: the corner buttons come back.
    deps.hudRoot.classList.remove('entrance-active');
    await yieldToPage();
    if (disposed) return;
    settingsPanel.setVariant('game', { resume: takePointer, leave: () => chosen.leave(), leaveText: chosen.mode.name === 'offline' ? 'Leave practice' : 'Leave match' });
    endSession = await runSession(chosen);
    void chosen.left.then(() => backToHome()).catch((cause: unknown) => console.error(`Going back to Home failed: ${String(cause)}`));
  };

  /** The mode has ended: the island orbits behind Home again, drawn light, and the next choice starts the next mode. */
  const backToHome = async (): Promise<void> => {
    if (disposed) return;
    endSession?.();
    endSession = undefined;
    if (doc.pointerLockElement !== null) doc.exitPointerLock();
    settingsPanel.setVariant('home');
    camera.fov = options.fovDeg;
    camera.updateProjectionMatrix();
    releaseMenuQuality = quality.hold('low', 1);
    menuCamera.start();
    const next = await deps.nextMode?.();
    if (next === undefined || disposed) return;
    await startSession(next);
  };

  await startSession(first);

  return {
    dispose(): void {
      disposed = true;
      endSession?.();
      endSession = undefined;
      menuCamera.stop();
      win.removeEventListener('resize', resize);
      stopQuality();
      settingsPanel.dispose();
      transformSky?.dispose();
      scenery?.dispose();
      post.dispose();
      compass.dispose();
      gear.dispose();
      miniMap.dispose();
      world.dispose();
      textures.dispose();
      renderer.dispose();
    },
  };
}
/** For the debug panel: the scale as a percentage, with a note when the plain picture ignores it. */
function formatRenderScale(post: PostProcessing): string {
  const percent = `${Math.round(post.renderScale * 100)}%`;
  return post.quality === 'off' && post.renderScale < 1 ? `${percent} (not used while glow is off)` : percent;
}

/**
 * Colours the mini map: the baked ground colour with slopes darker and water blue when the scenery loaded; otherwise
 * a green ramp by height from rays cast down on the collision ground.
 */
function mapPainter(scenery: Environment | undefined, world: PhysicsWorld, bounds: Bounds3): MapPainter {
  const ground = scenery?.ground;
  if (ground !== undefined) {
    const probe: GroundSample = { height: 0, normalY: 1, r: 0, g: 0, b: 0, blocked: false, nearRock: false, water: 0 };
    return (x, z) => {
      if (!ground.sample(x, z, probe)) return undefined;
      const shade = 0.55 + 0.45 * Math.max(0, Math.min(1, probe.normalY));
      const w = Math.max(0, Math.min(1, probe.water));
      const channel = (value: number, water: number): number => Math.round(Math.min(255, (value * 255 * shade) * (1 - w) + water * w));
      // A muted slate blue-grey for water, so it sits with the terrain instead of a bright saturated blue.
      return [channel(probe.r, 74), channel(probe.g, 104), channel(probe.b, 124)];
    };
  }
  const top = bounds.max.y + 5;
  const span = Math.max(1, bounds.max.y - bounds.min.y);
  return (x, z) => {
    const hit = world.raycast({ x, y: top, z }, { x: 0, y: -1, z: 0 }, span + 10);
    if (hit === null) return undefined;
    const t = Math.max(0, Math.min(1, (hit.point.y - bounds.min.y) / span));
    return [Math.round(60 + 120 * t), Math.round(110 + 100 * t), Math.round(60 + 80 * t)];
  };
}

/** The surface normal turned to face the shooter, as the bullet mark uses it. */
function facingNormal(hit: RayHit, direction: Vec3): Vec3 {
  const facing = hit.normal.x * direction.x + hit.normal.y * direction.y + hit.normal.z * direction.z > 0 ? -1 : 1;
  return { x: hit.normal.x * facing, y: hit.normal.y * facing, z: hit.normal.z * facing };
}
