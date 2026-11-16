import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
  type Material,
} from 'three';
import type { AssetEntry, AssetRegistry } from '../data/registry/types.js';
import type { AssetError } from '../ports/asset-error.js';
import type { FileSink } from '../ports/file-sink.js';
import type { AssetLoader, LoadedAsset } from './asset-loader.js';
import { createBoxGeometry, createPlaneGeometry } from './primitives.js';

export interface FakeAssetLoaderOptions {
  readonly registry: AssetRegistry;
  /** Ids that fail with a missing-model error even though the registry knows them. */
  readonly missingModels?: ReadonlySet<string>;
  /** Asset id to texture file name that fails with a missing-texture error. */
  readonly missingTextures?: ReadonlyMap<string, string>;
}

/** Fake in-memory loader. Each call to `load` returns a fresh object, and `loadCount` counts calls per id. */
export interface FakeAssetLoader extends AssetLoader {
  readonly loadCount: ReadonlyMap<string, number>;
}

/** Non-indexed mesh with exactly `triangles` triangles and a small footprint. */
function createTriangleGeometry(triangles: number): BufferGeometry {
  const positions = new Float32Array(triangles * 9);
  for (let t = 0; t < triangles; t++) {
    const x = t * 0.001;
    positions.set([x, 0, 0, x + 0.001, 0, 0, x, 0.001, 0], t * 9);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  return geometry;
}

function createGeometry(entry: AssetEntry): BufferGeometry {
  const swatch = entry.material.swatchUv ?? { u: 0, v: 0 };
  if (entry.kind === 'box') return createBoxGeometry(1, 1, 1, swatch);
  if (entry.kind === 'plane') return createPlaneGeometry(1, 1, swatch);
  return createTriangleGeometry(entry.triangles);
}

function createMaterial(entry: AssetEntry): Material {
  return new MeshStandardMaterial({ color: entry.material.tint });
}

/** Builds a loader that returns small meshes whose triangle counts equal the registry values. */
export function createFakeAssetLoader(options: FakeAssetLoaderOptions): FakeAssetLoader {
  const { registry } = options;
  const counts = new Map<string, number>();

  return {
    loadCount: counts,
    async load(assetId) {
      counts.set(assetId, (counts.get(assetId) ?? 0) + 1);
      const entry = registry.get(assetId);
      if (entry === undefined) {
        const error: AssetError = {
          code: 'unknown-asset',
          assetId,
          message: `Asset ${assetId} is not in the registry`,
        };
        return { ok: false, errors: [error] };
      }
      if (options.missingModels?.has(assetId) === true) {
        const error: AssetError = {
          code: 'missing-model',
          assetId,
          file: entry.sourcePath,
          message: `Model file ${entry.sourcePath} for ${assetId} is missing`,
        };
        return { ok: false, errors: [error] };
      }
      const missingTexture = options.missingTextures?.get(assetId);
      if (missingTexture !== undefined) {
        const error: AssetError = {
          code: 'missing-texture',
          assetId,
          file: missingTexture,
          message: `Texture ${missingTexture} for ${assetId} is missing`,
        };
        return { ok: false, errors: [error] };
      }
      const root = new Mesh(createGeometry(entry), createMaterial(entry));
      root.name = assetId;
      const value: LoadedAsset = {
        root,
        textureFiles: new Map([[entry.material.baseColorTexture, new Uint8Array([0x89, 0x50, 0x4e, 0x47])]]),
      };
      return { ok: true, value };
    },
  };
}

/** In-memory FileSink for tests. Keeps the last bytes written per path. */
export interface MemoryFileSink extends FileSink {
  readonly files: ReadonlyMap<string, Uint8Array>;
}

export function createMemoryFileSink(): MemoryFileSink {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async writeAtomic(path, bytes) {
      files.set(path, bytes.slice());
    },
  };
}
