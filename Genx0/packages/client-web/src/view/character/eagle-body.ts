import { EAGLE_RIG, EagleAnimator, makeEagleOpaque } from '@game2/creatures';
import type { EaglePosture, EagleState } from '@game2/creatures';
import { Group } from 'three';
import type { Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import type { TextureSource } from '../texture-source.js';
import type { ActorBody, BodyFactory, BodyFrame } from './actor-body.js';
import { createHeadLook } from './head-look.js';

/** The loaded eagle, kept at rest. Every body clones it, so the geometry and the texture are shared. */
export interface EagleModel {
  readonly scene: Object3D;
}

/** Loads the eagle glTF once. The material is made opaque here, so every clone is solid. */
export async function loadEagleModel(url: string, textures?: TextureSource): Promise<EagleModel> {
  const gltf = textures === undefined ? await new GLTFLoader().loadAsync(url) : await textures.loadGltf(url);
  makeEagleOpaque(gltf.scene);
  gltf.scene.traverse((child) => {
    child.frustumCulled = false;
  });
  return { scene: gltf.scene };
}

/** The phase names that the simulation puts in a snapshot, mapped to the animator's states. This is the only table of them. */
const MOTION_TO_STATE: Readonly<Record<string, EagleState>> = {
  stand: 'stand',
  walk: 'walk',
  run: 'run',
  takeoff: 'takeoff',
  flap: 'flap',
  glide: 'glide',
  dive: 'dive',
  land: 'land',
};

/** States in which the body follows the flight path: nose up or down with the climb, banking into turns. */
const FLYING: readonly EagleState[] = ['flap', 'glide', 'dive'];

const MAX_BANK = (35 * Math.PI) / 180;
/** Bank per radian per second of turning. */
const BANK_GAIN = 0.35;
/** Seconds that the pitch and the bank take to follow their targets. */
const SMOOTHING_SECONDS = 0.15;

const wrapAngle = (angle: number): number => {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  else if (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/**
 * The eagle: the animated model plays the phase of the snapshot, scaled so that the perched bird has the snapshot's height.
 * The body pitches and banks about its middle, which is `standHeightMeters` above the origin.
 */
export function createEagleBodyFactory(model: EagleModel, posture?: Partial<EaglePosture>): BodyFactory {
  return (): ActorBody => {
    const clone = cloneSkinned(model.scene);
    // The rig must be read while the clone is at rest and not placed anywhere.
    const animator = EagleAnimator.create(clone, posture);
    const rig = animator.rig;
    const headLook = createHeadLook(clone, [EAGLE_RIG.single.neck, EAGLE_RIG.single.head].filter((name): name is string => name !== undefined));
    const unit = 1 / EAGLE_RIG.unitsPerMetre;

    const root = new Group();
    const pivot = new Group();
    const holder = new Group();
    root.add(pivot);
    pivot.add(holder);
    holder.add(clone);

    let scale = Number.NaN;
    let lastYaw = Number.NaN;
    let pitch = 0;
    let bank = 0;

    const applyScale = (next: number): void => {
      scale = next;
      clone.scale.setScalar(unit * next);
      // The model's origin is not at its feet: shift it so that the ground point under the pelvis is the origin of the body.
      clone.position.set(-rig.anchor.x * unit * next, 0, -rig.anchor.z * unit * next);
      pivot.position.y = animator.standHeightMeters * next;
      holder.position.y = -pivot.position.y;
    };

    return {
      root,
      update({ current, yaw, lookYaw, deltaSeconds }: BodyFrame): void {
        const bodyScale = current.height / animator.perchedHeightMeters;
        if (bodyScale !== scale) applyScale(bodyScale);

        const state = MOTION_TO_STATE[current.motion] ?? 'stand';
        // The animator refuses jumps that are not in its table (for example right after a change of form): force those.
        if (!animator.request(state)) animator.setState(state);
        if (state === 'walk' || state === 'run') animator.setWalkSpeed(Math.hypot(current.velocity.x, current.velocity.z) / bodyScale);
        animator.update(deltaSeconds);

        const flying = FLYING.includes(state);
        const { x: vx, y: vy, z: vz } = current.velocity;
        const speed = Math.hypot(vx, vy, vz);
        const pitchTarget = flying && speed > 1 ? Math.asin(Math.max(-1, Math.min(1, vy / speed))) : 0;
        const yawRate = Number.isNaN(lastYaw) || deltaSeconds <= 0 ? 0 : wrapAngle(yaw - lastYaw) / deltaSeconds;
        lastYaw = yaw;
        const bankTarget = flying ? Math.max(-MAX_BANK, Math.min(MAX_BANK, yawRate * BANK_GAIN)) : 0;
        const follow = 1 - Math.exp(-deltaSeconds / SMOOTHING_SECONDS);
        pitch += (pitchTarget - pitch) * follow;
        bank += (bankTarget - bank) * follow;
        // The model faces +Z: a positive turn about X puts the nose down, and a positive turn about Z lifts the model's left side.
        pivot.rotation.set(-pitch, 0, -bank);
        headLook.update(lookYaw === undefined ? undefined : lookYaw - yaw, deltaSeconds);
      },
      onShot(): void {},
      muzzleWorld(): Vector3 | undefined {
        return undefined;
      },
      dispose(): void {
        animator.dispose();
        root.removeFromParent();
      },
    };
  };
}
