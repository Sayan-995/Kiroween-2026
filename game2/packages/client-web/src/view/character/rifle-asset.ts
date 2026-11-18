import { Box3, CanvasTexture, Group, MeshStandardMaterial, NoColorSpace, SRGBColorSpace, Vector3 } from 'three';
import type { Material, Mesh, Object3D, Texture } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import type { TextureSource } from '../texture-source.js';
import { createMuzzleFlash } from './rifle-prop.js';
import type { RiflePropInstance } from './rifle-prop.js';

export interface RifleAsset {
  /** Makes one more rifle. Geometry and textures are shared. */
  instantiate(): RiflePropInstance;
  dispose(): void;
}

export interface LoadRifleOptions {
  /** Prefix of the prepared rifle files, for example `/assets/m16`. */
  readonly baseUrl: string;
  /** The pack's maps are 4096 pixels square. Characters are seen from a distance, so they are shrunk to this size. */
  readonly textureSize?: number;
  /** Source of the compressed maps. Without it the plain pictures are loaded. */
  readonly textures?: TextureSource;
}

/** Length of the drawn rifle in metres (the model has no unit; a real M16A3 is about 1 m). */
const RIFLE_LENGTH_METERS = 0.99;
const MUZZLE_FLASH_METERS = 0.4;
const MAP_NAMES = { color: 'm16_M16A3_BaseColor.png', metalness: 'm16_M16A3_Metallic.png', normal: 'm16_M16A3_Normal.png', roughness: 'm16_M16A3_Roughness.png' };
/** Mesh names in the FBX. The grip anchors the rifle to the hand; the barrel gives the muzzle. */
const GRIP_MESH = 'PISTOL_GRIP';
const BARREL_MESH = 'BARREL';

/** Loads an image and draws it at a smaller size, so the GPU holds a 1024 map instead of a 4096 one. */
async function loadShrunk(url: string, size: number, srgb: boolean): Promise<Texture> {
  const image = new Image();
  image.src = url;
  await image.decode();
  const width = Math.min(size, image.naturalWidth);
  const height = Math.max(1, Math.round((width * image.naturalHeight) / image.naturalWidth));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('No 2D canvas to shrink the rifle textures');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(image, 0, 0, width, height);
  const texture = new CanvasTexture(canvas);
  if (srgb) texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Loads the M16 (assets/M16). The file is plain meshes in a rifle-sized frame with the barrel along -Z,
 * so nothing needs rebinding: each prop turns it around, scales it to metres and puts the pistol grip at the origin.
 */
/** The compressed map (made at the shrunk size by `pnpm assets:prepare`) when the GPU can use it, else the picture drawn small through a canvas. */
async function loadMap(textures: TextureSource | undefined, url: string, size: number, srgb: boolean): Promise<Texture> {
  if (textures?.compressed !== true) return loadShrunk(url, size, srgb);
  const texture = await textures.load(url, srgb ? SRGBColorSpace : NoColorSpace);
  texture.anisotropy = 4;
  return texture;
}

export async function loadRifleAsset({ baseUrl, textureSize = 1024, textures }: LoadRifleOptions): Promise<RifleAsset> {
  const model = await new FBXLoader().loadAsync(`${baseUrl}/rifle.fbx`);
  const [color, metalness, normal, roughness] = await Promise.all([
    loadMap(textures, `${baseUrl}/textures/${MAP_NAMES.color}`, textureSize, true),
    loadMap(textures, `${baseUrl}/textures/${MAP_NAMES.metalness}`, textureSize, false),
    loadMap(textures, `${baseUrl}/textures/${MAP_NAMES.normal}`, textureSize, false),
    loadMap(textures, `${baseUrl}/textures/${MAP_NAMES.roughness}`, textureSize, false),
  ]);
  const material = new MeshStandardMaterial({ name: 'M16A3', map: color, normalMap: normal, metalnessMap: metalness, roughnessMap: roughness, metalness: 1, roughness: 1 });
  const replaced: Material[] = [];
  model.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true) return;
    for (const old of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) replaced.push(old);
    mesh.material = material;
    mesh.frustumCulled = false;
  });
  for (const old of replaced) old.dispose();

  model.updateMatrixWorld(true);
  const whole = new Box3().setFromObject(model, true);
  const toMeters = RIFLE_LENGTH_METERS / (whole.max.z - whole.min.z);
  const gripMesh = model.getObjectByName(GRIP_MESH);
  const barrelMesh = model.getObjectByName(BARREL_MESH);
  if (gripMesh === undefined || barrelMesh === undefined) throw new Error(`The rifle file is missing ${GRIP_MESH} or ${BARREL_MESH}`);
  const gripBox = new Box3().setFromObject(gripMesh, true);
  const barrelBox = new Box3().setFromObject(barrelMesh, true);
  const grip = gripBox.getCenter(new Vector3());
  // The muzzle is the front end of the barrel (smallest z), in the middle of its cross section.
  const tip = barrelBox.getCenter(new Vector3());
  tip.z = barrelBox.min.z;

  // Turn the file half way round (so the barrel points along +Z), scale it to metres, and move the grip to the origin.
  // A point p of the file ends up at (-p.x, p.y, -p.z) * toMeters + offset, with offset chosen so that the grip lands on the origin.
  const place = (p: Vector3, out: Vector3): Vector3 => out.set(-(p.x - grip.x) * toMeters, (p.y - grip.y) * toMeters, -(p.z - grip.z) * toMeters);
  const offset = new Vector3(grip.x * toMeters, -grip.y * toMeters, grip.z * toMeters);
  const muzzlePosition = place(tip, new Vector3());

  return {
    instantiate(): RiflePropInstance {
      const root = new Group();
      root.name = 'rifle-m16';
      const body: Object3D = model.clone(true);
      body.rotation.y = Math.PI;
      body.scale.setScalar(toMeters);
      body.position.copy(offset);
      root.add(body);
      const muzzle = new Group();
      muzzle.name = 'muzzle';
      muzzle.position.copy(muzzlePosition);
      root.add(muzzle);
      const flash = createMuzzleFlash(MUZZLE_FLASH_METERS);
      muzzle.add(flash.sprite);
      return { root, muzzle, flash: flash.flash, update: flash.update, dispose: flash.dispose };
    },
    dispose(): void {
      material.dispose();
      for (const texture of [color, metalness, normal, roughness]) texture.dispose();
    },
  };
}
