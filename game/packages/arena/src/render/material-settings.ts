import {
  Color,
  DoubleSide,
  FrontSide,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
  type Texture,
} from 'three';
import type { AssetEntry } from '../data/registry/types.js';
import { createBoxGeometry, createPlaneGeometry } from './primitives.js';
import type { LoadedAsset } from './asset-loader.js';

/** PNG signature, used by tests and by adapters to confirm bytes were kept as read. */
export const PNG_SIGNATURE: readonly number[] = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type TextureOverridePlan = 'keep' | 'override';

/**
 * Decides whether the registry base colour texture replaces the one the model uses. The registry texture is
 * applied only when the model does not use it and has exactly one textured material (green leaves for
 * Bush_Common, which ships a red texture).
 */
export function planTextureOverride(
  usedBaseTextures: readonly string[],
  registryTexture: string,
): TextureOverridePlan {
  const used = new Set(usedBaseTextures);
  if (used.has(registryTexture)) return 'keep';
  return used.size === 1 ? 'override' : 'keep';
}

export interface UvTransform {
  readonly offset: readonly [number, number];
  readonly scale: readonly [number, number];
  readonly rotation: number;
}

export function isIdentityTransform(t: UvTransform): boolean {
  return t.offset[0] === 0 && t.offset[1] === 0 && t.scale[0] === 1 && t.scale[1] === 1 && t.rotation === 0;
}

/** KHR_texture_transform values mapped onto the Three.js texture matrix inputs. */
export function applyUvTransform(texture: Texture, t: UvTransform): void {
  texture.offset.set(t.offset[0], t.offset[1]);
  texture.repeat.set(t.scale[0], t.scale[1]);
  texture.rotation = t.rotation;
}

/** Registry settings that apply to every material of a loaded model: tint, sidedness and alpha cutoff. */
export function applyEntrySettings(
  material: MeshStandardMaterial,
  entry: AssetEntry,
  isMask: boolean,
): void {
  material.color.multiply(new Color(entry.material.tint));
  material.side = entry.material.doubleSided ? DoubleSide : FrontSide;
  if (isMask) {
    const cutoff = entry.material.alphaCutoff ?? material.alphaTest;
    material.alphaTest = cutoff;
    material.transparent = false;
  }
  material.needsUpdate = true;
}

/** Collects every distinct material below a root. */
export function collectMaterials(root: { traverse(cb: (o: unknown) => void): void }): Material[] {
  const found = new Set<Material>();
  root.traverse((o) => {
    if (o instanceof Mesh) {
      const list = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of list) found.add(m as Material);
    }
  });
  return [...found];
}

function geometryFor(entry: AssetEntry): BufferGeometry {
  const swatch = entry.material.swatchUv ?? { u: 0, v: 0 };
  return entry.kind === 'plane'
    ? createPlaneGeometry(1, 1, swatch)
    : createBoxGeometry(1, 1, 1, swatch);
}

/** Primitive entry (box or plane) with the swatch UV on the shared colormap. Unit size, scaled by the caller. */
export function createPrimitiveAsset(
  entry: AssetEntry,
  texture: Texture,
  bytes: Uint8Array,
): LoadedAsset {
  texture.name = entry.material.baseColorTexture;
  texture.colorSpace = SRGBColorSpace;
  texture.flipY = false;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  const material = new MeshStandardMaterial({
    map: texture,
    color: new Color(entry.material.tint),
    metalness: 0,
    roughness: 1,
    side: entry.material.doubleSided ? DoubleSide : FrontSide,
  });
  material.name = entry.id;
  const mesh = new Mesh(geometryFor(entry), material);
  mesh.name = entry.id;
  return {
    root: mesh,
    textureFiles: new Map([[entry.material.baseColorTexture, bytes.slice()]]),
  };
}
