import { WebGLRenderer } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { SHOWDOWN_60, createNobleHasher, resolve } from '../data/config/index.js';
import { DEFAULT_SEED } from '../data/generator/default-layout.js';
import { createGenerator } from '../data/generator/generator.js';
import { createDefaultWallShapeRegistry } from '../data/generator/wall-shapes/index.js';
import { createDefaultZoneLayoutRegistry } from '../data/generator/zone-layouts/index.js';
import { createAssetRegistry } from '../data/registry/registry.js';
import { createLayoutSchema } from '../data/schema/layout-schema.js';
import { createBrowserAssetLoader } from '../render/browser-asset-loader.js';
import { createSceneBuilder } from '../render/scene-builder.js';
import { createViewerApp, type ViewerUi } from './viewer-app.js';

const DEFAULT_LAYOUT_URL = 'data/default-layout.json';
const GLB_URL = 'data/arena.glb';

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`Viewer page is missing the element #${id}`);
  return found as T;
}

function readUi(): ViewerUi {
  return {
    canvas: element<HTMLCanvasElement>('arena-canvas'),
    seedInput: element<HTMLInputElement>('seed-input'),
    regenerateButton: element<HTMLButtonElement>('regenerate'),
    overlayToggle: element<HTMLInputElement>('overlay-toggle'),
    sourceSelect: element<HTMLSelectElement>('source-select'),
    tiltInput: element<HTMLInputElement>('tilt-input'),
    stats: element('stats'),
    errors: element('errors'),
  };
}

/** Composition root: wires the real browser services into the viewer. */
function main(): void {
  const hasher = createNobleHasher();
  const registry = createAssetRegistry();
  const config = SHOWDOWN_60;
  const layoutSchema = createLayoutSchema({ registry, hasher });
  const baseUrl = new URL('./', document.baseURI).href;

  const viewer = createViewerApp({
    ui: readUi(),
    createRenderer: (canvas) => new WebGLRenderer({ canvas, antialias: true }),
    requestFrame: (cb) => window.requestAnimationFrame(cb),
    cancelFrame: (handle) => window.cancelAnimationFrame(handle),
    onResize: (cb) => {
      window.addEventListener('resize', cb);
      return () => window.removeEventListener('resize', cb);
    },
    config,
    defaultSeed: DEFAULT_SEED,
    generator: createGenerator({
      registry,
      hasher,
      layoutSchema,
      wallShapes: createDefaultWallShapeRegistry(),
      zoneLayouts: createDefaultZoneLayoutRegistry(),
    }),
    sceneBuilder: createSceneBuilder({ registry, arena: resolve(config, hasher), layoutSchema }),
    loader: createBrowserAssetLoader({ registry, baseUrl }),
    loadDefaultLayout: async () => {
      const response = await fetch(new URL(DEFAULT_LAYOUT_URL, baseUrl));
      if (!response.ok) throw new Error(`${DEFAULT_LAYOUT_URL} returned ${response.status}`);
      const parsed = layoutSchema.parse(await response.text(), config);
      if (!parsed.ok) throw new Error(parsed.errors.map((e) => `${e.code}: ${e.message}`).join('; '));
      return parsed.value;
    },
    glbFile: GLB_URL,
    loadGlb: async () => (await new GLTFLoader().loadAsync(new URL(GLB_URL, baseUrl).href)).scene,
  });

  void viewer.start();
}

main();
