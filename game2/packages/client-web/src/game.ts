import type { ByteSource, Clock, InputFrame, MovementConfig, PhysicsWorldFactory, PlayerState, Vec3, ZoneConfig } from '@game2/contracts';
import { DEFAULT_WEAPON_CONFIG, createPlayerSim, createStepAccumulator, createWeaponSim, isSprinting, resolveSpawn } from '@game2/sim';
import type { WeaponEvent, WeaponState } from '@game2/sim';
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
  WebGLRenderer,
} from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createFppCamera } from './camera/fpp-camera.js';
import { createExpeditionHud } from './expedition/expedition-hud.js';
import { createMatchBridge } from './expedition/match-bridge.js';
import { createPresentationRegistry } from './expedition/presentation.js';
import { createZoneOverlay } from './expedition/zone-overlay.js';
import { DEFAULT_CLIENT_OPTIONS, validateClientOptions } from './client-options.js';
import type { ClientOptions } from './client-options.js';
import { createCreditsPanel } from './hud/credits-panel.js';
import { createHud } from './hud/hud.js';
import { createPlayerInput } from './input/player-input.js';
import { createCollisionOverlay } from './view/collision-overlay.js';
import { createImpactEffects } from './view/impact-effects.js';
import { loadTerrainView } from './view/terrain-view.js';
import { loadViewmodel } from './view/viewmodel.js';
import type { Viewmodel } from './view/viewmodel.js';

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
  readonly zones: ZoneConfig;
  readonly zoneConfigBytes: Uint8Array;
  readonly zoneConfigHash: string;
  readonly spawnPoint: { readonly x: number; readonly z: number };
  readonly options?: ClientOptions;
}

export interface GameHandle {
  dispose(): void;
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Wires the simulation, the physics, the first-person views and the input into one fixed-step game loop. */
export async function startGame(deps: GameDeps): Promise<GameHandle | undefined> {
  const { win, doc, canvas, clock, movementConfig } = deps;
  const options = deps.options ?? DEFAULT_CLIENT_OPTIONS;
  const weaponConfig = DEFAULT_WEAPON_CONFIG;
  const hud = createHud(doc, deps.hudRoot);
  createCreditsPanel(doc, deps.hudRoot, [
    { label: 'Terrain', url: `${options.assetBase}/terrain/license.txt` },
    { label: 'First-person weapon', url: `${options.assetBase}/fpp/license.txt` },
  ]);

  const problems = validateClientOptions(options);
  if (problems.length > 0) {
    hud.fatal(`Invalid client options: ${problems.join('; ')}`);
    return undefined;
  }

  // Renderer with two layers: the world, then the weapon on top (so it never clips into walls).
  const renderer = new WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(win.devicePixelRatio, 2));
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.autoClear = false;

  const scene = new Scene();
  scene.background = new Color(0x87b4e0);
  const pmrem = new PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = environment;
  scene.environmentIntensity = 0.8;
  scene.add(new HemisphereLight(0xdfeaff, 0x556644, 1.4));
  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(120, 220, 80);
  scene.add(sun);

  const viewScene = new Scene();
  viewScene.environment = environment;
  viewScene.environmentIntensity = 1;
  viewScene.add(new AmbientLight(0xffffff, 0.6));
  const viewLight = new DirectionalLight(0xffffff, 2);
  viewLight.position.set(0.5, 1, 0.8);
  viewScene.add(viewLight);

  const camera = new PerspectiveCamera(options.fovDeg, 1, 0.05, 2500);
  const viewCamera = new PerspectiveCamera(options.viewmodelFovDeg, 1, 0.005, 10);
  const resize = (): void => {
    renderer.setSize(win.innerWidth, win.innerHeight, false);
    const aspect = win.innerWidth / Math.max(1, win.innerHeight);
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    viewCamera.aspect = aspect;
    viewCamera.updateProjectionMatrix();
  };
  resize();
  win.addEventListener('resize', resize);

  // Terrain (visual). Without it nothing starts.
  const terrainUrl = `${options.assetBase}/terrain/scene.gltf`;
  try {
    scene.add(await loadTerrainView(terrainUrl));
  } catch (cause) {
    hud.fatal(`Could not load ${terrainUrl}: ${String(cause)}`);
    renderer.dispose();
    return undefined;
  }

