import { AnimationClip, AnimationMixer, Box3, DoubleSide, Group, LoadingManager, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import type { ColorSpace, Material, Mesh, Object3D, SkinnedMesh, Texture } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { FormSpec } from '@game2/sim';
import { DeferredTextureLoader } from '../texture-source.js';
import type { TextureSource } from '../texture-source.js';
import type { ActorBody, BodyFactory, BodyFrame } from './actor-body.js';

/** The standing idle, next to the model in the prepared folder. */
const IDLE_FILE = 'Orc Idle.fbx';
/** The pictures `pnpm assets:prepare` copies into `textures/`, named so that the compression step tells colour from normal maps. */
const MAPS = {
  bodyColor: 'body_color.jpg',
  bodyNormal: 'body_normal.jpg',
  furColor: 'fur_color.png',
  furNormal: 'fur_normal.jpg',
  eyesColor: 'eyes_color.jpg',
  eyesNormal: 'eyes_normal.jpg',
} as const;
/**
 * The colour pictures are dark (the skin averages about 16 % brightness): they are brightened and lit a little by
 * themselves so the shadowed side keeps its colour, while the sun still shapes the body.
 */
const COLOR_BOOST = 1.6;
const SELF_LIGHT = 0.12;
/**
 * The fur is cards whose picture is mostly see-through, with soft-edged strands: pixels below this alpha are not drawn.
 * With alpha to coverage (the game renders with multisampling) the strands keep soft edges without sorting the cards.
 */
const FUR_ALPHA_CUTOFF = 0.3;
/** Frames sampled to find where the idle stands. */
const SAMPLES = 16;
/** The node the clip moves as a whole; its position track only slides the body forward, so it is dropped. */
const ARMATURE_POSITION = 'Armature.position';
const HIPS = 'root_hips';

/** The loaded Kong at rest, its idle and how to stand it on the origin. Every body clones it, so geometry and textures are shared. */
export interface KongModel {
  readonly template: Object3D;
  readonly idle: AnimationClip;
  /** Height of the idle pose in model units. A body is scaled so that this is the snapshot's height. */
  readonly height: number;
  /** Shift (model units) that puts the idle's feet on the ground and its hips over the origin. */
  readonly offset: Vector3;
}

/** Loads a picture that repeats: the fur cards' texture coordinates run from 1 to 3, as the FBX's materials expect. */
async function loadTexture(textures: TextureSource | undefined, url: string, colorSpace: ColorSpace): Promise<Texture> {
  const texture = textures !== undefined ? await textures.load(url, colorSpace) : await new TextureLoader().loadAsync(url);
  texture.colorSpace = colorSpace;
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return texture;
}

/**
 * The FBX (converted from an XPS model) wires its materials wrongly: a missing `flatspec.jpg` as colour, the colour
 * picture as transparency and the fur at opacity 0. Every mesh gets a new material from the right pictures instead.
 */
function applyMaterials(model: Object3D, maps: Readonly<Record<keyof typeof MAPS, Texture>>): void {
  const lit = (options: ConstructorParameters<typeof MeshStandardMaterial>[0]): MeshStandardMaterial => {
    const material = new MeshStandardMaterial({ metalness: 0, ...options });
    material.color.setScalar(COLOR_BOOST);
    material.emissiveMap = material.map;
    material.emissive.setScalar(SELF_LIGHT);
    return material;
  };
  const fur = lit({ name: 'kong-fur', map: maps.furColor, normalMap: maps.furNormal, roughness: 0.95, alphaTest: FUR_ALPHA_CUTOFF, alphaToCoverage: true, side: DoubleSide });
  const eyes = lit({ name: 'kong-eyes', map: maps.eyesColor, normalMap: maps.eyesNormal, roughness: 0.3 });
  const body = lit({ name: 'kong-body', map: maps.bodyColor, normalMap: maps.bodyNormal, roughness: 0.85 });
  model.traverse((object) => {
    const mesh = object as Mesh;
    if (mesh.isMesh !== true) return;
    const old = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of old) disposeMaterial(material);
    mesh.material = /Fur/.test(mesh.name) ? fur : /Eyes/.test(mesh.name) ? eyes : body;
    // The idle leaves the bind-pose bounds, so never cull.
    mesh.frustumCulled = false;
  });
}

function disposeMaterial(material: Material): void {
  const slots = material as unknown as Record<string, unknown>;
  for (const value of Object.values(slots)) if ((value as Texture | null)?.isTexture === true) (value as Texture).dispose();
  material.dispose();
}

