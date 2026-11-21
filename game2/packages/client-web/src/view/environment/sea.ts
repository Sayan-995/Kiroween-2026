import { Mesh, PlaneGeometry, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector4 } from 'three';
import type { IUniform, Texture } from 'three';
import { createSeaMaterial } from './terrain-materials.js';
import type { TerrainShaderInputs } from './terrain-materials.js';

/** How far the sea reaches past the island map on each side, in metres. The haze hides its end. */
const SEA_REACH_M = 1800;

export interface SeaOptions {
  readonly inputs: TerrainShaderInputs;
  readonly waterSimple: IUniform<number>;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  readonly level: number;
  /** The water pack pictures, from `loadSeaPictures`. */
  readonly pictures: SeaPictures;
}

export interface SeaPictures {
  readonly color: Texture | null;
  readonly roughness: Texture | null;
}

export interface Sea {
  readonly mesh: Mesh;
  dispose(): void;
}

async function loadPicture(url: string, anisotropy: number, srgb: boolean): Promise<Texture | null> {
  try {
    const texture = await new TextureLoader().loadAsync(url);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    texture.anisotropy = anisotropy;
    if (srgb) texture.colorSpace = SRGBColorSpace;
    return texture;
  } catch {
    return null;
  }
}

/**
 * The water pack's pictures (copied to assets/water by `pnpm assets:prepare`). A picture that cannot be read is null, and
 * the sea is drawn without it.
 */
export async function loadSeaPictures(assetBase: string, anisotropy: number): Promise<SeaPictures> {
  const [color, roughness] = await Promise.all([
    loadPicture(`${assetBase}/water/water-color.jpeg`, anisotropy, true),
    loadPicture(`${assetBase}/water/water-roughness.png`, anisotropy, false),
  ]);
  return { color, roughness };
}

/** One flat plane at sea level, over the island and far beyond it. */
export function createSea(options: SeaOptions): Sea {
  const { bounds } = options;
  const width = bounds.maxX - bounds.minX + 2 * SEA_REACH_M;
  const depth = bounds.maxZ - bounds.minZ + 2 * SEA_REACH_M;
  const geometry = new PlaneGeometry(width, depth, 1, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate((bounds.minX + bounds.maxX) / 2, options.level, (bounds.minZ + bounds.maxZ) / 2);
  const material = createSeaMaterial(
    options.inputs,
    { color: options.pictures.color, roughness: options.pictures.roughness, islandRect: new Vector4(bounds.minX, bounds.minZ, bounds.maxX, bounds.maxZ) },
    options.waterSimple,
  );
  const mesh = new Mesh(geometry, material);
  mesh.name = 'sea';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  // Drawn before the see-through ground, so the rivers above sea level blend over it.
  mesh.renderOrder = -2;
  return {
    mesh,
    dispose(): void {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      options.pictures.color?.dispose();
      options.pictures.roughness?.dispose();
    },
  };
}