  // Collision data and physics.
  const file = await readCollisionFile(deps.bytes, 'terrain.collision.json');
  if (!file.ok) {
    hud.fatal(`Collision data error (${file.error.field}): ${file.error.message}`);
    renderer.dispose();
    return undefined;
  }
  const { mesh, manifest } = file.value;
  const created = await deps.worldFactory.create(mesh);
  if (!created.ok) {
    hud.fatal(`Physics error: ${created.error.message}`);
    renderer.dispose();
    return undefined;
  }
  const world = created.value;
  const spawn = resolveSpawn(world, mesh.bounds, deps.spawnPoint, movementConfig);
  if (!spawn.ok) {
    hud.fatal(`Shipwreck Cove spawn error: ${spawn.error.message}`);
    world.dispose();
    renderer.dispose();
    return undefined;
  }
  const sim = createPlayerSim({ world, config: movementConfig, spawn: spawn.value, bounds: mesh.bounds });
  const weapon = createWeaponSim(weaponConfig);
  const expeditionHud = createExpeditionHud(hud, deps.zones, movementConfig.fixedStepHz, () => clock.nowMs());
  const presentation = createPresentationRegistry([expeditionHud.observer]);
  const bridge = await createMatchBridge({
    zoneConfig: deps.zones,
    zoneConfigBytes: deps.zoneConfigBytes,
    search: win.location.search,
    random: { getRandomValues: (values) => { win.crypto.getRandomValues(values as Uint32Array<ArrayBuffer>); } },
    presentation,
    onTick: (tick, stateHash, events) => expeditionHud.recordTick(tick, stateHash, events),
    onRejection: (rejection) => expeditionHud.showRejection(rejection),
  });
  if (!bridge.ok) {
    hud.fatal(`Expedition startup error: ${bridge.error.message}`);
    world.dispose();
    renderer.dispose();
    return undefined;
  }
  if (bridge.value.engine.header.zoneConfig.sha256 !== deps.zoneConfigHash) {
    hud.fatal('Expedition startup error: zones asset hash could not be verified.');
    world.dispose();
    renderer.dispose();
    return undefined;
  }

  const overlay = createCollisionOverlay(mesh);
  scene.add(overlay);
  const zoneOverlay = createZoneOverlay(deps.zones, world);
  scene.add(zoneOverlay.root);
  const impacts = createImpactEffects();
  scene.add(impacts.root);

  // First-person weapon. The game stays playable (without the weapon picture) if it cannot be loaded.
  let viewmodel: Viewmodel | undefined;
  try {
    viewmodel = await loadViewmodel(`${options.assetBase}/fpp/weapon.fbx`, { warn: (message) => hud.addWarning(message) });
    viewScene.add(viewmodel.root);
  } catch (cause) {
    hud.addWarning(`Weapon model failed to load: ${String(cause)}`);
  }

  // Input and camera.
  const input = createPlayerInput(win, doc, canvas);
  const rig = createFppCamera(canvas, doc, options, {
    onLockChange: (locked) => hud.setHint(locked ? '' : 'Click the game to look around'),
    onLockError: () => hud.setHint('Click the game to look around'),
  });
  input.attach();
  rig.attach();
  hud.setHint('Click the game to look around');

  const onFunctionKey = (event: KeyboardEvent): void => {
    if (event.code === 'F3') {
      event.preventDefault();
      hud.toggle();
    } else if (event.code === 'F4') {
      event.preventDefault();
      overlay.visible = !overlay.visible;
    } else if (event.code === 'F6') {
      event.preventDefault();
      zoneOverlay.toggle();
    }
  };
  win.addEventListener('keydown', onFunctionKey);

