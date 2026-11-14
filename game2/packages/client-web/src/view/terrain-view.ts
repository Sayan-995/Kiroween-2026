import type { Object3D } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

/** Loads the terrain exactly as authored: no scale, no recentring, no rotation, no vertex edits. */
export async function loadTerrainView(url: string): Promise<Object3D> {
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
}
