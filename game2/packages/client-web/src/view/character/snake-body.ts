import { AnimationMixer, Box3, Group, ImageLoader, Matrix3, Matrix4, MeshStandardMaterial, Vector3, VectorKeyframeTrack } from 'three';
import type { AnimationClip, Material, Mesh, Object3D, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { ActorBody, BodyFactory, BodyFrame } from './actor-body.js';
import { applySnakeSkin } from './snake-skin.js';

/**
 * The parts of the snake model (`assets/animals/Snake/exported-model.glb`) that the body uses. The model faces +Z,
 * lies along -Z and is about 4 model units long. Its chain of bones starts at the head, so the position track of the
 * head bone moves the whole snake.
 */
const SNAKE_RIG = {
  /** Rearing up with the head raised, swaying: played while the snake stands. */
  standClip: 'Idle',
  /** Slithering in place: played while it moves. */
  moveClip: 'Side_winding',
  chainRoot: 'head',
  headTip: 'head_tip',
} as const;

/** Frames sampled per clip to measure it. */
const SAMPLES = 48;
/** Speed (model units per second) at which the slither clip looks right at its own pace. It plays faster or slower with the speed. */
const SLITHER_UNITS_PER_SECOND = 1.6;
const MIN_SLITHER_RATE = 0.5;
const MAX_SLITHER_RATE = 3;
/** Seconds that the change between standing and slithering takes. */
const BLEND_SECONDS = 0.2;

/** Where the skin pictures are (see `snake-skin.ts`). */
export interface SnakeSkinUrls {
  /** The scale pattern. */
  readonly skin: string;
  readonly eye: string;
}

/** The loaded snake, kept at rest. Every body clones it, so the geometry and the texture are shared. */
export interface SnakeModel {
  readonly scene: Object3D;
  readonly stand: AnimationClip;
  readonly move: AnimationClip;
  /** Height of the raised head while standing, in model units. A body is scaled so that this is the snapshot's height. */
  readonly standHeight: number;
}

/**
 * Loads the snake once. The clips are moved so that the head is over the origin and the belly on the ground in both of
 * them: the origin is where the simulation's capsule is, and the snake does not jump when it starts or stops moving.
 * The model is a binary glTF with its picture inside, so there is no compressed copy to try first.
 */
export async function loadSnakeModel(url: string, skin?: SnakeSkinUrls, warn: (message: string) => void = (message) => console.warn(message)): Promise<SnakeModel> {
  const loader = new ImageLoader();
  // The skin pictures download alongside the model. Without them the snake keeps the model's own flat colours.
  const images = skin === undefined ? undefined : Promise.all([loader.loadAsync(skin.skin), loader.loadAsync(skin.eye)]);
  images?.catch(() => undefined);
  const gltf = await new GLTFLoader().loadAsync(url);
  const scene = gltf.scene;
  const clip = (name: string): AnimationClip => {
    const found = gltf.animations.find((candidate) => candidate.name === name);
    if (found === undefined) throw new Error(`the snake model has no "${name}" clip`);
    return found;
  };
  useStandardMaterial(scene);

  const skinned = findSkinnedMesh(scene);
  const chainRoot = scene.getObjectByName(SNAKE_RIG.chainRoot);
  const headTip = scene.getObjectByName(SNAKE_RIG.headTip);
  if (skinned === undefined || chainRoot === undefined || chainRoot.parent === null || headTip === undefined) throw new Error('the snake model does not have the expected skeleton');
  if (images !== undefined) {
    try {
      const [body, eye] = await images;
      applySnakeSkin(skinned, { body, eye });
    } catch (cause) {
      warn(`The snake's skin pictures could not be used, it keeps its flat colours: ${String(cause)}`);
    }
  }
  scene.traverse((child) => {
    child.frustumCulled = false;
  });

  // Every measurement starts from the rest pose, and the model is left in it for the clones.
  const rig: MeasureRig = { scene, skinned, chainRoot, headTip, reset: saveTransforms(scene) };
  const stand = anchorClip(clip(SNAKE_RIG.standClip), rig);
  const move = anchorClip(clip(SNAKE_RIG.moveClip), rig);
  // The raised head of the anchored stand clip sets the size of the snake.
  const standHeight = measure(stand, rig).top;
  rig.reset();
  if (!(standHeight > 0)) throw new Error('the snake model has no height');
  return { scene, stand, move, standHeight };
}

/**
 * The snake: it rears up while standing and slithers while moving, scaled so that the raised head is at the snapshot's
 * height. The head is at the origin and the body trails behind it.
 */
export function createSnakeBodyFactory(model: SnakeModel): BodyFactory {
  return (): ActorBody => {
    const clone = cloneSkinned(model.scene);
    const mixer = new AnimationMixer(clone);
    const stand = mixer.clipAction(model.stand);
    const move = mixer.clipAction(model.move);
    stand.play();
    move.play();
    let moveWeight = 0;
    stand.setEffectiveWeight(1);
    move.setEffectiveWeight(0);

    const root = new Group();
    root.add(clone);
    let scale = Number.NaN;

    return {
      root,
      update({ current, deltaSeconds }: BodyFrame): void {
        const bodyScale = current.height / model.standHeight;
        if (bodyScale !== scale) {
          scale = bodyScale;
          clone.scale.setScalar(bodyScale);
        }
        const moving = current.motion === 'walk' || current.motion === 'run';
        const follow = deltaSeconds <= 0 ? 0 : 1 - Math.exp(-deltaSeconds / BLEND_SECONDS);
        moveWeight += ((moving ? 1 : 0) - moveWeight) * follow;
        stand.setEffectiveWeight(1 - moveWeight);
        move.setEffectiveWeight(moveWeight);
        const speed = Math.hypot(current.velocity.x, current.velocity.z);
        move.setEffectiveTimeScale(Math.max(MIN_SLITHER_RATE, Math.min(MAX_SLITHER_RATE, speed / (SLITHER_UNITS_PER_SECOND * bodyScale))));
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

/**
 * The exported material is a mirror-smooth physical material with its specular turned off. A plain rough standard
 * material looks the same under the game's lights, is cheaper to draw and keeps the colour picture and vertex colours.
 */
function useStandardMaterial(scene: Object3D): void {
  scene.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh !== true) return;
    const replace = (old: Material): Material => {
      const source = old as MeshStandardMaterial;
      const material = new MeshStandardMaterial({
        name: source.name,
        map: source.map ?? null,
        color: source.color,
        vertexColors: source.vertexColors,
        side: source.side,
        roughness: 0.8,
        metalness: 0,
      });
      old.dispose();
      return material;
    };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(replace) : replace(mesh.material);
  });
}

function findSkinnedMesh(scene: Object3D): SkinnedMesh | undefined {
  let found: SkinnedMesh | undefined;
  scene.traverse((child) => {
    if (found === undefined && (child as SkinnedMesh).isSkinnedMesh === true) found = child as SkinnedMesh;
  });
  return found;
}

/** Remembers the pose of every node; the returned function puts it back. */
function saveTransforms(scene: Object3D): () => void {
  const saved: { node: Object3D; position: Vector3; quaternion: Object3D['quaternion']; scale: Vector3 }[] = [];
  scene.traverse((node) => saved.push({ node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() }));
  return () => {
    for (const entry of saved) {
      entry.node.position.copy(entry.position);
      entry.node.quaternion.copy(entry.quaternion);
      entry.node.scale.copy(entry.scale);
    }
    scene.updateMatrixWorld(true);
  };
}

/** The loaded model and the nodes that the measurements read. */
interface MeasureRig {
  readonly scene: Object3D;
  readonly skinned: SkinnedMesh;
  readonly chainRoot: Object3D;
  readonly headTip: Object3D;
  /** Puts the model back in its rest pose. */
  readonly reset: () => void;
}

interface ClipMeasure {
  /** Mean position of the head tip over the clip, in the model's space. */
  readonly head: Vector3;
  /** Mean of the lowest point of the body over the clip. */
  readonly bottom: number;
  /** Highest point of the body over the clip. */
  readonly top: number;
}

/** Plays `clip` on the model from its rest pose and measures it. */
function measure(clip: AnimationClip, rig: MeasureRig): ClipMeasure {
  const { scene, skinned, headTip } = rig;
  rig.reset();
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  const head = new Vector3();
  const point = new Vector3();
  const box = new Box3();
  let bottom = 0;
  let top = -Infinity;
  for (let i = 0; i < SAMPLES; i += 1) {
    mixer.setTime((clip.duration * i) / SAMPLES);
    scene.updateMatrixWorld(true);
    head.add(headTip.getWorldPosition(point));
    skinned.computeBoundingBox();
    box.copy(skinned.boundingBox ?? box.makeEmpty());
    bottom += box.min.y;
    top = Math.max(top, box.max.y);
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);
  return { head: head.divideScalar(SAMPLES), bottom: bottom / SAMPLES, top };
}

/**
 * A copy of `clip` whose chain root is moved so that, over the clip, the head tip is on average over the origin and the
 * lowest point of the body on average at height 0.
 */
function anchorClip(clip: AnimationClip, rig: MeasureRig): AnimationClip {
  const { scene, chainRoot } = rig;
  const measured = measure(clip, rig);
  const shift = new Vector3(-measured.head.x, -measured.bottom, -measured.head.z);
  rig.reset();
  const restPosition = chainRoot.position.clone();
  // The track is in the space of the chain root's parent; the parent's pose at the start of the clip turns the shift into it.
  const mixer = new AnimationMixer(scene);
  mixer.clipAction(clip).play();
  mixer.setTime(0);
  scene.updateMatrixWorld(true);
  const parent = chainRoot.parent;
  if (parent === null) throw new Error('the snake chain root has no parent');
  const toParent = new Matrix3().setFromMatrix4(new Matrix4().copy(parent.matrixWorld).invert());
  const localShift = shift.clone().applyMatrix3(toParent);
  mixer.stopAllAction();
  mixer.uncacheRoot(scene);

  const anchored = clip.clone();
  const trackName = `${chainRoot.name}.position`;
  const track = anchored.tracks.find((candidate) => candidate.name === trackName);
  if (track === undefined) {
    // A clip that does not move the chain root keeps it where it rests, shifted.
    const at = restPosition.add(localShift);
    anchored.tracks.push(new VectorKeyframeTrack(trackName, [0], [at.x, at.y, at.z]));
  } else {
    const values = track.values;
    for (let i = 0; i + 2 < values.length; i += 3) {
      values[i] = (values[i] ?? 0) + localShift.x;
      values[i + 1] = (values[i + 1] ?? 0) + localShift.y;
      values[i + 2] = (values[i + 2] ?? 0) + localShift.z;
    }
  }
  return anchored;
}
