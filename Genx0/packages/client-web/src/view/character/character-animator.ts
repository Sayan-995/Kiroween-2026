import { AnimationMixer, LoopOnce } from 'three';
import type { AnimationAction, Object3D } from 'three';
import type { CharacterAssets, ClipId } from './character-assets.js';

/** What the animator needs to know about the character. Velocities are in metres per second relative to where it faces. */
export interface AnimPose {
  /** Speed along the facing direction. Negative walks backwards. */
  readonly forward: number;
  /** Speed to the character's right. Negative strafes left. */
  readonly right: number;
  readonly grounded: boolean;
  readonly alive: boolean;
  readonly firing: boolean;
  /** Actor height divided by the height the clips were made for. Strides grow with it, so the legs must play slower. */
  readonly bodyScale: number;
}

export interface CharacterAnimator {
  update(deltaSeconds: number, pose: AnimPose): void;
  dispose(): void;
}

type Layer = 'lower' | 'upper';

interface Slot {
  readonly clip: ClipId;
  readonly layer: Layer;
  readonly action: AnimationAction;
  weight: number;
  target: number;
}

const LOCOMOTION: readonly ClipId[] = ['walk', 'run', 'walkBack', 'runBack', 'strafeLeft', 'strafeRight'];
const ONE_SHOT: readonly ClipId[] = ['jumpForward', 'jumpBackward', 'death'];
const LOWER_CLIPS: readonly ClipId[] = ['idle', ...LOCOMOTION, 'jumpForward', 'jumpBackward', 'death'];
const UPPER_CLIPS: readonly ClipId[] = ['idle', 'fire', 'death'];

/** How fast clips blend into each other, per second. */
const BLEND_RATE = 12;
/** Below this speed (m/s) the character stands; above it the walking clips take over fully. */
const STAND_SPEED = 0.25;
const MOVE_FULL_SPEED = 0.8;
/** Between these speeds the walking clips give way to the running clips. */
const WALK_TO_RUN_FROM = 1.4;
const WALK_TO_RUN_TO = 2.6;
/** The character must be off the ground this long before the jump clip plays, so short hops over bumps do not trigger it. */
const AIR_DELAY_SECONDS = 0.12;
const MIN_TIME_SCALE = 0.5;
const MAX_TIME_SCALE = 1.8;

