import type { Object3D } from 'three';
import type { Result } from '../data/layout/result.js';
import type { AssetError } from '../ports/asset-error.js';

export interface LoadedAsset {
  /** Geometry and materials, unlit by itself. */
  readonly root: Object3D;
  /** Original PNG bytes by file name. */
  readonly textureFiles: ReadonlyMap<string, Uint8Array>;
}

/** Loads one asset by registry id. Primitive entries are produced by the loader too. */
export interface AssetLoader {
  load(assetId: string): Promise<Result<LoadedAsset, AssetError>>;
}