  // A shot is a ray from the eyes along the view direction. The first thing it hits gets a bullet mark.
  const fireShot = (from: PlayerState): void => {
    const cosPitch = Math.cos(rig.pitch);
    const direction: Vec3 = { x: -Math.sin(rig.yaw) * cosPitch, y: Math.sin(rig.pitch), z: -Math.cos(rig.yaw) * cosPitch };
    const eye: Vec3 = { x: from.position.x, y: from.position.y + options.eyeHeight, z: from.position.z };
    const hit = world.raycast(eye, direction, options.shotRange);
    if (hit === null) return;
    const facing = hit.normal.x * direction.x + hit.normal.y * direction.y + hit.normal.z * direction.z > 0 ? -1 : 1;
    impacts.spawn(hit.point, { x: hit.normal.x * facing, y: hit.normal.y * facing, z: hit.normal.z * facing }, clock.nowMs() / 1000);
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

  // Fixed-step loop with interpolated drawing.
  const accumulator = createStepAccumulator(1 / movementConfig.fixedStepHz, movementConfig.maxStepsPerFrame);
  let previous: PlayerState = sim.state;
  let current: PlayerState = sim.state;
  let weaponState: WeaponState = weapon.state;
  let lastFrame: InputFrame | undefined;
  let last = clock.nowMs();
  let fps = 60;
  let frameHandle = 0;
  let running = true;
  let expeditionSteps: Promise<void> = Promise.resolve();

  const onVisibility = (): void => {
    if (!doc.hidden) last = clock.nowMs();
  };
  doc.addEventListener('visibilitychange', onVisibility);

  const frame = (): void => {
    if (!running) return;
    frameHandle = win.requestAnimationFrame(frame);
    const now = clock.nowMs();
    const deltaSeconds = Math.max(0, (now - last) / 1000);
    last = now;
    if (doc.hidden) return;

    const plan = accumulator.advance(deltaSeconds);
    for (let i = 0; i < plan.steps; i += 1) {
      const stepInput = input.sample(rig.yaw);
      lastFrame = stepInput;
      previous = current;
      current = sim.step(stepInput);
      const weaponStep = weapon.step(stepInput);
      weaponState = weaponStep.state;
      const rulePlayer = current;
      const ruleInput = stepInput;
      const ruleWeaponEvents = weaponStep.events;
      expeditionSteps = expeditionSteps.then(
        () => running ? bridge.value.step(rulePlayer, ruleInput, ruleWeaponEvents) : undefined,
      ).catch((cause: unknown) => {
        running = false;
        hud.fatal(`Expedition persistence error: ${String(cause)}`);
      });
      for (const event of weaponStep.events) handleWeaponEvent(event, current);
    }

    // Do not sweep the drawn position across the map after a respawn.
    const t = previous.respawns === current.respawns ? plan.alpha : 1;
    const feet: Vec3 = {
      x: lerp(previous.position.x, current.position.x, t),
      y: lerp(previous.position.y, current.position.y, t),
      z: lerp(previous.position.z, current.position.z, t),
    };
    const speed = Math.hypot(current.velocity.x, current.velocity.z);
    const sprinting = lastFrame !== undefined && isSprinting(lastFrame) && current.grounded && speed > 1;

    rig.update(camera, feet, deltaSeconds);
    const targetFov = options.fovDeg + (sprinting ? options.sprintFovBonusDeg : 0);
    if (Math.abs(camera.fov - targetFov) > 0.01) {
      camera.fov = lerp(camera.fov, targetFov, 1 - Math.exp(-deltaSeconds * 8));
      camera.updateProjectionMatrix();
    }
    viewmodel?.update(deltaSeconds, { speed, sprinting, grounded: current.grounded });
    impacts.update(now / 1000);

    if (deltaSeconds > 0) fps = lerp(fps, 1 / deltaSeconds, 0.1);
    hud.update({
      state: current,
      weapon: weaponState,
      reloadProgress: weaponState.phase === 'reloading' ? 1 - weaponState.reloadTicksLeft / weaponConfig.reloadTicks : 0,
      sprinting,
      reserveCapacity: weaponConfig.reserveAmmo,
      infiniteReserve: weaponConfig.infiniteReserve,
      fps,
      triangles: manifest.triangleCount,
    });
    expeditionHud.refresh();

    renderer.clear();
    renderer.render(scene, camera);
    renderer.clearDepth();
    renderer.render(viewScene, viewCamera);
  };
  frameHandle = win.requestAnimationFrame(frame);

  return {
    dispose(): void {
      running = false;
      win.cancelAnimationFrame(frameHandle);
      win.removeEventListener('resize', resize);
      win.removeEventListener('keydown', onFunctionKey);
      doc.removeEventListener('visibilitychange', onVisibility);
      input.dispose();
      rig.dispose();
      zoneOverlay.dispose();
      world.dispose();
      renderer.dispose();
    },
  };
}
