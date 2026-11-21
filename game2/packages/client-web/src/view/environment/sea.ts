import { Box3, Group, Matrix4, Mesh, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import type { BufferGeometry, IUniform, Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { createSeaMaterial } from './terrain-materials.js';
import type { TerrainShaderInputs } from './terrain-materials.js';

/** The slab is made this much wider than the map on each side, so its walls stand just outside the island's own sides. */
const EDGE_MARGIN_M = 0.5;

export interface SeaOptions {
  readonly inputs: TerrainShaderInputs;
  readonly waterSimple: IUniform<number>;
  readonly bounds: { readonly minX: number; readonly maxX: number; readonly minZ: number; readonly maxZ: number };
  /** Height of the slab's top. */
  readonly level: number;
  /** The water pack, from `loadSeaPack`. */
  readonly pack: SeaPack;
}

export interface SeaPack {
  /** The slab's meshes, in the model's own world space, or empty when the model could not be read. */
  readonly geometries: readonly BufferGeometry[];
  readonly color: Texture | null;
  readonly roughness: Texture | null;
}

export interface Sea {
  readonly root: Group;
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

/** The slab's meshes with their node transforms baked in. The meshopt copy first, then the plain file. */
async function loadSlab(assetBase: string): Promise<BufferGeometry[]> {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  for (const url of [`${assetBase}/water/water.meshopt.glb`, `${assetBase}/water/water.glb`]) {
    try {
      const gltf = await loader.loadAsync(url);
      gltf.scene.updateMatrixWorld(true);
      const geometries: BufferGeometry[] = [];
      gltf.scene.traverse((child) => {
        const mesh = child as Mesh;
        if (mesh.isMesh !== true) return;
        geometries.push(mesh.geometry.clone().applyMatrix4(mesh.matrixWorld));
        mesh.geometry.dispose();
      });
      if (geometries.length > 0) return geometries;
    } catch {
      // The next file is tried.
    }
  }
  return [];
}

/**
 * The water pack, copied to assets/water by `pnpm assets:prepare`: the slab and its two pictures. Never fails: a part that
 * cannot be read is left out (no slab means no sea; no picture means a plain colour or an even gloss).
 */
export async function loadSeaPack(assetBase: string, anisotropy: number): Promise<SeaPack> {
  const [geometries, color, roughness] = await Promise.all([
    loadSlab(assetBase),
    loadPicture(`${assetBase}/water/water-color.jpeg`, anisotropy, true),
    loadPicture(`${assetBase}/water/water-roughness.png`, anisotropy, false),
  ]);
  return { geometries, color, roughness };
}

/**
 * The sea: the pack's slab of water, stretched over the island map with its top at sea level. It reaches the edge of the
 * map and stops there; its sides are the walls of the sea. Returns undefined without the slab.
 */
export function createSea(options: SeaOptions): Sea | undefined {
  const { bounds, pack } = options;
  if (pack.geometries.length === 0) return undefined;
  const box = new Box3();
  for (const geometry of pack.geometries) {
    geometry.computeBoundingBox();
    if (geometry.boundingBox !== null) box.union(geometry.boundingBox);
  }
  const size = box.getSize(new Vector3());
  if (size.x <= 0 || size.z <= 0) return undefined;
  // Stretched across, its depth kept: the top goes to sea level, the bottom stays far below the ground.
  const fit = new Matrix4()
    .makeTranslation((bounds.minX + bounds.maxX) / 2, options.level, (bounds.minZ + bounds.maxZ) / 2)
    .multiply(new Matrix4().makeScale((bounds.maxX - bounds.minX + 2 * EDGE_MARGIN_M) / size.x, 1, (bounds.maxZ - bounds.minZ + 2 * EDGE_MARGIN_M) / size.z))
    .multiply(new Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2, -box.max.y, -(box.min.z + box.max.z) / 2));
  const material = createSeaMaterial(options.inputs, { color: pack.color, roughness: pack.roughness }, options.waterSimple);
  const root = new Group();
  root.name = 'sea';
  const geometries = pack.geometries.map((geometry) => {
    const placed = geometry.applyMatrix4(fit);
    // Stretching changes the side normals; they are made again from the stretched shape.
    placed.computeVertexNormals();
    const mesh = new Mesh(placed, material);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    // Drawn before the see-through ground, so the rivers above sea level blend over it.
    mesh.renderOrder = -2;
    root.add(mesh);
    return placed;
  });
  return {
    root,
    dispose(): void {
      root.removeFromParent();
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
      pack.color?.dispose();
      pack.roughness?.dispose();
    },
  };
}
