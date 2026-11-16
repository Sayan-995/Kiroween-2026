import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Mesh, Object3D } from 'three';
import { createNobleHasher, resolve, SHOWDOWN_60, type ResolvedArena } from '../src/data/config/index.js';
import type { Layout, Placement } from '../src/data/layout/types.js';
import { createAssetRegistry } from '../src/data/registry/registry.js';
import type { LayoutSchemaApi } from '../src/data/schema/layout-schema.js';
import { createFakeAssetLoader } from '../src/render/fake-asset-loader.js';
import { createNodeAssetLoader, type ReadBytes } from '../src/render/node-asset-loader.js';
import { createSceneBuilder } from '../src/render/scene-builder.js';
import type { AssetLoader } from '../src/render/asset-loader.js';

const registry = createAssetRegistry();
const arena: ResolvedArena = resolve(SHOWDOWN_60, createNobleHasher());
const assetRoot = fileURLToPath(new URL('../assets', import.meta.url));

// The Generator is not finished, so the layout is hand-built. Schema checks are covered elsewhere.
const schema: LayoutSchemaApi = {
  validate: () => [],
  parse: () => {
    throw new Error('not used');
  },
};

const rect = (cx: number, cz: number, halfW: number, halfD: number) => ({ type: 'rect' as const, cx, cz, halfW, halfD, yawDeg: 0 });

function groundTiles(): Placement[] {
  const out: Placement[] = [];
  for (let r = 0; r < arena.tileRows; r++) {
    for (let c = 0; c < arena.tileColumns; c++) {
      const cx = -arena.halfWidthMm + c * arena.tileMm + arena.tileMm / 2;
      const cz = -arena.halfDepthMm + r * arena.tileMm + arena.tileMm / 2;
      out.push({
        id: `ground-${r}-${c}`, kind: 'ground', asset: 'terrain/ground-tile',
        position: { x: cx, y: 0, z: cz }, yaw: 0, scale: 1, footprint: rect(cx, cz, arena.tileMm / 2, arena.tileMm / 2),
      });
    }
  }
  return out;
}

function boundary(skip?: string): Placement[] {
  const hw = arena.halfWidthMm;
  const hd = arena.halfDepthMm;
  const t = arena.boundaryThicknessMm;
  const boxes: Record<string, [number, number, number, number]> = {
    north: [0, -hd - t / 2, hw + t, t / 2],
    south: [0, hd + t / 2, hw + t, t / 2],
    west: [-hw - t / 2, 0, t / 2, hd],
    east: [hw + t / 2, 0, t / 2, hd],
  };
  return Object.entries(boxes)
    .filter(([name]) => name !== skip)
    .map(([name, [cx, cz, hW, hD]]) => ({
      id: `boundary-${name}`, kind: 'boundary' as const, asset: 'terrain/boundary',
      position: { x: cx, y: 0, z: cz }, yaw: 0, scale: 1, footprint: rect(cx, cz, hW, hD),
    }));
}

const at = (id: string, kind: Placement['kind'], asset: string, x: number, z: number, group?: string): Placement => ({
  id, kind, asset, position: { x, y: 0, z }, yaw: 0, scale: 1, ...(group !== undefined ? { group } : {}),
});

function layoutOf(extra: Placement[], skipSide?: string): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: arena.widthMm, depth: arena.depthMm },
      config: { id: arena.configId, hash: arena.configHash },
      coordinateConvention: 'x-east,z-south,y-up,metres',
      groundVariation: { enabled: true, tintRange: 0.1 },
      boundary: { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
      zones: [], pathways: [], crossLinks: [],
    },
    placements: [...groundTiles(), ...boundary(skipSide), ...extra],
    hidingAreas: [],
  };
}

const builder = () => createSceneBuilder({ registry, arena, layoutSchema: schema });

function trianglesOf(root: Object3D): number {
  let total = 0;
  root.traverse((o) => {
    if ((o as Mesh).isMesh !== true) return;
    const g = (o as Mesh).geometry;
    total += Math.floor((g.index?.count ?? g.getAttribute('position').count) / 3);
  });
  return total;
}

/** Real file reads, except that the named texture files look absent. */
function hiding(...names: string[]): ReadBytes {
  return async (path) => {
    if (names.some((n) => path.endsWith(n))) return undefined;
    const { readFile } = await import('node:fs/promises');
    return new Uint8Array(await readFile(path));
  };
}

