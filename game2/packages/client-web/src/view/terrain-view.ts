import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { TextureSource } from './texture-source.js';

/**
 * Loads the terrain exactly as authored: no scale, no recentring, no rotation, no vertex edits.
 * With a texture source the copy with compressed textures is preferred; its geometry is the same file's.
 */
export async function loadTerrainView(url: string, textures?: TextureSource): Promise<Object3D> {
  const gltf = textures === undefined ? await new GLTFLoader().loadAsync(url) : await textures.loadGltf(url);
  return gltf.scene;
}
