import type { FormId, InputFrame, PlayerState } from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';
import { isSprinting } from '@game2/sim';
import type { WeaponEvent } from '@game2/sim';
import type { SoundPlayer } from './sound-player.js';

export interface SoundDirectorDeps {
  readonly player: SoundPlayer;
  /** Length of one simulation step in seconds. */
  readonly stepSeconds: number;
  /** How long a reload lasts in seconds. */
  readonly reloadSeconds: number;
  /** Walking and sprinting speeds in m/s. The step sounds play at their normal speed when the player moves this fast. */
  readonly walkSpeed: number;
  readonly sprintSpeed: number;
  /** What the flying eagle is over or in. Without it (the scenery did not load) the eagle has no water or tree sounds. */
  readonly surroundings?: Surroundings | undefined;
}

export interface Surroundings {
  /** Height of the water surface over a point, or undefined where there is no water. */
  waterSurfaceAt(x: number, z: number): number | undefined;
  /** True when the point is among the leaves of a tree. */
  insideCanopy(x: number, y: number, z: number): boolean;
}

export interface SoundStep {
  readonly previous: PlayerState;
  readonly current: PlayerState;
  readonly frame: InputFrame;
  readonly weaponEvents: readonly WeaponEvent[];
  /** The player's form after the step, and what its body is doing ('' when the form has no phases). */
  readonly form: FormId;
  readonly motion: string;
}

export interface SoundDirector {
  /** Call once per simulation step, after the player and the weapon have stepped. */
  step(step: SoundStep): void;
}

/** Slower than this on the ground is standing still (m/s). The sprint pose in game.ts uses 1. */
const WALK_MIN_SPEED = 0.5;
const SPRINT_MIN_SPEED = 1;
/** Length of the reloadBolt clip (two clicks), which plays so that it ends together with the reload. */
export const RELOAD_BOLT_SECONDS = 0.8;
/** The step sounds never play slower than this or faster than that, compared with their normal speed. Slower also means lower in pitch. */
export const MIN_STEP_RATE = 0.6;
export const MAX_STEP_RATE = 1.1;
/** Shorter hops are ground-snapping on slopes, not a landing. */
export const LANDING_MIN_AIR_SECONDS = 0.15;
export const LANDING_MIN_FALL_SPEED = 3;
/** Fall speed (m/s) at which the landing is at full volume, and the quietest landing that is played. */
export const LANDING_FULL_FALL_SPEED = 12;
export const LANDING_MIN_VOLUME = 0.4;
export const EAGLE_FORM: FormId = 'eagle';
/** Plays the wing beats of the recording (0.687 s apart) as fast as the flap animation (0.8 s per beat). */
export const WINGS_RATE = 0.687 / 0.8;
/** The water sound plays while the eagle's feet are no higher than this above the water surface (m), and not deeper than WATER_SKIM_BELOW under it. */
const WATER_SKIM_HEIGHT = 3;
const WATER_SKIM_BELOW = 1;

/** Turns what happens in the simulation into sounds. It reads the simulation and never changes it. */
export function createSoundDirector(deps: SoundDirectorDeps): SoundDirector {
  const { player, stepSeconds, reloadSeconds, walkSpeed, sprintSpeed, surroundings } = deps;
  /** Slow movement, such as climbing a steep slope, gives slower steps. */
  const stepRate = (speed: number, normalSpeed: number): number => Math.min(MAX_STEP_RATE, Math.max(MIN_STEP_RATE, speed / normalSpeed));
  let airSeconds = 0;
  let fallSpeed = 0;
  // The game starts and respawns in the air, and that first touchdown is not a landing the player caused.
  let ignoreLanding = true;
  let lastForm: FormId | undefined;
  let lastMotion = '';

  return {
    step({ previous, current, frame, weaponEvents, form, motion }): void {
      // The eagle cries when the player becomes one (not when the game starts as one) and when it starts a dive.
      if (form === EAGLE_FORM && ((lastForm !== undefined && lastForm !== form) || (motion === 'dive' && lastMotion !== 'dive'))) player.playOneShot('eagleCry');
      lastForm = form;
      lastMotion = motion;
      player.setLoop('wings', motion === 'takeoff' || motion === 'flap', WINGS_RATE);
      // Only the flying eagle hears the water and the leaves. Skimming the water replaces the glide wind.
      const flying = form === EAGLE_FORM && !current.grounded;
      const { x, y, z } = current.position;
      const surface = flying ? surroundings?.waterSurfaceAt(x, z) : undefined;
      const skimming = surface !== undefined && y - surface <= WATER_SKIM_HEIGHT && y - surface >= -WATER_SKIM_BELOW;
      player.setLoop('eagleWater', skimming);
      player.setLoop('eagleTrees', flying && surroundings?.insideCanopy(x, y, z) === true);
      player.setLoop('glide', !skimming && (motion === 'glide' || motion === 'dive'));
      // The jump, landing and step sounds are the soldier's.
      const soldier = form === SOLDIER_FORM;

      for (const event of weaponEvents) {
        if (event === 'shot') {
          player.playOneShot('shot');
        } else if (event === 'reload-start') {
          player.playOneShot('reload');
          player.playOneShot('reloadBolt', { delaySeconds: Math.max(0, reloadSeconds - RELOAD_BOLT_SECONDS) });
        }
      }

      if (current.respawns !== previous.respawns) {
        airSeconds = 0;
        fallSpeed = 0;
        ignoreLanding = true;
      }

      if (soldier && previous.grounded && !current.grounded && current.velocity.y > 0) player.playOneShot('jump');

      if (!current.grounded) {
        airSeconds += stepSeconds;
        fallSpeed = Math.max(fallSpeed, -current.velocity.y);
      } else if (!previous.grounded) {
        if (soldier && !ignoreLanding && airSeconds >= LANDING_MIN_AIR_SECONDS && fallSpeed >= LANDING_MIN_FALL_SPEED) {
          player.playOneShot('land', { volume: Math.min(1, Math.max(LANDING_MIN_VOLUME, fallSpeed / LANDING_FULL_FALL_SPEED)) });
        }
        ignoreLanding = false;
        airSeconds = 0;
        fallSpeed = 0;
      }

      const speed = Math.hypot(current.velocity.x, current.velocity.z);
      const sprinting = soldier && current.grounded && isSprinting(frame) && speed > SPRINT_MIN_SPEED;
      player.setLoop('sprint', sprinting, stepRate(speed, sprintSpeed));
      player.setLoop('walk', soldier && current.grounded && !sprinting && speed > WALK_MIN_SPEED, stepRate(speed, walkSpeed));
    },
  };
}
