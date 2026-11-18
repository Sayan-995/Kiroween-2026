import {
  AmbientLight,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Scene,
  ShaderChunk,
  Vector2,
  Vector4,
  WebGLRenderTarget,
} from 'three';
import type { Texture, WebGLRenderer } from 'three';
import { addFade } from './tree-fade.js';
import { TREE_BEND } from './tree-models.js';
import type { TreeModels } from './tree-models.js';

/** Far trees: two crossed vertical quads per tree, textured from an atlas that holds one picture of each tree shape. */
export interface TreeImpostors {
  /** Two crossed quads (4 triangles), in a unit box: x and z from -1 to 1, y from 0 to 1. */
  readonly geometry: BufferGeometry;
  /** Reads a per-instance `instanceVariant` attribute (the tree shape number) and sizes and textures the quads from it. */
  readonly material: MeshStandardMaterial;
  readonly atlas: Texture;
  dispose(): void;
}

export interface ImpostorOptions {
  readonly renderer: WebGLRenderer;
  readonly models: TreeModels;
  readonly anisotropy: number;
  /** Atlas tile size in pixels. */
  readonly tileWidth?: number;
  readonly tileHeight?: number;
}

const COLUMNS = 4;
/** Empty border of each tile in pixels, so smaller mip levels do not mix neighbouring tiles. */
const PAD = 8;
const DEFAULT_TILE_WIDTH = 128;
const DEFAULT_TILE_HEIGHT = 256;
/** Colour behind the trees in the atlas, near leaf green, so the edges of leaves do not pick up black when the picture is shrunk. */
const BACKGROUND = { r: 0.05, g: 0.09, b: 0.03 } as const;

/** The back of a leaf is lit like its front. */
const FRONT_FACING_NORMAL = ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0');

function crossedQuads(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0, 0, 0, -1, 0, 0, 1, 0, 1, 1, 0, 1, -1]), 3),
  );
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(8 * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1]), 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return geometry;
}

/**
 * Draws every tree shape once, from the side, into one picture, then builds the geometry and material that show it on crossed quads.
 * Runs once at load. The renderer's state (target, viewport, clear colour) is put back afterwards. Throws when the graphics card
 * cannot render to a floating-point target; the caller then keeps the simple level instead.
 */
export function createTreeImpostors(options: ImpostorOptions): TreeImpostors {
  const { renderer, models } = options;
  const tileWidth = options.tileWidth ?? DEFAULT_TILE_WIDTH;
  const tileHeight = options.tileHeight ?? DEFAULT_TILE_HEIGHT;
  const count = models.variants.length;
  const columns = Math.min(COLUMNS, count);
  const rows = Math.ceil(count / columns);
  const padU = PAD / tileWidth;
  const padV = PAD / tileHeight;

  const target = new WebGLRenderTarget(columns * tileWidth, rows * tileHeight, {
    type: HalfFloatType,
    depthBuffer: true,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  target.texture.anisotropy = options.anisotropy;

  // The trees are lit by ambient light only, scaled so the result is their plain colour. The real sun lights the quads later.
  const scene = new Scene();
  scene.add(new AmbientLight(0xffffff, Math.PI));
  const shown = models.variants.map((variant) => {
    const detail = variant.levels[0];
    if (detail === undefined) throw new Error('tree has no levels');
    const bark = new Mesh(detail.bark, models.bark);
    const leaves = new Mesh(detail.leaves, models.leaves);
    bark.visible = false;
    leaves.visible = false;
    bark.frustumCulled = false;
    leaves.frustumCulled = false;
    scene.add(bark, leaves);
    return [bark, leaves] as const;
  });

  const previous = {
    target: renderer.getRenderTarget(),
    autoClear: renderer.autoClear,
    clearColor: renderer.getClearColor(new Color()),
    clearAlpha: renderer.getClearAlpha(),
    viewport: renderer.getViewport(new Vector4()),
    scissor: renderer.getScissor(new Vector4()),
    scissorTest: renderer.getScissorTest(),
  };
  try {
    renderer.setRenderTarget(target);
    renderer.autoClear = false;
    renderer.setClearColor(new Color(BACKGROUND.r, BACKGROUND.g, BACKGROUND.b), 0);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, target.width, target.height);
    renderer.clear();
    renderer.setScissorTest(true);
    models.variants.forEach((variant, index) => {
      const column = index % columns;
      const row = Math.floor(index / columns);
      const x = column * tileWidth;
      const y = row * tileHeight;
      renderer.setViewport(x, y, tileWidth, tileHeight);
      renderer.setScissor(x, y, tileWidth, tileHeight);
      renderer.clearDepth();
      // The picture covers the tree's width and height, and the border around it stays empty.
      const halfWidth = variant.reach / (1 - 2 * padU);
      const halfHeight = variant.height / 2 / (1 - 2 * padV);
      const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 400);
      camera.position.set(0, variant.height / 2, 100);
      camera.updateMatrixWorld();
      const parts = shown[index];
      if (parts === undefined) return;
      for (const part of parts) part.visible = true;
      renderer.render(scene, camera);
      for (const part of parts) part.visible = false;
    });
  } finally {
    renderer.setRenderTarget(previous.target);
    renderer.autoClear = previous.autoClear;
    renderer.setClearColor(previous.clearColor, previous.clearAlpha);
    renderer.setViewport(previous.viewport);
    renderer.setScissor(previous.scissor);
    renderer.setScissorTest(previous.scissorTest);
  }

  const extents = models.variants.map((variant) => new Vector2(variant.reach, variant.height));
  const material = new MeshStandardMaterial({ map: target.texture, alphaTest: 0.5, side: DoubleSide, roughness: 1, metalness: 0 });
  material.onBeforeCompile = (shader): void => {
    shader.uniforms['uImpostorExtents'] = { value: extents };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform vec2 uImpostorExtents[${count}];\nattribute float instanceVariant;`)
      .replace(
        '#include <uv_vertex>',
        /* glsl */ `#include <uv_vertex>
#ifdef USE_MAP
{
  float tile = floor(instanceVariant + 0.5);
  vec2 cell = vec2(mod(tile, ${columns}.0), floor(tile / ${columns}.0));
  vec2 inner = vec2(${padU.toFixed(6)}, ${padV.toFixed(6)}) + uv * vec2(${(1 - 2 * padU).toFixed(6)}, ${(1 - 2 * padV).toFixed(6)});
  vMapUv = (cell + inner) / vec2(${columns}.0, ${rows}.0);
}
#endif`,
      )
      .replace(
        '#include <begin_vertex>',
        /* glsl */ `#include <begin_vertex>
{
  vec2 extent = uImpostorExtents[int(instanceVariant + 0.5)];
  transformed = vec3(position.x * extent.x, position.y * extent.y, position.z * extent.x);
}
${TREE_BEND}`,
      );
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', FRONT_FACING_NORMAL);
    addFade(shader);
  };
  material.customProgramCacheKey = (): string => `tree-impostor-1-${count}-${columns}-${rows}`;

  const geometry = crossedQuads();
  return {
    geometry,
    material,
    atlas: target.texture,
    dispose(): void {
      geometry.dispose();
      material.dispose();
      target.dispose();
    },
  };
}
