import { AnimationMixer, Box3, Group, ImageLoader, LoopOnce, Matrix3, Matrix4, MeshStandardMaterial, Vector3, VectorKeyframeTrack } from 'three';
import type { AnimationClip, Material, Mesh, Object3D, SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { ActorBody, BodyFactory, BodyFrame, GroundHeight } from './actor-body.js';
import { createHeadLook } from './head-look.js';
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
  /** The strike: played once at its own speed when the motion becomes `bite` (its timing is the bite's `strike` in forms.json). */
  biteClip: 'Bite',
  chainRoot: 'head',
  headTip: 'head_tip',
  /** The bone in the middle of the body. With the head it gives the slope the body lies on. */
  centre: 'tail10',
} as const;

/** The chain from the head to the tip of the tail, in order. Every one of them is kept above the ground. */
const CHAIN_BONES: readonly string[] = ['head', 'neck', ...Array.from({ length: 20 }, (_, i) => `tail${String(i + 1).padStart(2, '0')}`), 'tail_tip'];
/** How long the strike clip holds still when the teeth reach someone: the short stop that makes a hit feel solid. */
const HIT_STOP_SECONDS = 0.08;
/** Steepest slope the body tilts to, in radians. */
const MAX_TILT = 0.7;
/** Seconds the tilt takes to follow the ground. */
const TILT_SECONDS = 0.08;
/** The ground is looked for from this far above a bone, and this far below it (metres). */
const GROUND_PROBE_ABOVE = 1.2;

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
  /** The strike, or undefined when the model has no such clip. */
  readonly bite: AnimationClip | undefined;
  /** Height of the raised head while standing, in model units. A body is scaled so that this is the snapshot's height. */
  readonly standHeight: number;
  /** How far the chain of bones runs above the belly, in model units: a bone this close to the ground has its belly on it. */
  readonly boneClearance: number;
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
  const biteSource = gltf.animations.find((candidate) => candidate.name === SNAKE_RIG.biteClip);
  const bite = biteSource === undefined ? undefined : anchorClip(biteSource, rig);
  // The raised head of the anchored stand clip sets the size of the snake.
  const standHeight = measure(stand, rig).top;
  rig.reset();
  if (!(standHeight > 0)) throw new Error('the snake model has no height');
  return { scene, stand, move, bite, standHeight, boneClearance: measureBoneClearance(rig, standHeight) };
}

/**
 * In the rest pose the lowest bone of the chain lies above the bottom of the body by about the body's radius. A bone
 * kept at least that high above the ground keeps the belly out of it.
 */