function smoothstep(from: number, to: number, value: number): number {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

/**
 * Plays the character's clips in two layers. The legs follow the movement (stand, walk, run, strafe, back up, jump),
 * and the upper body holds the rifle (aim or fire). Dying plays one full-body clip. Aiming the spine is the aim solver's job.
 */
export function createCharacterAnimator(model: Object3D, assets: CharacterAssets): CharacterAnimator {
  const mixer = new AnimationMixer(model);
  const slots: Slot[] = [];
  const addSlot = (clip: ClipId, layer: Layer): void => {
    const prepared = assets.clips[clip];
    const action = mixer.clipAction(layer === 'lower' ? prepared.lower : prepared.upper, model);
    if (ONE_SHOT.includes(clip)) {
      action.setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
    }
    slots.push({ clip, layer, action, weight: 0, target: 0 });
  };
  for (const clip of LOWER_CLIPS) addSlot(clip, 'lower');
  for (const clip of UPPER_CLIPS) addSlot(clip, 'upper');

  const find = (layer: Layer, clip: ClipId): Slot => {
    const slot = slots.find((s) => s.layer === layer && s.clip === clip);
    if (slot === undefined) throw new Error(`No ${layer} slot for ${clip}`);
    return slot;
  };

  let airSeconds = 0;
  let wasAlive = true;

  const setTargets = (pose: AnimPose): void => {
    for (const slot of slots) slot.target = 0;
    if (!pose.alive) {
      find('lower', 'death').target = 1;
      find('upper', 'death').target = 1;
      return;
    }
    find('upper', pose.firing ? 'fire' : 'idle').target = 1;

    if (airSeconds >= AIR_DELAY_SECONDS) {
      find('lower', pose.forward >= 0 ? 'jumpForward' : 'jumpBackward').target = 1;
      return;
    }
    const speed = Math.hypot(pose.forward, pose.right);
    const moving = smoothstep(STAND_SPEED, MOVE_FULL_SPEED, speed);
    find('lower', 'idle').target = 1 - moving;
    if (moving <= 0) return;
    const forward = Math.max(0, pose.forward);
    const back = Math.max(0, -pose.forward);
    const left = Math.max(0, -pose.right);
    const right = Math.max(0, pose.right);
    const total = forward + back + left + right;
    if (total <= 1e-6) return;
    const run = smoothstep(WALK_TO_RUN_FROM, WALK_TO_RUN_TO, speed);
    const share = (part: number): number => (part / total) * moving;
    find('lower', 'walk').target = share(forward) * (1 - run);
    find('lower', 'run').target = share(forward) * run;
    find('lower', 'walkBack').target = share(back) * (1 - run);
    find('lower', 'runBack').target = share(back) * run;
    find('lower', 'strafeLeft').target = share(left);
    find('lower', 'strafeRight').target = share(right);
  };

  /** Plays the legs at the pace of the movement, so the feet do not slide. */
  const setLegPace = (speed: number, bodyScale: number): void => {
    let weighted = 0;
    let weightSum = 0;
    for (const clip of LOCOMOTION) {
      const slot = find('lower', clip);
      weighted += slot.weight * assets.clips[clip].speed;
      weightSum += slot.weight;
    }
    const clipSpeed = weightSum > 1e-3 ? (weighted / weightSum) * bodyScale : 0;
    const scale = clipSpeed > 1e-3 ? Math.min(MAX_TIME_SCALE, Math.max(MIN_TIME_SCALE, speed / clipSpeed)) : 1;
    for (const clip of LOCOMOTION) find('lower', clip).action.timeScale = scale;
  };

  const applyWeights = (deltaSeconds: number): void => {
    const blend = 1 - Math.exp(-BLEND_RATE * deltaSeconds);
    for (const layer of ['lower', 'upper'] as const) {
      const group = slots.filter((s) => s.layer === layer);
      let sum = 0;
      for (const slot of group) {
        slot.weight += (slot.target - slot.weight) * blend;
        sum += slot.weight;
      }
      for (const slot of group) {
        // Weights of a layer always add up to 1, otherwise the bones drift toward the bind pose.
        const weight = sum > 1e-4 ? slot.weight / sum : 0;
        slot.weight = weight;
        if (weight > 0.002 || slot.target > 0) {
          if (!slot.action.isRunning()) slot.action.play();
          slot.action.setEffectiveWeight(weight);
        } else if (slot.action.isScheduled()) {
          // A finished one-shot clip (death) is paused but still active, so isRunning() would miss it and it would keep
          // pulling the respawned character into its last pose.
          slot.action.setEffectiveWeight(0);
          slot.action.stop();
        }
      }
    }
  };

  const snap = (): void => {
    for (const slot of slots) slot.weight = slot.target;
  };

  // Start standing.
  find('lower', 'idle').target = 1;
  find('upper', 'idle').target = 1;
  snap();
  applyWeights(0);

  return {
    update(deltaSeconds: number, pose: AnimPose): void {
      airSeconds = pose.grounded ? 0 : airSeconds + deltaSeconds;
      setTargets(pose);
      if (pose.alive && !wasAlive) snap();
      wasAlive = pose.alive;
      applyWeights(deltaSeconds);
      setLegPace(Math.hypot(pose.forward, pose.right), pose.bodyScale);
      mixer.update(deltaSeconds);
    },
    dispose(): void {
      mixer.stopAllAction();
      mixer.uncacheRoot(model);
    },
  };
}
