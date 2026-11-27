import { AnimationMixer, Box3, DoubleSide, Group, LoadingManager, LoopOnce, MeshStandardMaterial, NoColorSpace, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector3 } from 'three';
import type { AnimationAction, AnimationClip, ColorSpace, Material, Mesh, Object3D, SkinnedMesh, Texture } from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { isLandingMotion } from '@game2/contracts';
import type { Vec3 } from '@game2/contracts';
import type { FormSpec } from '@game2/sim';
import { DeferredTextureLoader } from '../texture-source.js';
import type { TextureSource } from '../texture-source.js';
import type { ActorBody, BodyFactory, BodyFrame } from './actor-body.js';
import { createHeadLook } from './head-look.js';
import { inPlace, mirrorClip, skeletonOf, travelSpeed, withoutLift, withoutTurn } from './kong-clips.js';
import { createSlamShockwave } from './slam-shockwave.js';
import type { SlamWater } from './slam-shockwave.js';
/** What Kong's body asks the world around it. Both are optional: without them he gets dust and flat-ground timing. */
export interface KongSurroundings {
  readonly slamWater?: SlamWater;
  /**
   * Seconds until a body at `feet` moving at `velocity` (under `gravity`, slowed in the air at `airAcceleration`) lands,
   * following its arc; undefined when it meets no ground.
   */
  readonly secondsToLanding?: (feet: Vec3, velocity: Vec3, gravity: number, airAcceleration: number) => number | undefined;
  /** A foot of a drawn Kong touches the ground while he walks or runs, at `feet` (the world point under him). */
  readonly onFootstep?: (feet: Vec3) => void;
}


/** The Mixamo clips, next to the model in the prepared folder. They were made on Kong's own skeleton. */
const CLIP_FILES = {
  idle: 'Orc Idle.fbx',
  walk: 'Mutant Walking.fbx',
  run: 'Running.fbx',
  turn: 'Unarmed Turn Right 90.fbx',
  jump: 'Mutant Jump Attack.fbx',
  hop: 'Forward Jump.fbx',
} as const;
/** `jump` is the aimed leap that slams, `hop` the plain jump on Space. */
export type KongClipId = 'idle' | 'walk' | 'run' | 'turnLeft' | 'turnRight' | 'jump' | 'hop';
const CLIP_IDS: readonly KongClipId[] = ['idle', 'walk', 'run', 'turnLeft', 'turnRight', 'jump', 'hop'];
/** Times in a jump clip: it leaves the ground, lands and stands up again, and the pose held falling with no landing found. */
export interface JumpClipTimes {
  readonly takeoff: number;
  readonly touchdown: number;
  readonly standing: number;
  readonly fall: number;
}
/** The leap clip (`Mutant Jump Attack`). */
export const JUMP_CLIP: JumpClipTimes = Object.freeze({ takeoff: 0.45, touchdown: 1.63, standing: 2.8, fall: 1.35 });
/** The plain jump's clip (`Forward Jump`), measured from the toes: off the ground at 0.8 s, down at 1.2 s, upright by 1.7 s. */
export const HOP_CLIP: JumpClipTimes = Object.freeze({ takeoff: 0.8, touchdown: 1.2, standing: 1.7, fall: 1.1 });
/** When a foot touches the ground in the walk and run clips, as shares of the clip (measured from the ankles' lowest points). */
const FOOTFALLS: Readonly<Record<'walk' | 'run', readonly number[]>> = { walk: [0.23, 0.705], run: [0.3, 0.8] };
/**
 * A jump clip's time for the next frame in the air (the leap's unless `clip` says otherwise). With the time left to the landing (`secondsLeft`, from the predicted
 * arc) the rest of the air part is spread over it, so the clip keeps moving and touchdown meets the landing however long
 * the fall (a jump off a hill plays a little slower). Without it (no ground found) the clip goes at its flat-ground pace
 * (`airRate`) up to the falling pose and holds there.
 */
