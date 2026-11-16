import type { Group, Material, Mesh, Object3D } from 'three';
import type { AssetRegistry } from '../data/registry/types.js';
import type { Hasher } from '../ports/hasher.js';
import type { LoadedAsset } from './asset-loader.js';
import type { ExportError } from './exporter-types.js';
import type { MaterialTextureSpec, TextureSpec } from './glb-normalize.js';

/** Texture slots the GLB must not carry. Base colour and normal are attached by the normaliser. */
const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'emissiveMap',
  'aoMap',
  'metalnessMap',
  'roughnessMap',
  'bumpMap',
  'displacementMap',
  'alphaMap',
  'lightMap',
  'envMap',
] as const;

export interface PreparedMaterials {
  readonly specs: ReadonlyMap<string, MaterialTextureSpec>;
  readonly errors: readonly ExportError[];
}

export interface PrepareMaterialsDeps {
  readonly registry: AssetRegistry;
  readonly hasher: Hasher;
  readonly assetOfPlacement: ReadonlyMap<string, string>;
  readonly loaded: ReadonlyMap<string, LoadedAsset>;
}

function assetIdOf(object: Object3D, assetOfPlacement: ReadonlyMap<string, string>): string | undefined {
  let current: Object3D | null = object;
  while (current !== null) {
    const id = (current.userData as Record<string, unknown>)['placementId'];
    if (typeof id === 'string') return assetOfPlacement.get(id);
    current = current.parent;
  }
  return undefined;
}

/** Lossless text form of the bytes (one code unit per byte), so the text Hasher port can identify content. */
function bytesToText(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x4000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  }
  return text;
}

/**
 * Gives every mesh of `root` its own copy of its material, named by asset id, with all texture slots
 * cleared, and returns the texture files the normaliser must embed per material name. Materials
 * held by the loader are never changed, so a loader that caches assets stays usable.
 */
export function prepareMaterials(root: Group, deps: PrepareMaterialsDeps): PreparedMaterials {
  const { registry, hasher, assetOfPlacement, loaded } = deps;
  const specs = new Map<string, MaterialTextureSpec>();
  const errors: ExportError[] = [];
  const copies = new Map<string, Map<Material, Material>>();
  const copyCount = new Map<string, number>();
  const keyCache = new Map<Uint8Array, string>();
  const reportedMissing = new Set<string>();

  const textureSpec = (assetId: string, file: string): TextureSpec | undefined => {
    const bytes = loaded.get(assetId)?.textureFiles.get(file);
    if (bytes === undefined) {
      const id = `${assetId}\u0000${file}`;
      if (!reportedMissing.has(id)) {
        reportedMissing.add(id);
        errors.push({
          code: 'missing-texture',
          assetId,
          file,
          message: `Texture ${file} for ${assetId} is missing`,
        });
      }
      return undefined;
    }
    let key = keyCache.get(bytes);
    if (key === undefined) {
      key = hasher.sha256Hex(bytesToText(bytes));
      keyCache.set(bytes, key);
    }
    return { key: `${file}:${key}`, name: file, bytes };
  };

  root.traverse((object) => {
    if ((object as Mesh).isMesh !== true) return;
    const mesh = object as Mesh;
    const assetId = assetIdOf(mesh, assetOfPlacement);
    const entry = assetId === undefined ? undefined : registry.get(assetId);
    if (assetId === undefined || entry === undefined) return;
    const original = mesh.material as Material | Material[];
    if (Array.isArray(original)) return;

    let perAsset = copies.get(assetId);
    if (perAsset === undefined) {
      perAsset = new Map();
      copies.set(assetId, perAsset);
    }
    let copy = perAsset.get(original);
    if (copy === undefined) {
      copy = original.clone();
      const slots = copy as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) if (slot in slots) slots[slot] = null;
      const n = copyCount.get(assetId) ?? 0;
      copyCount.set(assetId, n + 1);
      copy.name = n === 0 ? assetId : `${assetId}#${String(n)}`;
      perAsset.set(original, copy);

      const baseColor = textureSpec(assetId, entry.material.baseColorTexture);
      // The normal map is optional: it is embedded when the loader returned its file. A loader reports
      // a missing dependency itself, which fails the export before this point.
      const normalFile = entry.material.normalTexture;
      const normal =
        normalFile !== undefined && loaded.get(assetId)?.textureFiles.has(normalFile) === true
          ? textureSpec(assetId, normalFile)
          : undefined;
      if (baseColor !== undefined) {
        specs.set(copy.name, { assetId, baseColor, ...(normal !== undefined ? { normal } : {}) });
      }
    }
    mesh.material = copy;
  });

  return { specs, errors };
}
