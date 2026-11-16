import type { AssetEntry, AssetKind, FootprintHint, MaterialSettings } from './types.js';

export const KENNEY_PACK = 'Kenney Platformer Kit 4.1';
export const NATURE_PACK = 'Quaternius Stylized Nature MegaKit (free version)';

const KENNEY_DIR = 'Kenney/Models/GLB format';
const NATURE_DIR = 'Nature/glTF';
/** The shared Kenney palette that the GLBs point to (not `variation-a.png`). */
export const COLORMAP_PATH = `${KENNEY_DIR}/Textures/colormap.png`;
const KENNEY_TEXTURE = 'Textures/colormap.png';

interface ModelSpec {
  readonly id: string;
  readonly file: string;
  readonly kinds: readonly AssetKind[];
  readonly triangles: number;
  readonly scale: number;
  readonly jitter: number;
  readonly footprint?: FootprintHint;
  readonly texture: string;
  readonly normal?: string;
  readonly extraDeps?: readonly string[];
  readonly dominant: string;
  readonly alphaCutoff?: number;
}

const circle = (rMm: number): FootprintHint => ({ type: 'circle', rMm });
const rect = (halfWMm: number, halfDMm: number): FootprintHint => ({ type: 'rect', halfWMm, halfDMm });

function nature(s: ModelSpec): AssetEntry {
  const stem = s.file.replace(/\.gltf$/, '');
  const deps = new Set<string>([`${stem}.bin`, s.texture]);
  if (s.normal !== undefined) deps.add(s.normal);
  for (const d of s.extraDeps ?? []) deps.add(d);
  return build(s, NATURE_PACK, `${NATURE_DIR}/${s.file}`, 'glTF', [...deps].sort());
}

function kenney(s: ModelSpec): AssetEntry {
  return build(s, KENNEY_PACK, `${KENNEY_DIR}/${s.file}`, 'GLB', [KENNEY_TEXTURE]);
}

function build(s: ModelSpec, pack: string, sourcePath: string, format: 'glTF' | 'GLB', dependencies: readonly string[]): AssetEntry {
  const material: MaterialSettings = {
    baseColorSpace: 'srgb',
    baseColorTexture: s.texture,
    ...(s.normal !== undefined ? { normalTexture: s.normal, normalColorSpace: 'linear' as const } : {}),
    tint: '#ffffff',
    dominantColor: s.dominant,
    ...(s.alphaCutoff !== undefined ? { alphaCutoff: s.alphaCutoff } : {}),
    doubleSided: true,
  };
  return {
    id: s.id,
    kind: 'model',
    pack,
    sourcePath,
    format,
    license: 'CC0-1.0',
    dependencies,
    placementKinds: s.kinds,
    triangles: s.triangles,
    defaultScale: s.scale,
    scaleJitter: s.jitter,
    ...(s.footprint !== undefined ? { footprintHint: s.footprint } : {}),
    material,
  };
}

function primitive(
  id: string,
  kind: 'box' | 'plane',
  kinds: readonly AssetKind[],
  triangles: number,
  swatchUv: { readonly u: number; readonly v: number },
  dominant: string,
  footprint?: FootprintHint,
): AssetEntry {
  return {
    id,
    kind,
    pack: KENNEY_PACK,
    sourcePath: COLORMAP_PATH,
    format: 'PNG',
    license: 'CC0-1.0',
    dependencies: [],
    placementKinds: kinds,
    triangles,
    defaultScale: 1,
    scaleJitter: 0,
    ...(footprint !== undefined ? { footprintHint: footprint } : {}),
    material: {
      baseColorTexture: 'colormap.png',
      baseColorSpace: 'srgb',
      tint: '#ffffff',
      dominantColor: dominant,
      doubleSided: false,
      swatchUv,
    },
  };
}

const MASK = 0.2;