/** Measures the idle on a copy of the model: its height, and the shift that stands it on the origin. */
export function measureIdle(template: Object3D, idle: AnimationClip): { readonly height: number; readonly offset: Vector3 } {
  const copy = cloneSkinned(template);
  const hips = copy.getObjectByName(HIPS);
  if (hips === undefined) throw new Error(`the Kong model has no ${HIPS} bone`);
  const mixer = new AnimationMixer(copy);
  mixer.clipAction(idle).play();
  const point = new Vector3();
  const centre = new Vector3();
  for (let i = 0; i < SAMPLES; i += 1) {
    mixer.setTime((idle.duration * i) / SAMPLES);
    copy.updateMatrixWorld(true);
    centre.add(hips.getWorldPosition(point));
  }
  centre.divideScalar(SAMPLES);
  // One exact bound of the skinned meshes, at the start of the idle (it only breathes after that).
  mixer.setTime(0);
  copy.updateMatrixWorld(true);
  const bounds = new Box3().setFromObject(copy, true);
  mixer.stopAllAction();
  mixer.uncacheRoot(copy);
  return { height: bounds.max.y - bounds.min.y, offset: new Vector3(-centre.x, -bounds.min.y, -centre.z) };
}

/** The idle was made on this skeleton, so its tracks apply as they are, without the slide of the whole body. */
export function idleInPlace(source: AnimationClip): AnimationClip {
  return new AnimationClip('kong.idle', source.duration, source.tracks.filter((track) => track.name !== ARMATURE_POSITION));
}

/** Loads the Kong model, its pictures and the standing idle once. */
export async function loadKongModel(spec: FormSpec, assetBase: string, textures: TextureSource | undefined): Promise<KongModel> {
  const asset = spec.asset;
  if (asset === undefined) throw new Error('the form has no asset');
  const base = `${assetBase}/${asset.folder}`;
  // The FBX names its pictures by absolute Windows paths, some of them missing: nothing it names is downloaded.
  const manager = new LoadingManager();
  manager.addHandler(/\.(png|jpe?g|tga|bmp)$/i, new DeferredTextureLoader(manager));
  const fbx = new FBXLoader(manager);
  const file = (name: string): string => `${base}/${encodeURIComponent(name)}`;
  const tryLoad = async (name: string): Promise<Object3D> => {
    try {
      return await fbx.loadAsync(file(name));
    } catch (cause) {
      throw new Error(`Could not load ${asset.folder}/${name}: ${String(cause)}`);
    }
  };
  const map = (name: string, colorSpace: ColorSpace): Promise<Texture> => loadTexture(textures, `${base}/textures/${name}`, colorSpace);
  const [template, idleFile, bodyColor, bodyNormal, furColor, furNormal, eyesColor, eyesNormal] = await Promise.all([
    tryLoad(asset.model),
    tryLoad(IDLE_FILE),
    map(MAPS.bodyColor, SRGBColorSpace),
    map(MAPS.bodyNormal, NoColorSpace),
    map(MAPS.furColor, SRGBColorSpace),
    map(MAPS.furNormal, NoColorSpace),
    map(MAPS.eyesColor, SRGBColorSpace),
    map(MAPS.eyesNormal, NoColorSpace),
  ]);
  applyMaterials(template, { bodyColor, bodyNormal, furColor, furNormal, eyesColor, eyesNormal });
  let skinned = 0;
  template.traverse((object) => {
    if ((object as SkinnedMesh).isSkinnedMesh === true) skinned += 1;
  });
  if (skinned === 0) throw new Error(`${asset.model} has no skinned mesh`);
  const source = idleFile.animations[0];
  if (source === undefined) throw new Error(`${IDLE_FILE} has no animation`);
  const idle = idleInPlace(source);
  const { height, offset } = measureIdle(template, idle);
  if (!(height > 0)) throw new Error('the Kong model has no height');
  return { template, idle, height, offset };
}

/** Kong standing: the idle loops whatever the character does (walk and run clips come later). */
export function createKongBodyFactory(model: KongModel): BodyFactory {
  return (): ActorBody => {
    const clone = cloneSkinned(model.template);
    const holder = new Group();
    holder.add(clone);
    clone.position.copy(model.offset);
    const root = new Group();
    root.add(holder);
    const mixer = new AnimationMixer(clone);
    mixer.clipAction(model.idle).play();
    let scale = Number.NaN;
    return {
      root,
      update({ current, deltaSeconds }: BodyFrame): void {
        const bodyScale = current.height / model.height;
        if (bodyScale !== scale) {
          scale = bodyScale;
          holder.scale.setScalar(bodyScale);
        }
        mixer.update(deltaSeconds);
      },
      onShot(): void {},
      muzzleWorld(): Vector3 | undefined {
        return undefined;
      },
      dispose(): void {
        mixer.stopAllAction();
        mixer.uncacheRoot(clone);
        root.removeFromParent();
      },
    };
  };
}