function measureBoneClearance(rig: MeasureRig, standHeight: number): number {
  const { scene, skinned } = rig;
  rig.reset();
  skinned.computeBoundingBox();
  const bottom = skinned.boundingBox?.min.y ?? 0;
  const point = new Vector3();
  let lowest = Infinity;
  for (const name of CHAIN_BONES) {
    const bone = scene.getObjectByName(name);
    if (bone !== undefined) lowest = Math.min(lowest, bone.getWorldPosition(point).y);
  }
  const clearance = Number.isFinite(lowest) ? lowest - bottom : 0;
  return Math.min(0.25 * standHeight, Math.max(0.01 * standHeight, clearance));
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
    const bite = model.bite === undefined ? undefined : mixer.clipAction(model.bite);
    if (bite !== undefined) {
      bite.setLoop(LoopOnce, 1);
      bite.clampWhenFinished = false;
    }
    stand.play();
    move.play();
    let moveWeight = 0;
    let biteWeight = 0;
    /** Seconds left of the hit-stop. */
    let stopLeft = 0;
    let lastMotion = '';
    stand.setEffectiveWeight(1);
    move.setEffectiveWeight(0);

    // The tilt group turns the body about the head (the origin) to the slope under it.
    const root = new Group();
    const tilt = new Group();
    root.add(tilt);
    tilt.add(clone);
    let scale = Number.NaN;
    const conform = createGroundConform(clone, root, tilt, model);
    // The head carries the whole chain: the neck keeps its place, so only the head turns.
    const headLook = createHeadLook(clone, [SNAKE_RIG.chainRoot], 'neck');

    return {
      root,
      update({ current, yaw, lookYaw, deltaSeconds, groundHeight }: BodyFrame): void {
        const bodyScale = current.height / model.standHeight;
        if (bodyScale !== scale) {
          scale = bodyScale;
          clone.scale.setScalar(bodyScale);
        }
        // The strike starts on the step the motion turns into a bite.
        if (bite !== undefined && current.motion === 'bite' && lastMotion !== 'bite') {
          stopLeft = 0;
          bite.reset();
          bite.play();
        }
        lastMotion = current.motion;
        bite?.setEffectiveTimeScale(stopLeft > 0 ? 0 : 1);
        stopLeft = Math.max(0, stopLeft - deltaSeconds);
        const moving = current.motion === 'walk' || current.motion === 'run';
        const follow = deltaSeconds <= 0 ? 0 : 1 - Math.exp(-deltaSeconds / BLEND_SECONDS);
        moveWeight += ((moving ? 1 : 0) - moveWeight) * follow;
        const strikeFollow = deltaSeconds <= 0 ? 0 : 1 - Math.exp(-deltaSeconds / (BLEND_SECONDS / 3));
        biteWeight += ((current.motion === 'bite' ? 1 : 0) - biteWeight) * strikeFollow;
        stand.setEffectiveWeight((1 - moveWeight) * (1 - biteWeight));
        move.setEffectiveWeight(moveWeight * (1 - biteWeight));
        bite?.setEffectiveWeight(biteWeight);
        const speed = Math.hypot(current.velocity.x, current.velocity.z);
        move.setEffectiveTimeScale(Math.max(MIN_SLITHER_RATE, Math.min(MAX_SLITHER_RATE, speed / (SLITHER_UNITS_PER_SECOND * bodyScale))));
        conform.restore();
        mixer.update(deltaSeconds);
        conform.apply(groundHeight, current.grounded, deltaSeconds);
        headLook.update(lookYaw === undefined ? undefined : lookYaw - yaw, deltaSeconds);
      },
      onShot(): void {},
      onBiteHit(): void {
        stopLeft = HIT_STOP_SECONDS;
      },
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

interface GroundConform {
  /** Puts the chain bones back where the model has them, before the clips pose them again. */
  restore(): void;
  /** Tilts the body to the slope and lifts every bone of the chain that the pose puts in the ground. */
  apply(groundHeight: GroundHeight | undefined, grounded: boolean, deltaSeconds: number): void;
}

/**
 * Keeps the whole snake on top of the terrain. The clips are made for flat ground and the simulation only knows where
 * the head is, so on a slope, and in the fast slither whose bends dip below the belly line, parts of the body would sink
 * into the soil. Two points fix that: the head (the origin, on the ground where the capsule is) and the centre bone in
 * the middle of the body give the slope, and the body is tilted to it about the head. Then each bone of the chain,
 * from the head to the tail tip, is lifted as far as needed to keep it the belly's height above the ground under it,
 * and never lowered, so the drawn snake never goes under the terrain.
 */
function createGroundConform(clone: Object3D, root: Object3D, tilt: Object3D, model: SnakeModel): GroundConform {
  const chain = CHAIN_BONES.flatMap((name) => {
    const bone = clone.getObjectByName(name);
    return bone === undefined ? [] : [{ bone, rest: bone.position.clone() }];
  });
  const centre = clone.getObjectByName(SNAKE_RIG.centre);
  const point = new Vector3();
  const feet = new Vector3();
  const scaleOf = new Vector3();
  const lift: number[] = new Array<number>(chain.length).fill(0);
  const toParent = new Matrix3();
  const inverse = new Matrix4();
  const step = new Vector3();
  let angle = 0;

  return {
    restore(): void {
      for (const { bone, rest } of chain) bone.position.copy(rest);
    },
    apply(groundHeight, grounded, deltaSeconds): void {
      root.updateMatrixWorld(true);
      // Hidden or still growing in after a change of form: nothing to fix that anyone sees.
      if (groundHeight === undefined || chain.length === 0 || root.getWorldScale(scaleOf).x < 0.2) return;
      root.getWorldPosition(feet);

      // The slope between the head and the centre of the body. In the air the body levels out.
      let wanted = 0;
      if (grounded && centre !== undefined) {
        centre.getWorldPosition(point);
        const ground = groundHeight(point.x, point.z, feet.y + GROUND_PROBE_ABOVE);
        const distance = Math.hypot(point.x - feet.x, point.z - feet.z);
        if (ground !== undefined && distance > 1e-3) wanted = Math.max(-MAX_TILT, Math.min(MAX_TILT, Math.atan2(ground - feet.y, distance)));
      }
      const follow = deltaSeconds <= 0 ? 1 : 1 - Math.exp(-deltaSeconds / TILT_SECONDS);
      angle += (wanted - angle) * follow;
      // The tail lies along -Z of the body, so turning about +X by a positive angle raises it.
      tilt.rotation.x = angle;
      tilt.updateMatrixWorld(true);

      // How far each bone must rise, from the pose as the clips and the tilt left it.
      const clearance = model.boneClearance * clone.getWorldScale(scaleOf).y;
      let any = false;
      for (let i = 0; i < chain.length; i += 1) {
        const entry = chain[i];
        if (entry === undefined) continue;
        entry.bone.getWorldPosition(point);
        const ground = groundHeight(point.x, point.z, point.y + GROUND_PROBE_ABOVE);
        const need = ground === undefined ? 0 : ground + clearance - point.y;
        lift[i] = Math.max(0, need);
        if (need > 0) any = true;
      }
      if (!any) return;

      // A bone moves its children with it, so each one moves by its own lift less the lift its parent already gave it.
      // The parents only move (they do not turn), so the conversion into each parent's space stays right.
      let given = 0;
      for (let i = 0; i < chain.length; i += 1) {
        const entry = chain[i];
        const wantedLift = lift[i] ?? 0;
        const parent = entry?.bone.parent;
        if (entry === undefined || parent === null || parent === undefined) continue;
        const delta = wantedLift - given;
        given = wantedLift;
        if (Math.abs(delta) < 1e-5) continue;
        toParent.setFromMatrix4(inverse.copy(parent.matrixWorld).invert());
        entry.bone.position.add(step.set(0, delta, 0).applyMatrix3(toParent));
      }
      clone.updateMatrixWorld(true);
    },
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