/** Entries ascending by id. dominantColor and triangles are verified by scripts/measure-assets.ts. */
export const ASSET_ENTRIES: readonly AssetEntry[] = Object.freeze([
  // Kenney models
  kenney({ id: 'kenney/barrel', file: 'barrel.glb', kinds: ['barrel', 'obstacle'], triangles: 148, scale: 2, jitter: 0, footprint: circle(260), texture: KENNEY_TEXTURE, dominant: '#b27d6e' }),
  kenney({ id: 'kenney/crate', file: 'crate.glb', kinds: ['crate', 'obstacle'], triangles: 156, scale: 2, jitter: 0, footprint: rect(250, 250), texture: KENNEY_TEXTURE, dominant: '#cc7955' }),
  kenney({ id: 'kenney/crate-strong', file: 'crate-strong.glb', kinds: ['crate', 'obstacle'], triangles: 428, scale: 2, jitter: 0, footprint: rect(300, 300), texture: KENNEY_TEXTURE, dominant: '#9b8080' }),
  kenney({ id: 'kenney/flowers', file: 'flowers.glb', kinds: ['plant', 'decoration'], triangles: 264, scale: 1.5, jitter: 0.1, texture: KENNEY_TEXTURE, dominant: '#8483ad' }),
  kenney({ id: 'kenney/rocks', file: 'rocks.glb', kinds: ['rock', 'obstacle'], triangles: 100, scale: 2, jitter: 0.15, footprint: circle(325), texture: KENNEY_TEXTURE, dominant: '#75788d' }),
  kenney({ id: 'kenney/tree', file: 'tree.glb', kinds: ['tree'], triangles: 408, scale: 2, jitter: 0.15, footprint: circle(200), texture: KENNEY_TEXTURE, dominant: '#51a275' }),
  kenney({ id: 'kenney/tree-pine', file: 'tree-pine.glb', kinds: ['tree'], triangles: 204, scale: 2, jitter: 0.15, footprint: circle(200), texture: KENNEY_TEXTURE, dominant: '#4c9b72' }),
  kenney({ id: 'kenney/tree-pine-small', file: 'tree-pine-small.glb', kinds: ['tree'], triangles: 204, scale: 2, jitter: 0.15, footprint: circle(200), texture: KENNEY_TEXTURE, dominant: '#4c9b72' }),

  // Quaternius Nature models
  // Bush_Common ships a red leaf texture; the registry swaps in the green Leaves_NormalTree_C.png (requirement 5.4).
  nature({ id: 'nature/Bush_Common', file: 'Bush_Common.gltf', kinds: ['bush'], triangles: 900, scale: 1, jitter: 0.15, footprint: circle(955), texture: 'Leaves_NormalTree_C.png', extraDeps: ['Leaves_TwistedTree_C.png'], dominant: '#587b00', alphaCutoff: MASK }),
  nature({ id: 'nature/Bush_Common_Flowers', file: 'Bush_Common_Flowers.gltf', kinds: ['bush'], triangles: 1368, scale: 1, jitter: 0.15, footprint: circle(955), texture: 'Leaves_NormalTree_C.png', extraDeps: ['Flowers.png'], dominant: '#747e44', alphaCutoff: MASK }),
  nature({ id: 'nature/Clover_1', file: 'Clover_1.gltf', kinds: ['plant', 'decoration'], triangles: 379, scale: 1, jitter: 0.2, texture: 'Leaves.png', dominant: '#72ac27', alphaCutoff: MASK }),
  nature({ id: 'nature/CommonTree_1', file: 'CommonTree_1.gltf', kinds: ['tree'], triangles: 6265, scale: 0.6, jitter: 0.1, footprint: circle(431), texture: 'Bark_NormalTree.png', normal: 'Bark_NormalTree_Normal.png', extraDeps: ['Leaves_NormalTree_C.png'], dominant: '#7f6231', alphaCutoff: MASK }),
  nature({ id: 'nature/DeadTree_1', file: 'DeadTree_1.gltf', kinds: ['tree'], triangles: 6169, scale: 0.5, jitter: 0.1, footprint: circle(575), texture: 'Bark_DeadTree.png', normal: 'Bark_DeadTree_Normal.png', dominant: '#413c3f' }),
  nature({ id: 'nature/Flower_3_Single', file: 'Flower_3_Single.gltf', kinds: ['plant', 'decoration'], triangles: 285, scale: 0.6, jitter: 0.2, texture: 'Leaves.png', extraDeps: ['Flowers.png'], dominant: '#7ea41b', alphaCutoff: MASK }),
  nature({ id: 'nature/Grass_Common_Short', file: 'Grass_Common_Short.gltf', kinds: ['plant', 'decoration'], triangles: 155, scale: 1, jitter: 0.2, texture: 'Grass.png', dominant: '#5fa009' }),
  nature({ id: 'nature/Mushroom_Common', file: 'Mushroom_Common.gltf', kinds: ['plant', 'decoration'], triangles: 880, scale: 1, jitter: 0.2, texture: 'Mushrooms.png', dominant: '#99897a' }),
  nature({ id: 'nature/Pine_1', file: 'Pine_1.gltf', kinds: ['tree'], triangles: 3947, scale: 0.6, jitter: 0.1, footprint: circle(454), texture: 'Bark_NormalTree.png', normal: 'Bark_NormalTree_Normal.png', extraDeps: ['Leaf_Pine_C.png'], dominant: '#7d5938', alphaCutoff: MASK }),
  nature({ id: 'nature/Plant_1', file: 'Plant_1.gltf', kinds: ['plant', 'decoration'], triangles: 120, scale: 1, jitter: 0.2, texture: 'Leaves.png', dominant: '#8a9f17', alphaCutoff: MASK }),
  nature({ id: 'nature/Rock_Medium_1', file: 'Rock_Medium_1.gltf', kinds: ['rock', 'obstacle'], triangles: 342, scale: 0.4, jitter: 0.15, footprint: circle(1495), texture: 'Rocks_Diffuse.png', dominant: '#505946' }),
  nature({ id: 'nature/Rock_Medium_2', file: 'Rock_Medium_2.gltf', kinds: ['rock', 'obstacle'], triangles: 244, scale: 0.4, jitter: 0.15, footprint: circle(1240), texture: 'Rocks_Diffuse.png', dominant: '#4d5745' }),
  nature({ id: 'nature/Rock_Medium_3', file: 'Rock_Medium_3.gltf', kinds: ['rock', 'obstacle'], triangles: 522, scale: 0.4, jitter: 0.15, footprint: circle(1710), texture: 'Rocks_Diffuse.png', dominant: '#4d5742' }),
  nature({ id: 'nature/TwistedTree_1', file: 'TwistedTree_1.gltf', kinds: ['tree'], triangles: 9564, scale: 0.3, jitter: 0.1, footprint: circle(1155), texture: 'Bark_TwistedTree.png', normal: 'Bark_TwistedTree_Normal.png', extraDeps: ['Leaves_TwistedTree_C.png'], dominant: '#63433f', alphaCutoff: MASK }),

  // Primitives (palette swatches of the Kenney colormap)
  primitive('terrain/boundary', 'box', ['boundary'], 12, { u: 0.531, v: 0.586 }, '#b06041'),
  primitive('terrain/ground-tile', 'plane', ['ground'], 2, { u: 0.906, v: 0.586 }, '#61cb8b'),
  primitive('terrain/wall-seg-1', 'box', ['wall'], 12, { u: 0.156, v: 0.566 }, '#a0a8c9', rect(500, 400)),
  primitive('terrain/wall-seg-2', 'box', ['wall'], 12, { u: 0.156, v: 0.566 }, '#a0a8c9', rect(1000, 400)),
  primitive('terrain/wall-seg-4', 'box', ['wall'], 12, { u: 0.156, v: 0.566 }, '#a0a8c9', rect(2000, 400)),
]);