export function leapTimeInAir(leapTime: number, deltaSeconds: number, airRate: number, secondsLeft: number | undefined, clip: JumpClipTimes = JUMP_CLIP): number {
  if (leapTime >= clip.touchdown) return leapTime;
  if (secondsLeft === undefined) return Math.max(leapTime, Math.min(leapTime + deltaSeconds * airRate, clip.fall));
  return Math.min(clip.touchdown, leapTime + (deltaSeconds * (clip.touchdown - leapTime)) / Math.max(deltaSeconds, secondsLeft));
}
/** Degrees the turn clip turns over its length. */
const TURN_CLIP_DEGREES = 90;
/** Below this ground speed (m/s) Kong stands. */
const STAND_BELOW = 0.3;
const MIN_RATE = 0.5;
const MAX_RATE = 2.5;
/** How fast clips blend into each other, per second. */
const BLEND_RATE = 8;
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
const HIPS = 'root_hips';

/** The loaded Kong at rest, his clips and how to stand him on the origin. Every body clones it, so geometry and textures are shared. */
export interface KongModel {
  readonly template: Object3D;
  readonly clips: Readonly<Record<KongClipId, AnimationClip>>;
  /** Ground speed of the walk and run at their own pace, in model units per second. */
  readonly walkSpeed: number;
  readonly runSpeed: number;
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

/** Loads the Kong model, its pictures and his clips once. */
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
  const clipOf = async (name: string): Promise<AnimationClip> => {
    const clip = (await tryLoad(name)).animations[0];
    if (clip === undefined) throw new Error(`${name} has no animation`);
    return clip;
  };
  const [template, idleSource, walkSource, runSource, turnSource, jumpSource, hopSource, bodyColor, bodyNormal, furColor, furNormal, eyesColor, eyesNormal] = await Promise.all([
    tryLoad(asset.model),
    clipOf(CLIP_FILES.idle),
    clipOf(CLIP_FILES.walk),
    clipOf(CLIP_FILES.run),
    clipOf(CLIP_FILES.turn),
    clipOf(CLIP_FILES.jump),
    clipOf(CLIP_FILES.hop),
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
  const skeleton = skeletonOf(template);
  const turnRight = withoutTurn(inPlace(turnSource, 'kong.turnRight'), skeleton, 'kong.turnRight');
  const clips: Record<KongClipId, AnimationClip> = {
    idle: inPlace(idleSource, 'kong.idle'),
    walk: inPlace(walkSource, 'kong.walk'),
    run: inPlace(runSource, 'kong.run'),
    turnRight,
    // There is only a right turn: the left one is its mirror image.
    turnLeft: mirrorClip(turnRight, skeleton, 'kong.turnLeft'),
    jump: withoutLift(inPlace(jumpSource, 'kong.jump'), skeleton, 'kong.jump', JUMP_CLIP),
    hop: withoutLift(inPlace(hopSource, 'kong.hop'), skeleton, 'kong.hop', HOP_CLIP),
  };
  const { height, offset } = measureIdle(template, clips.idle);
  if (!(height > 0)) throw new Error('the Kong model has no height');
  return { template, clips, walkSpeed: travelSpeed(walkSource), runSpeed: travelSpeed(runSource), height, offset };
}

/** What the body knows in one frame to choose a clip. */
export interface KongClipInput {
  readonly speed: number;
  /** What the simulation says the body does: `turnLeft` and `turnRight` while it turns on the spot. */
  readonly motion: string;
  /** Ground speed from which Kong runs. */
  readonly runFrom: number;
}

/** Which clip the frame shows, before the leap's own timing: turns on the spot, then idle, walk or run by speed. The leap itself is chosen by the body, only for a jump. */
export function chooseKongClip(input: KongClipInput): KongClipId {
  if (input.motion === 'turnLeft' || input.motion === 'turnRight') return input.motion;
  if (input.speed < STAND_BELOW) return 'idle';
  return input.speed < input.runFrom ? 'walk' : 'run';
}

/**
 * Kong: idle, walk or run by ground speed, a turn on the spot while the simulation turns him in place, and a jump clip from
 * the crouch to the stand-up: the leap clip for an aimed leap, the forward jump for the plain one. The clip's air part is
 * stretched over the simulation's time in the air; after landing, its stand-up plays while he stays still.
 */
export function createKongBodyFactory(model: KongModel, spec: FormSpec, surroundings: KongSurroundings = {}): BodyFactory {
  const { slamWater, secondsToLanding, onFootstep } = surroundings;
  const ground = spec.ground;
  const runFrom = (ground.moveSpeed + ground.sprintSpeed) / 2;
  // Clip time of the leap's air part per second of the jump's time in the air (up and down at `gravity`, from the take-off speed).
  const airRateFor = (upSpeed: number, clip: JumpClipTimes): number => (clip.touchdown - clip.takeoff) / Math.max(0.2, (2 * upSpeed) / ground.gravity);
  const plainUpSpeed = Math.sqrt(2 * ground.gravity * ground.jumpHeight);
  const windupSeconds = spec.jumpWindupSeconds ?? 0;
  // The turn clip plays at the pace the simulation turns the body.
  const turnClipScale = (spec.turnRateDegPerSec ?? TURN_CLIP_DEGREES / model.clips.turnRight.duration) / (TURN_CLIP_DEGREES / model.clips.turnRight.duration);
  return (): ActorBody => {
    const clone = cloneSkinned(model.template);
    const holder = new Group();
    holder.add(clone);
    clone.position.copy(model.offset);
    const root = new Group();
    root.add(holder);
    // Outside the holder, so the dust is sized in metres and not by the model's scale.
    const shockwave = spec.slam === undefined ? undefined : createSlamShockwave(spec.slam.radius);
    if (shockwave !== undefined) root.add(shockwave.root);
    let lastMotion = '';
    const feet = new Vector3();
    const headLook = createHeadLook(clone, ['head neck lower', 'head neck upper']);
    const mixer = new AnimationMixer(clone);
    const actions = {} as Record<KongClipId, AnimationAction>;
    const weights: Record<KongClipId, number> = { idle: 1, walk: 0, run: 0, turnLeft: 0, turnRight: 0, jump: 0, hop: 0 };
    for (const id of CLIP_IDS) {
      const action = mixer.clipAction(model.clips[id]);
      if (id === 'jump' || id === 'hop') {
        action.setLoop(LoopOnce, 1);
        action.clampWhenFinished = true;
        // The body sets the leap's time itself.
        action.timeScale = 0;
      }
      action.play();
      action.setEffectiveWeight(weights[id]);
      actions[id] = action;
    }
    let scale = Number.NaN;
    /** Clip time of the leap while airborne or standing up after it; undefined on the ground otherwise. */
    let leapTime: number | undefined;
    let wasGrounded = true;
    let crouching = false;
    /** A charged jump flies longer than the plain one: the air part of the leap is stretched over each jump's own time. */
    let airRate = airRateFor(plainUpSpeed, JUMP_CLIP);
    /** Which jump clip the airborne or landing part plays: the leap after `leapWindup`, otherwise the plain jump's. */
    let kind: 'jump' | 'hop' = 'hop';
    return {
      root,
      update({ current, yaw, lookYaw, deltaSeconds }: BodyFrame): void {
        const bodyScale = current.height / model.height;
        if (bodyScale !== scale) {
          scale = bodyScale;
          holder.scale.setScalar(bodyScale);
        }
        // The simulation says `leapLand` only after a leap, for this player and for others alike (it is in the pose).
        if (shockwave !== undefined && spec.slam !== undefined && current.motion === 'leapLand' && lastMotion !== 'leapLand') {
          root.getWorldPosition(feet);
          shockwave.play(slamWater?.(feet.x, feet.y, feet.z, spec.slam.radius));
        }
        lastMotion = current.motion;
        shockwave?.update(deltaSeconds);
        const speed = Math.hypot(current.velocity.x, current.velocity.z);
        let chosen = chooseKongClip({ speed, motion: current.motion, runFrom });
        const windup = current.motion === 'windup' || current.motion === 'leapWindup';
        if (windup) {
          // The crouch plays at the clip's pace and ends at take-off as the simulation jumps.
          const next = current.motion === 'leapWindup' ? 'jump' : 'hop';
          const times = next === 'jump' ? JUMP_CLIP : HOP_CLIP;
          leapTime = crouching && kind === next && leapTime !== undefined ? Math.min(times.takeoff, leapTime + deltaSeconds) : Math.max(0, times.takeoff - windupSeconds);
          kind = next;
        } else if (!current.grounded) {
          // Only a jump starts a jump clip (at take-off). A fall off a ledge keeps the ground clips and plays none.
          if (wasGrounded) {
            const jumped = crouching || current.velocity.y > 0;
            // A jump seen without its crouch (another player's, between two poses) is taken for the plain one.
            if (!crouching) kind = 'hop';
            const times = kind === 'jump' ? JUMP_CLIP : HOP_CLIP;
            leapTime = jumped ? Math.max(leapTime ?? 0, times.takeoff) : undefined;
            airRate = airRateFor(current.velocity.y > 0 ? current.velocity.y : plainUpSpeed, times);
          } else if (leapTime !== undefined) {
            root.getWorldPosition(feet);
            const times = kind === 'jump' ? JUMP_CLIP : HOP_CLIP;
            if (leapTime < times.touchdown) leapTime = leapTimeInAir(leapTime, deltaSeconds, airRate, secondsToLanding?.(feet, current.velocity, ground.gravity, ground.airAcceleration), times);
          }
        } else if (leapTime !== undefined) {
          const times = kind === 'jump' ? JUMP_CLIP : HOP_CLIP;
          if (!wasGrounded) leapTime = times.touchdown;
          else leapTime += deltaSeconds;
          // The landing plays out while the simulation holds him (`land`, `leapLand`); after that, moving cuts the stand-up short.
          if (leapTime >= times.standing || (!isLandingMotion(current.motion) && speed >= STAND_BELOW)) leapTime = undefined;
        }
        if (leapTime !== undefined) chosen = kind;
        wasGrounded = current.grounded;
        crouching = windup;
        if (leapTime !== undefined) actions[kind].time = leapTime;
        const step = BLEND_RATE * deltaSeconds;
        for (const id of CLIP_IDS) {
          const target = id === chosen ? 1 : 0;
          weights[id] = weights[id] < target ? Math.min(target, weights[id] + step) : Math.max(target, weights[id] - step);
          actions[id].setEffectiveWeight(weights[id]);
        }
        const rate = (natural: number): number => (natural > 0 ? Math.min(MAX_RATE, Math.max(MIN_RATE, natural)) : 1);
        actions.walk.timeScale = rate(speed / (model.walkSpeed * bodyScale));
        actions.run.timeScale = rate(speed / (model.runSpeed * bodyScale));
        actions.turnLeft.timeScale = actions.turnRight.timeScale = rate(turnClipScale);
        // The clip carrying most of the pose decides the footsteps, so they land with the drawn feet.
        const gait = weights.run > weights.walk ? 'run' : 'walk';
        // Counted from early in the blend out of the idle, so the first footfall of a walk is not skipped.
        const stepping = onFootstep !== undefined && current.grounded && leapTime === undefined && weights.walk + weights.run > 0.2 && speed >= STAND_BELOW;
        const before = actions[gait].time;
        mixer.update(deltaSeconds);
        headLook.update(lookYaw === undefined ? undefined : lookYaw - yaw, deltaSeconds);
        if (stepping && isDrawn(root)) {
          const length = model.clips[gait].duration;
          const from = before / length;
          const to = actions[gait].time / length;
          if (crossesFootfall(from, to, FOOTFALLS[gait])) onFootstep(root.getWorldPosition(feet));
        }
      },
      onShot(): void {},
      muzzleWorld(): Vector3 | undefined {
        return undefined;
      },
      dispose(): void {
        shockwave?.dispose();
        mixer.stopAllAction();
        mixer.uncacheRoot(clone);
        root.removeFromParent();
      },
    };
  };
}

/** Whether a clip that moved from share `from` to share `to` of its length (wrapping past the end) passed a footfall. */
export function crossesFootfall(from: number, to: number, footfalls: readonly number[]): boolean {
  if (from === to) return false;
  return footfalls.some((share) => (from < to ? share > from && share <= to : share > from || share <= to));
}

/** Whether `node` and every parent of it is visible: a hidden Kong (no poses, out of view) makes no footsteps. */
function isDrawn(node: Object3D): boolean {
  for (let at: Object3D | null = node; at !== null; at = at.parent) if (!at.visible) return false;
  return true;
}
