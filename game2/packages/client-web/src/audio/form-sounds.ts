import type { FormId, PlayerState } from '@game2/contracts';
import type { LoopId, OneShotId } from './sound-cues.js';
import type { SoundPlayer } from './sound-player.js';

/** The sounds of one animal form. Every part is optional. */
export interface FormSoundSet {
  /** Loops while the local player moves on the ground in this form. */
  readonly move?: LoopId;
  /** Normal speed of the move loop is at this ground speed (m/s); it plays faster or slower with the speed. */
  readonly moveSpeed?: number;
  /** Plays when the form's attack starts (its motion becomes `attackMotion`). */
  readonly attack?: OneShotId;
  readonly attackMotion?: string;
  /** Seconds from the start of the attack motion to the moment the sound belongs to (the snake's dart, not its draw-back). */
  readonly attackDelaySeconds?: number;
  /** Plays when a character turns into this form. */
  readonly transform?: OneShotId;
}

/** The sounds per form id. A new animal with sounds adds one entry here (and its files in `sound-cues.ts`). */
export const FORM_SOUNDS: Readonly<Record<FormId, FormSoundSet>> = {
  snake: { move: 'snakeSlither', moveSpeed: 3, attack: 'snakeBite', attackMotion: 'bite', attackDelaySeconds: 0.33, transform: 'snakeTransform' },
};

/** Slower than this on the ground is lying still (m/s). */
export const MOVE_MIN_SPEED = 0.4;
export const MIN_MOVE_RATE = 0.7;
export const MAX_MOVE_RATE = 1.4;

export interface LocalFormSoundStep {
  readonly form: FormId;
  readonly motion: string;
  readonly current: PlayerState;
}

export interface FormSounds {
  /** The local player after one fixed step. */
  stepLocal(step: LocalFormSoundStep): void;
  /** The local player changed into `to`. */
  transformed(to: FormId): void;
}

/**
 * Plays the animal forms' own sounds for the local player: moving, attacking and changing into them. The other
 * characters' animal sounds are played by `others-sounds.ts` from their stance.
 */
export function createFormSounds(player: SoundPlayer): FormSounds {
  const loopsInUse = new Set<LoopId>();
  for (const set of Object.values(FORM_SOUNDS)) if (set.move !== undefined) loopsInUse.add(set.move);
  let localMotion = '';

  return {
    stepLocal({ form, motion, current }): void {
      const set = FORM_SOUNDS[form];
      const speed = Math.hypot(current.velocity.x, current.velocity.z);
      const moving = set?.move !== undefined && current.grounded && speed > MOVE_MIN_SPEED && motion !== set.attackMotion;
      for (const loop of loopsInUse) {
        const on = moving && loop === set?.move;
        const rate = Math.min(MAX_MOVE_RATE, Math.max(MIN_MOVE_RATE, speed / (set?.moveSpeed ?? 1)));
        player.setLoop(loop, on, rate);
      }
      if (set?.attack !== undefined && motion === set.attackMotion && localMotion !== motion) player.playOneShot(set.attack, set.attackDelaySeconds === undefined ? undefined : { delaySeconds: set.attackDelaySeconds });
      localMotion = motion;
    },
    transformed(to): void {
      const sound = FORM_SOUNDS[to]?.transform;
      if (sound !== undefined) player.playOneShot(sound);
    },
  };
}
