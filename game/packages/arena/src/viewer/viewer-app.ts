import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Float32BufferAttribute,
  Group,
  LineBasicMaterial,
  LineSegments,
  OrthographicCamera,
  PCFShadowMap,
  Scene,
  type Mesh,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import type { Layout } from '../data/layout/types.js';
import { createFootprintQuery } from '../data/footprint/footprint-query.js';
import type { Generator } from '../data/generator/types.js';
import type { ArenaConfig } from '../ports/arena-config.js';
import type { AssetLoader } from '../render/asset-loader.js';
import type { SceneBuilder, SceneStats } from '../render/scene-builder-types.js';
import {
  frameArena,
  framingExtent,
  frustumFor,
  pan,
  poseFor,
  reframe,
  setTilt,
  zoomBy,
  type CameraArena,
  type CameraState,
} from './camera-controller.js';
import { collectOverlay, type SegmentList } from './overlay-geometry.js';
import { parseSeed } from './seed.js';

/** Sky colour in HSL. Lightness is at least 0.7. */
export const SKY_HSL = Object.freeze({ h: 0.58, s: 0.55, l: 0.82 });
export const SHADOW_RADIUS = 3;
export const OVERLAY_COLORS = Object.freeze({ blocking: 0xff3030, hiding: 0x30c030, zones: 0x3060ff });
export const OVERLAY_GROUP_NAME = 'debug-overlay';

const WHEEL_ZOOM_STEP = 1.1;
const OVERLAY_Y = 0.05;

export type ViewerSource = 'built' | 'glb';

/** The page elements the viewer reads and writes. Nothing else touches the DOM. */
export interface ViewerUi {
  readonly canvas: HTMLCanvasElement;
  readonly seedInput: HTMLInputElement;
  readonly regenerateButton: HTMLButtonElement;
  readonly overlayToggle: HTMLInputElement;
  readonly sourceSelect: HTMLSelectElement;
  readonly tiltInput: HTMLInputElement;
  readonly stats: HTMLElement;
  readonly errors: HTMLElement;
}

export interface ViewerDeps {
  readonly ui: ViewerUi;
  readonly createRenderer: (canvas: HTMLCanvasElement) => WebGLRenderer;
  readonly requestFrame: (callback: () => void) => number;
  readonly cancelFrame: (handle: number) => void;
  /** Registers a resize listener and returns the function that removes it. */
  readonly onResize: (callback: () => void) => () => void;
  readonly config: ArenaConfig;
  readonly defaultSeed: number;
  readonly generator: Generator;
  readonly sceneBuilder: SceneBuilder;
  readonly loader: AssetLoader;
  readonly loadDefaultLayout: () => Promise<Layout>;
  /** File name shown in messages, and the loader of `arena.glb`. */
  readonly glbFile: string;
  readonly loadGlb: () => Promise<Object3D>;
}

export interface ViewerApp {
  start(): Promise<void>;
  /** Parses the Seed field, generates, builds and swaps the arena. */
  regenerate(): Promise<void>;
  dispose(): void;
}

function wholeNumber(n: number): string {
  return String(Math.trunc(n));
}

/** Triangle, mesh and draw call numbers of any scene graph. One draw call per mesh. */
export function statsOfScene(root: Object3D): SceneStats {
  let triangles = 0;
  let meshes = 0;
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh !== true) return;
    meshes += 1;
    const g = mesh.geometry;
    triangles += Math.floor((g.index?.count ?? g.getAttribute('position').count) / 3);
  });
  return { triangles, meshes, drawCalls: meshes, trianglesByKind: {} };
}

function lineObject(segments: SegmentList, color: number, name: string): LineSegments {
  const positions: number[] = [];
  for (let i = 0; i + 3 < segments.length; i += 4) {
    positions.push(segments[i]!, OVERLAY_Y, segments[i + 1]!, segments[i + 2]!, OVERLAY_Y, segments[i + 3]!);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  const material = new LineBasicMaterial({ color, depthTest: false });
  const line = new LineSegments(geometry, material);
  line.name = name;
  line.renderOrder = 10;
  return line;
}

function disposeLines(group: Object3D): void {
  group.traverse((o) => {
    const line = o as LineSegments;
    if (line.isLineSegments !== true) return;
    line.geometry.dispose();
    (line.material as LineBasicMaterial).dispose();
  });
}

function enableShadows(root: Object3D): void {
  root.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh === true) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    }
  });
}

function cameraArenaOf(config: ArenaConfig): CameraArena {
  return { width: config.size.width, depth: config.size.depth, boundaryThickness: config.boundary.thickness };
}

