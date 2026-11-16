import { describe, expect, it } from 'vitest';
import type { BufferGeometry, Mesh } from 'three';
import { createAssetRegistry } from '../data/registry/registry.js';
import { createFakeAssetLoader, createMemoryFileSink } from './fake-asset-loader.js';
import { createBoxGeometry, createPlaneGeometry } from './primitives.js';

const registry = createAssetRegistry();

function triangles(geometry: BufferGeometry): number {
  return (geometry.index?.count ?? geometry.getAttribute('position').count) / 3;
}

describe('primitive geometry', () => {
  const swatch = { u: 0.25, v: 0.75 };

  it('box has 24 vertices, 12 triangles and palette UVs', () => {
    const g = createBoxGeometry(2, 1, 3, swatch);
    expect(g.getAttribute('position').count).toBe(24);
    expect(triangles(g)).toBe(12);
    const uv = g.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) {
      expect(uv.getX(i)).toBeCloseTo(0.25);
      expect(uv.getY(i)).toBeCloseTo(0.75);
    }
  });

  it('plane is flat at Y 0, has 2 triangles and faces +Y', () => {
    const g = createPlaneGeometry(10, 10, swatch);
    const pos = g.getAttribute('position');
    expect(triangles(g)).toBe(2);
    for (let i = 0; i < pos.count; i++) {
      expect(pos.getY(i)).toBeCloseTo(0);
      expect(g.getAttribute('normal').getY(i)).toBeCloseTo(1);
    }
  });
});

describe('fake asset loader', () => {
  it('returns meshes whose triangle count matches the registry', async () => {
    const loader = createFakeAssetLoader({ registry });
    for (const id of ['kenney/barrel', 'nature/Bush_Common', 'terrain/wall-seg-2', 'terrain/ground-tile']) {
      const result = await loader.load(id);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(triangles((result.value.root as Mesh).geometry)).toBe(registry.get(id)?.triangles);
      expect(result.value.textureFiles.size).toBe(1);
    }
    expect(loader.loadCount.get('kenney/barrel')).toBe(1);
  });

  it('returns one error for an unknown id, a missing model and a missing texture', async () => {
    const loader = createFakeAssetLoader({
      registry,
      missingModels: new Set(['kenney/crate']),
      missingTextures: new Map([['kenney/barrel', 'colormap.png']]),
    });
    const unknown = await loader.load('nope/none');
    const model = await loader.load('kenney/crate');
    const texture = await loader.load('kenney/barrel');
    expect(unknown.ok === false && unknown.errors).toMatchObject([{ code: 'unknown-asset', assetId: 'nope/none' }]);
    expect(model.ok === false && model.errors).toMatchObject([{ code: 'missing-model', assetId: 'kenney/crate' }]);
    expect(texture.ok === false && texture.errors).toMatchObject([
      { code: 'missing-texture', assetId: 'kenney/barrel', file: 'colormap.png' },
    ]);
    expect((await loader.load('kenney/rocks')).ok).toBe(true);
  });
});

describe('memory file sink', () => {
  it('stores a copy of the bytes per path', async () => {
    const sink = createMemoryFileSink();
    const bytes = new Uint8Array([1, 2, 3]);
    await sink.writeAtomic('a.glb', bytes);
    bytes[0] = 9;
    expect(Array.from(sink.files.get('a.glb') ?? [])).toEqual([1, 2, 3]);
  });
});
