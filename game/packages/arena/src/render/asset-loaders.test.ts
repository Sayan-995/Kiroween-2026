import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Mesh, MeshStandardMaterial, DoubleSide, Texture, type Object3D } from 'three';
import { createAssetRegistry } from '../data/registry/registry.js';
import type { AssetError } from '../ports/asset-error.js';
import type { LoadedAsset } from './asset-loader.js';
import { createBrowserAssetLoader } from './browser-asset-loader.js';
import { PNG_SIGNATURE, planTextureOverride } from './material-settings.js';
import { createNodeAssetLoader } from './node-asset-loader.js';

const registry = createAssetRegistry();
const assetRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../assets');

function triangles(root: Object3D): number {
  let total = 0;
  root.traverse((o) => {
    if (o instanceof Mesh) {
      const g = o.geometry;
      total += (g.index?.count ?? g.getAttribute('position').count) / 3;
    }
  });
  return total;
}

function firstMaterial(root: Object3D): MeshStandardMaterial {
  let found: MeshStandardMaterial | undefined;
  root.traverse((o) => {
    if (found === undefined && o instanceof Mesh) found = o.material as MeshStandardMaterial;
  });
  if (found === undefined) throw new Error('no mesh');
  return found;
}

async function mustLoad(load: () => Promise<{ ok: boolean }>): Promise<LoadedAsset> {
  const result = (await load()) as { ok: true; value: LoadedAsset } | { ok: false; errors: AssetError[] };
  if (!result.ok) throw new Error(result.errors.map((e) => e.message).join('; '));
  return result.value;
}

describe('node asset loader with real files', () => {
  const loader = createNodeAssetLoader({ registry, assetRoot });

  it.each([
    ['kenney/barrel', 148],
    ['nature/Bush_Common', 900],
    ['nature/Rock_Medium_1', 342],
  ])('loads %s with %i triangles', async (id, expected) => {
    const asset = await mustLoad(() => loader.load(id));
    expect(triangles(asset.root)).toBe(expected);
    const entry = registry.get(id)!;
    const png = asset.textureFiles.get(entry.material.baseColorTexture);
    expect(png).toBeDefined();
    expect([...png!.slice(0, 8)]).toEqual([...PNG_SIGNATURE]);
  });

  it('applies the green leaf texture, cutoff and double sided from the registry to Bush_Common', async () => {
    const asset = await mustLoad(() => loader.load('nature/Bush_Common'));
    const material = firstMaterial(asset.root);
    expect(material.map?.name).toBe('Leaves_NormalTree_C.png');
    expect(material.map?.image).toBeFalsy();
    expect(material.alphaTest).toBeCloseTo(0.2);
    expect(material.side).toBe(DoubleSide);
    expect(asset.textureFiles.has('Leaves_NormalTree_C.png')).toBe(true);
  });

  it('keeps the model texture when it already matches the registry', async () => {
    const asset = await mustLoad(() => loader.load('nature/Rock_Medium_1'));
    expect(firstMaterial(asset.root).map?.name).toBe('Rocks_Diffuse.png');
  });

  it('produces primitives with the swatch UV', async () => {
    const ground = await mustLoad(() => loader.load('terrain/ground-tile'));
    const wall = await mustLoad(() => loader.load('terrain/wall-seg-2'));
    expect(triangles(ground.root)).toBe(2);
    expect(triangles(wall.root)).toBe(12);
    const uv = (wall.root as Mesh).geometry.getAttribute('uv');
    expect(uv.getX(0)).toBeCloseTo(0.156);
    expect(uv.getY(0)).toBeCloseTo(0.566);
  });

  it('reports an unknown asset', async () => {
    const result = await loader.load('nope/none');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe('unknown-asset');
  });

  it('returns one missing-texture error with asset id and file name and leaves other assets unchanged', async () => {
    const missing = 'Leaves_NormalTree_C.png';
    const flaky = createNodeAssetLoader({
      registry,
      assetRoot,
      readBytes: async (path) => {
        if (path.endsWith(missing)) return undefined;
        return new Uint8Array(await readFile(path));
      },
    });
    const before = await mustLoad(() => flaky.load('kenney/barrel'));
    const bush = await flaky.load('nature/Bush_Common');
    expect(bush.ok).toBe(false);
    if (!bush.ok) {
      expect(bush.errors).toHaveLength(1);
      expect(bush.errors[0]).toMatchObject({ code: 'missing-texture', assetId: 'nature/Bush_Common', file: missing });
    }
    const after = await mustLoad(() => flaky.load('kenney/barrel'));
    expect(triangles(before.root)).toBe(148);
    expect(triangles(after.root)).toBe(148);
    expect(firstMaterial(before.root).map?.name).toBe(firstMaterial(after.root).map?.name);
    const rock = await mustLoad(() => flaky.load('nature/Rock_Medium_1'));
    expect(triangles(rock.root)).toBe(342);
  });
});

describe('texture override plan', () => {
  it('overrides only when the registry texture is unused and the model has one textured material', () => {
    expect(planTextureOverride(['a.png'], 'b.png')).toBe('override');
    expect(planTextureOverride(['b.png'], 'b.png')).toBe('keep');
    expect(planTextureOverride(['a.png', 'c.png'], 'b.png')).toBe('keep');
  });
});

describe('browser asset loader', () => {
  const baseUrl = 'http://assets.test/base/';
  const served = async (url: string): Promise<Response> => {
    const prefix = new URL(baseUrl).pathname;
    const path = decodeURIComponent(new URL(url).pathname.slice(prefix.length));
    try {
      return new Response(new Uint8Array(await readFile(join(assetRoot, path))));
    } catch {
      return new Response(null, { status: 404 });
    }
  };
  const fetchImpl = ((input: RequestInfo | URL) => served(String(input))) as typeof fetch;
  const createTexture = async (): Promise<Texture> => new Texture();

  it('loads a primitive through the injected base URL', async () => {
    const loader = createBrowserAssetLoader({ registry, baseUrl, fetch: fetchImpl, createTexture });
    const asset = await mustLoad(() => loader.load('terrain/boundary'));
    expect(triangles(asset.root)).toBe(12);
    expect([...asset.textureFiles.get('colormap.png')!.slice(0, 8)]).toEqual([...PNG_SIGNATURE]);
  });

  it('returns a missing-texture error naming the asset and file', async () => {
    const withGaps = ((input: RequestInfo | URL) =>
      String(input).endsWith('Leaves_NormalTree_C.png')
        ? Promise.resolve(new Response(null, { status: 404 }))
        : served(String(input))) as typeof fetch;
    const loader = createBrowserAssetLoader({ registry, baseUrl, fetch: withGaps, createTexture });
    const result = await loader.load('nature/Bush_Common');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toMatchObject({ code: 'missing-texture', assetId: 'nature/Bush_Common', file: 'Leaves_NormalTree_C.png' });
    }
  });

  it('returns a missing-model error when the model file is not served', async () => {
    const noModels = ((input: RequestInfo | URL) =>
      String(input).endsWith('.gltf') || String(input).endsWith('.glb')
        ? Promise.resolve(new Response(null, { status: 404 }))
        : served(String(input))) as typeof fetch;
    const loader = createBrowserAssetLoader({ registry, baseUrl, fetch: noModels, createTexture });
    const result = await loader.load('kenney/barrel');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatchObject({ code: 'missing-model', assetId: 'kenney/barrel' });
  });
});