/** Factory. All state lives in this closure, so each viewer is independent. */
export function createViewerApp(deps: ViewerDeps): ViewerApp {
  const { ui } = deps;
  const arenaInput = cameraArenaOf(deps.config);

  const renderer = deps.createRenderer(ui.canvas);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = new Color().setHSL(SKY_HSL.h, SKY_HSL.s, SKY_HSL.l);
  scene.add(new AmbientLight(0xffffff, 0.9));

  const sun = new DirectionalLight(0xffffff, 2.2);
  sun.position.set(30, 60, 20);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = SHADOW_RADIUS;
  sun.shadow.bias = -0.0005;
  const shadowExtent = framingExtent(arenaInput) * 0.75;
  Object.assign(sun.shadow.camera, {
    left: -shadowExtent,
    right: shadowExtent,
    top: shadowExtent,
    bottom: -shadowExtent,
    near: 1,
    far: 300,
  });
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);

  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  camera.up.set(0, 0, -1);

  const contentSlot = new Group();
  contentSlot.name = 'content';
  scene.add(contentSlot);

  let cameraState: CameraState = frameArena(arenaInput);
  let layout: Layout | undefined;
  let builtScene: Object3D | undefined;
  let builtStats: SceneStats | undefined;
  let glbScene: Object3D | undefined;
  let source: ViewerSource = 'built';
  let overlay: Group | undefined;
  let dirty = true;
  let frameHandle: number | undefined;
  let requestToken = 0;
  let seedError: string | undefined;
  let buildErrors: readonly string[] = [];
  let glbError: string | undefined;
  const cleanups: (() => void)[] = [];

  function showErrors(): void {
    const lines = [...(seedError === undefined ? [] : [seedError]), ...buildErrors, ...(glbError === undefined ? [] : [glbError])];
    ui.errors.textContent = lines.join('\n');
    ui.errors.hidden = lines.length === 0;
  }

  function showStats(stats: SceneStats | undefined): void {
    ui.stats.textContent =
      stats === undefined
        ? ''
        : `Triangles: ${wholeNumber(stats.triangles)}  Meshes: ${wholeNumber(stats.meshes)}  Draw calls: ${wholeNumber(stats.drawCalls)}`;
  }

  function applyCamera(): void {
    const w = Math.max(1, ui.canvas.clientWidth);
    const h = Math.max(1, ui.canvas.clientHeight);
    renderer.setSize(w, h, false);
    const f = frustumFor(cameraState, w / h);
    camera.left = f.left;
    camera.right = f.right;
    camera.top = f.top;
    camera.bottom = f.bottom;
    const pose = poseFor(cameraState);
    camera.position.set(pose.position.x, pose.position.y, pose.position.z);
    camera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    camera.updateProjectionMatrix();
    dirty = true;
  }

  function rebuildOverlay(): void {
    if (overlay !== undefined) {
      scene.remove(overlay);
      disposeLines(overlay);
      overlay = undefined;
    }
    dirty = true;
    if (!ui.overlayToggle.checked || layout === undefined) return;
    const segments = collectOverlay(layout, createFootprintQuery(layout));
    const group = new Group();
    group.name = OVERLAY_GROUP_NAME;
    group.add(lineObject(segments.blocking, OVERLAY_COLORS.blocking, 'overlay-blocking'));
    group.add(lineObject(segments.hiding, OVERLAY_COLORS.hiding, 'overlay-hiding'));
    group.add(lineObject(segments.zones, OVERLAY_COLORS.zones, 'overlay-zones'));
    overlay = group;
    scene.add(group);
  }

  function showSource(): void {
    const shown = source === 'glb' ? glbScene : builtScene;
    contentSlot.clear();
    if (shown !== undefined) contentSlot.add(shown);
    showStats(source === 'glb' && glbScene !== undefined ? statsOfScene(glbScene) : builtStats);
    dirty = true;
  }

  /** Builds the scene for a Layout. Keeps the current arena and shows the errors when the build fails. */
  async function adopt(next: Layout, token: number): Promise<boolean> {
    const result = await deps.sceneBuilder.build(next, deps.loader);
    if (token !== requestToken) return false;
    if (!result.ok) {
      buildErrors = result.errors.map((e) => {
        const subject = e.assetId ?? e.file ?? e.placementId ?? e.path;
        return `Build failed (${e.code})${subject === undefined ? '' : ` [${subject}]`}: ${e.message}`;
      });
      showErrors();
      return false;
    }
    buildErrors = result.diagnostics.map(
      (d) => `Skipped (${d.code})${d.assetId === undefined ? '' : ` [${d.assetId}]`}: ${d.message}`,
    );
    enableShadows(result.scene);
    layout = next;
    builtScene = result.scene;
    builtStats = result.stats;
    showErrors();
    rebuildOverlay();
    showSource();
    return true;
  }

  async function regenerate(): Promise<void> {
    const parsed = parseSeed(ui.seedInput.value);
    if (!parsed.ok) {
      seedError = `Invalid Seed: ${parsed.error}`;
      showErrors();
      return;
    }
    seedError = undefined;
    requestToken += 1;
    const token = requestToken;
    const generated = deps.generator.generate(parsed.value, deps.config);
    if (!generated.ok) {
      buildErrors = generated.errors.map((e) => `Generation failed (${e.code}): ${e.message}`);
      showErrors();
      return;
    }
    await adopt(generated.value, token);
  }

  async function chooseSource(next: ViewerSource): Promise<void> {
    if (next === 'built') {
      source = 'built';
      glbError = undefined;
      showErrors();
      showSource();
      return;
    }
    if (glbScene === undefined) {
      try {
        const loaded = await deps.loadGlb();
        enableShadows(loaded);
        glbScene = loaded;
      } catch (error) {
        glbError = `Cannot load ${deps.glbFile}: ${error instanceof Error ? error.message : String(error)}`;
        ui.sourceSelect.value = source;
        showErrors();
        return;
      }
    }
    source = 'glb';
    glbError = undefined;
    showErrors();
    showSource();
  }

  function listen<K extends keyof HTMLElementEventMap>(
    target: HTMLElement,
    type: K,
    handler: (event: HTMLElementEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ): void {
    target.addEventListener(type, handler, options);
    cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  function wireControls(): void {
    listen(ui.regenerateButton, 'click', () => void regenerate());
    listen(ui.seedInput, 'keydown', (e) => {
      if (e.key === 'Enter') void regenerate();
    });
    listen(ui.overlayToggle, 'change', rebuildOverlay);
    listen(ui.sourceSelect, 'change', () => void chooseSource(ui.sourceSelect.value === 'glb' ? 'glb' : 'built'));
    listen(ui.tiltInput, 'input', () => {
      cameraState = setTilt(cameraState, Number(ui.tiltInput.value));
      applyCamera();
    });

    let dragging: { x: number; y: number } | undefined;
    listen(ui.canvas, 'pointerdown', (e) => {
      dragging = { x: e.clientX, y: e.clientY };
      ui.canvas.setPointerCapture?.(e.pointerId);
    });
    listen(ui.canvas, 'pointermove', (e) => {
      if (dragging === undefined) return;
      const metresPerPixel = cameraState.visibleSize / Math.max(1, ui.canvas.clientWidth, ui.canvas.clientHeight);
      cameraState = pan(cameraState, -(e.clientX - dragging.x) * metresPerPixel, -(e.clientY - dragging.y) * metresPerPixel);
      dragging = { x: e.clientX, y: e.clientY };
      applyCamera();
    });
    const endDrag = (): void => {
      dragging = undefined;
    };
    listen(ui.canvas, 'pointerup', endDrag);
    listen(ui.canvas, 'pointercancel', endDrag);
    listen(
      ui.canvas,
      'wheel',
      (e) => {
        e.preventDefault();
        cameraState = zoomBy(cameraState, e.deltaY > 0 ? WHEEL_ZOOM_STEP : 1 / WHEEL_ZOOM_STEP);
        applyCamera();
      },
      { passive: false },
    );
    cleanups.push(deps.onResize(applyCamera));
  }

  function frame(): void {
    frameHandle = deps.requestFrame(frame);
    if (!dirty) return;
    dirty = false;
    renderer.render(scene, camera);
  }

  return {
    async start() {
      ui.seedInput.value = String(deps.defaultSeed);
      cameraState = reframe(cameraState, arenaInput);
      wireControls();
      applyCamera();
      frame();
      requestToken += 1;
      const token = requestToken;
      try {
        await adopt(await deps.loadDefaultLayout(), token);
      } catch (error) {
        buildErrors = [`Cannot load the default Layout: ${error instanceof Error ? error.message : String(error)}`];
        showErrors();
      }
    },
    regenerate,
    dispose() {
      if (frameHandle !== undefined) deps.cancelFrame(frameHandle);
      for (const cleanup of cleanups.splice(0)) cleanup();
      if (overlay !== undefined) disposeLines(overlay);
      renderer.dispose();
    },
  };
}