describe('node asset loader against real files', () => {
  const loader = createNodeAssetLoader({ registry, assetRoot });

  it.each([
    ['kenney/barrel', 148],
    ['nature/Bush_Common', 900],
    ['nature/Rock_Medium_1', 342],
  ])('loads %s with the registry triangle count %i', async (id, expected) => {
    const result = await loader.load(id);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(trianglesOf(result.value.root)).toBe(expected);
    expect(registry.get(id)?.triangles).toBe(expected);
    expect(result.value.textureFiles.size).toBeGreaterThan(0);
  });

  it('reports an unknown asset id', async () => {
    const result = await loader.load('nature/nope');
    expect(!result.ok && result.errors[0]?.code).toBe('unknown-asset');
  });

  it('names the texture file when a texture is missing', async () => {
    const result = await createNodeAssetLoader({ registry, assetRoot, readBytes: hiding('Rocks_Diffuse.png') }).load('nature/Rock_Medium_1');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: 'missing-texture', assetId: 'nature/Rock_Medium_1', file: 'Rocks_Diffuse.png' });
  });

  it('reports a missing model file', async () => {
    const readBytes: ReadBytes = async () => new Uint8Array([1]);
    const result = await createNodeAssetLoader({ registry, assetRoot: `${assetRoot}-absent`, readBytes }).load('nature/Rock_Medium_1');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors[0]).toMatchObject({ code: 'missing-model', assetId: 'nature/Rock_Medium_1', file: 'Rock_Medium_1.gltf' });
  });

  it('reports a missing primitive texture', async () => {
    const result = await createNodeAssetLoader({ registry, assetRoot, readBytes: hiding('colormap.png') }).load('terrain/ground-tile');
    expect(!result.ok && result.errors[0]?.code).toBe('missing-texture');
  });
});

describe('scene builder with the real loader', () => {
  const real = () => createNodeAssetLoader({ registry, assetRoot });

  it('builds a scene whose triangles match the registry', async () => {
    const extra = [
      at('barrel-0', 'barrel', 'kenney/barrel', 0, 0),
      at('bush-0', 'bush', 'nature/Bush_Common', 3000, 0, 'cluster-0'),
      at('rock-0', 'rock', 'nature/Rock_Medium_1', 6000, 0),
    ];
    const result = await builder().build(layoutOf(extra), real());
    expect(result.ok ? [] : result.errors).toEqual([]);
    if (!result.ok) return;
    expect(result.stats.trianglesByKind['barrel']).toBe(148);
    expect(result.stats.trianglesByKind['bush']).toBe(900);
    expect(result.stats.trianglesByKind['rock']).toBe(342);
    expect(result.diagnostics).toEqual([]);
  });

  it('skips a rock whose texture file is missing and names the model', async () => {
    const loader = createNodeAssetLoader({ registry, assetRoot, readBytes: hiding('Rocks_Diffuse.png') });
    const extra = [at('rock-0', 'rock', 'nature/Rock_Medium_1', 0, 0), at('barrel-0', 'barrel', 'kenney/barrel', 3000, 0)];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const d = result.diagnostics.find((x) => x.code === 'missing-model');
    expect(d).toMatchObject({ placementId: 'rock-0', assetId: 'nature/Rock_Medium_1' });
    expect(d?.message).toContain('Rocks_Diffuse.png');
    expect(result.stats.trianglesByKind['rock']).toBeUndefined();
    expect(result.stats.trianglesByKind['barrel']).toBe(148);
  });

  it('fails the build when a required ground texture is missing', async () => {
    const loader = createNodeAssetLoader({ registry, assetRoot, readBytes: hiding('colormap.png') });
    const result = await builder().build(layoutOf([]), loader);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.some((e) => e.code === 'asset-load-failed' && e.file === 'colormap.png')).toBe(true);
  });

  it('reports both missing arguments together', async () => {
    const result = await builder().build(undefined as unknown as Layout, null as unknown as AssetLoader);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((e) => e.argument)).toEqual(['layout', 'loader']);
    expect(result.errors.every((e) => e.code === 'missing-argument')).toBe(true);
  });
});

describe('scene builder failure handling', () => {
  it('skips a formation whose segment texture is missing and keeps the rest', async () => {
    const walls = (g: string, asset: string) => [0, 1].map((i) => at(`${g}-${i}`, 'wall', asset, 5000 + i * 2000, 5000, g));
    const loader = createFakeAssetLoader({ registry, missingTextures: new Map([['terrain/wall-seg-4', 'colormap.png']]) });
    const extra = [...walls('formation-ok', 'terrain/wall-seg-2'), ...walls('formation-bad', 'terrain/wall-seg-4')];
    const result = await builder().build(layoutOf(extra), loader);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const d = result.diagnostics.find((x) => x.code === 'formation-asset-failed');
    expect(d).toMatchObject({ formation: 'formation-bad', assetId: 'terrain/wall-seg-4' });
    const ids: string[] = [];
    result.scene.traverse((o) => {
      if (typeof o.userData['placementId'] === 'string') ids.push(o.userData['placementId'] as string);
    });
    expect(ids).toContain('formation-ok-0');
    expect(ids).not.toContain('formation-bad-0');
  });

  it.each(['north', 'south', 'west', 'east'])('fails and names the side when the %s boundary is missing', async (side) => {
    const result = await builder().build(layoutOf([], side), createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({ code: 'missing-boundary-side', side });
  });

  it('lists every missing boundary side', async () => {
    const layout = layoutOf([]);
    const only: Layout = { ...layout, placements: layout.placements.filter((p) => p.kind !== 'boundary' || p.id === 'boundary-north') };
    const result = await builder().build(only, createFakeAssetLoader({ registry }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors.map((e) => e.side).sort()).toEqual(['east', 'south', 'west']);
  });
});
