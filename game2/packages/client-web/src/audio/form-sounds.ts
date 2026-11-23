import type { ActorId, ActorSnapshot, FormId, PlayerState, Vec3 } from '@game2/contracts';
import type { LoopId, OneShotId } from './sound-cues.js';
import type { SoundPlayer } from './sound-player.js';

/** The sounds of one animal form. Every part is optional. */
interface FormSoundSet {
  /** Loops while the local player moves on the ground in this form. */
  readonly move?: LoopId;
  /** Normal speed of the move loop is at this ground speed (m/s); it plays faster or slower with the speed. */
  readonly moveSpeed?: number;
  /** Plays when the form's attack starts (its motion becomes `attackMotion`). */
  readonly attack?: OneShotId;
  readonly attackMotion?: string;
  /** Plays when a character turns into this form. */
  readonly transform?: OneShotId;
}

/** The sounds per form id. A new animal with sounds adds one entry here (and its files in `sound-cues.ts`). */
const FORM_SOUNDS: Readonly<Record<FormId, FormSoundSet>> = {
  snake: { move: 'snakeSlither', moveSpeed: 3, attack: 'snakeBite', attackMotion: 'bite', transform: 'snakeTransform' },
};

/** Slower than this on the ground is lying still (m/s). */
const MOVE_MIN_SPEED = 0.4;
const MIN_MOVE_RATE = 0.7;
const MAX_MOVE_RATE = 1.4;
/** Other characters are heard up to this far (m), louder when closer. */
const HEARING_RANGE = 35;
const MIN_VOLUME = 0.05;

export interface LocalFormSoundStep {
  readonly form: FormId;
  readonly motion: string;
  readonly current: PlayerState;
}

export interface FormSounds {
  /** The local player after one fixed step. */
  stepLocal(step: LocalFormSoundStep): void;
  /** The other characters after one fixed step; `listener` is where the local player is. */
  stepOthers(snapshots: readonly ActorSnapshot[], selfId: ActorId, listener: Vec3): void;
  /** The local player changed into `to`. */
  transformed(to: FormId): void;
}

/** Plays the animal forms' own sounds: moving, attacking and changing into them, for the local player and the others nearby. */
export function createFormSounds(player: SoundPlayer): FormSounds {
  const loopsInUse = new Set<LoopId>();
  for (const set of Object.values(FORM_SOUNDS)) if (set.move !== undefined) loopsInUse.add(set.move);
  let localMotion = '';
  const others = new Map<ActorId, { form: FormId; motion: string }>();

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
      if (set?.attack !== undefined && motion === set.attackMotion && localMotion !== motion) player.playOneShot(set.attack);
      localMotion = motion;
    },
    stepOthers(snapshots, selfId, listener): void {
      const seen = new Set<ActorId>();
      for (const snapshot of snapshots) {
        if (snapshot.id === selfId) continue;
        seen.add(snapshot.id);
        const before = others.get(snapshot.id);
        others.set(snapshot.id, { form: snapshot.form, motion: snapshot.motion });
        if (before === undefined || !snapshot.alive) continue;
        const set = FORM_SOUNDS[snapshot.form];
        if (set === undefined) continue;
        const distance = Math.hypot(snapshot.position.x - listener.x, snapshot.position.y - listener.y, snapshot.position.z - listener.z);
        const volume = 1 - distance / HEARING_RANGE;
        if (volume < MIN_VOLUME) continue;
        if (set.transform !== undefined && before.form !== snapshot.form) player.playOneShot(set.transform, { volume });
        if (set.attack !== undefined && snapshot.motion === set.attackMotion && before.motion !== snapshot.motion) player.playOneShot(set.attack, { volume });
      }
      for (const id of [...others.keys()]) if (!seen.has(id)) others.delete(id);
    },
    transformed(to): void {
      const sound = FORM_SOUNDS[to]?.transform;
      if (sound !== undefined) player.playOneShot(sound);
    },
  };
}
