import type { ActorEvent, ActorId, ActorSnapshot } from '@game2/contracts';
import { SOLDIER_FORM, isLandingMotion } from '@game2/contracts';
import { FORM_SOUNDS, MAX_MOVE_RATE, MIN_MOVE_RATE, MOVE_MIN_SPEED, landingSound } from './form-sounds.js';
import type { WaterSurfaceAt } from './form-sounds.js';
import type { LoopId, OneShotId } from './sound-cues.js';
import {
  EAGLE_FORM,
  LANDING_FULL_FALL_SPEED,
  LANDING_MIN_AIR_SECONDS,
  LANDING_MIN_FALL_SPEED,
  LANDING_MIN_VOLUME,
  MAX_STEP_RATE,
  MIN_STEP_RATE,
  RELOAD_BOLT_SECONDS,
  WINGS_RATE,
} from './sound-director.js';
import type { SoundPlayer } from './sound-player.js';
import { hear, stanceOf } from './stance.js';
import type { Listener, Reach, Stance } from './stance.js';

/**
 * How far each sound of another character carries (metres): full loudness up to `full`, then quieter with distance,
 * silent from `range` on. A shot carries far, footsteps only nearby.
 */
export const REACH: Readonly<Record<OneShotId | LoopId, Reach>> = Object.freeze({
  shot: { full: 15, range: 400 },
  reload: { full: 2, range: 20 },
  reloadBolt: { full: 2, range: 20 },
  jump: { full: 3, range: 30 },
  land: { full: 3, range: 35 },
  eagleCry: { full: 15, range: 200 },
  snakeTransform: { full: 4, range: 35 },
  kongTransform: { full: 6, range: 60 },
  kongStep: { full: 4, range: 40 },
  kongLand: { full: 6, range: 60 },
  kongWaterLand: { full: 5, range: 45 },
  walk: { full: 3, range: 35 },
  sprint: { full: 4, range: 50 },
  wings: { full: 5, range: 60 },
  glide: { full: 4, range: 40 },
  snakeSlither: { full: 3, range: 25 },
  // The local player's own background, never played from another character.
  ambience: { full: 0, range: 0 },
  // Only the local eagle hears the water and the leaves it flies through.
  eagleWater: { full: 0, range: 0 },
  eagleTrees: { full: 0, range: 0 },
});

/** The loops another character can make, each one per character. */
const CHARACTER_LOOPS: readonly LoopId[] = ['walk', 'sprint', 'wings', 'glide', ...new Set(Object.values(FORM_SOUNDS).flatMap((set) => (set.move === undefined ? [] : [set.move])))];

export interface OthersSoundsDeps {
  readonly player: SoundPlayer;
  /** Length of one simulation step in seconds. */
  readonly stepSeconds: number;
  /** How long a reload lasts in seconds. */
  readonly reloadSeconds: number;
  /** The soldier's walking and sprinting speeds in m/s: the step loops play at their normal speed at these. */
  readonly walkSpeed: number;
  readonly sprintSpeed: number;
  /** The water surface, so an animal landing in water is heard splashing. */
  readonly waterAt?: WaterSurfaceAt;
}

export interface OthersStep {
  readonly snapshots: readonly ActorSnapshot[];
  /** The characters' events of this step (the shots). */
  readonly events: readonly ActorEvent[];
  /** The local player: its own sounds are played by the sound director, not here. */
  readonly selfId: ActorId;
  /** Whether a character is drawn now. One that is not (no poses yet, or they stopped) makes no sound. */
  readonly shown: (id: ActorId) => boolean;
  readonly listener: Listener;
}

export interface OthersSounds {
  /** Call once per fixed step, after the characters have stepped. */
  step(input: OthersStep): void;
  /** Their stance as of the last step, by character id (for the debug panel and tests). */
  stances(): ReadonlyMap<ActorId, Stance>;
}

/** What is remembered of one character between steps, to hear the moments when something starts. */
interface Memory {
  stance: Stance;
  airSeconds: number;
  fallSpeed: number;
  /** A spawn or respawn drops the character from a little height: that first touchdown is not a landing. */
  ignoreLanding: boolean;
}

/**
 * The sounds of every other character (other players and the NPC), from its stance: its steps, sprint, jumps and
 * landings, reloads and shots as the soldier, and the eagle's and snake's own sounds. Each sound is as loud as the
 * distance to the local player allows and comes from the side the character is on, so a character 10 m away is
 * quieter than one 5 m away. A character that leaves, dies, stops sending poses or goes out of hearing falls silent.
 */
export function createOthersSounds(deps: OthersSoundsDeps): OthersSounds {
  const { player, stepSeconds, reloadSeconds, walkSpeed, sprintSpeed } = deps;
  const speeds = { stillBelow: Math.min(0.5, MOVE_MIN_SPEED), sprintFrom: (walkSpeed + sprintSpeed) / 2 };
  const memories = new Map<ActorId, Memory>();
  const current = new Map<ActorId, Stance>();
  const stepRate = (speed: number, normal: number): number => Math.min(MAX_STEP_RATE, Math.max(MIN_STEP_RATE, speed / normal));

  const playAt = (id: OneShotId, listener: Listener, stance: Pick<Stance, 'position'>, volume = 1, delaySeconds = 0): void => {
    const level = hear(listener, stance.position, REACH[id]);
    if (level === undefined) return;
    player.playOneShot(id, { volume: level.volume * volume, pan: level.pan, ...(delaySeconds > 0 ? { delaySeconds } : {}) });
  };

  /** The loops this stance makes, with their speed. */
  const loopsOf = (stance: Stance): Map<LoopId, number> => {
    const loops = new Map<LoopId, number>();
    if (stance.move === 'dead') return loops;
    if (stance.form === SOLDIER_FORM) {
      if (stance.move === 'sprint') loops.set('sprint', stepRate(stance.groundSpeed, sprintSpeed));
      else if (stance.move === 'walk') loops.set('walk', stepRate(stance.groundSpeed, walkSpeed));
      return loops;
    }
    if (stance.form === EAGLE_FORM) {
      if (stance.motion === 'takeoff' || stance.motion === 'flap') loops.set('wings', WINGS_RATE);
      if (stance.motion === 'glide' || stance.motion === 'dive') loops.set('glide', 1);
    }
    const set = FORM_SOUNDS[stance.form];
    if (set?.move !== undefined && stance.grounded && stance.groundSpeed > MOVE_MIN_SPEED && stance.motion !== set.attackMotion) {
      loops.set(set.move, Math.min(MAX_MOVE_RATE, Math.max(MIN_MOVE_RATE, stance.groundSpeed / (set.moveSpeed ?? 1))));
    }
    return loops;
  };

  /** The sounds that start at this step: a jump, a landing, a reload, an eagle's cry, a snake's bite or hiss. */
  const startedSounds = (memory: Memory, stance: Stance, listener: Listener): void => {
    const before = memory.stance;
    const respawned = stance.respawns !== before.respawns;
    if (respawned) {
      memory.airSeconds = 0;
      memory.fallSpeed = 0;
      memory.ignoreLanding = true;
    }
    const alive = stance.move !== 'dead';
    const soldier = stance.form === SOLDIER_FORM;

    if (alive && soldier && before.grounded && !stance.grounded && stance.verticalSpeed > 0 && !respawned) playAt('jump', listener, stance);
    if (!stance.grounded) {
      memory.airSeconds += stepSeconds;
      memory.fallSpeed = Math.max(memory.fallSpeed, -stance.verticalSpeed);
    } else if (!before.grounded) {
      if (alive && soldier && !memory.ignoreLanding && memory.airSeconds >= LANDING_MIN_AIR_SECONDS && memory.fallSpeed >= LANDING_MIN_FALL_SPEED) {
        playAt('land', listener, stance, Math.min(1, Math.max(LANDING_MIN_VOLUME, memory.fallSpeed / LANDING_FULL_FALL_SPEED)));
      }
      memory.ignoreLanding = false;
      memory.airSeconds = 0;
      memory.fallSpeed = 0;
    }
    if (!alive) return;

    if (soldier && stance.reloading && !before.reloading) {
      playAt('reload', listener, stance);
      playAt('reloadBolt', listener, stance, 1, Math.max(0, reloadSeconds - RELOAD_BOLT_SECONDS));
    }
    // A change of form, but not the one a respawn makes (a dead animal comes back as the soldier).
    const changedForm = stance.form !== before.form && !respawned && before.move !== 'dead';
    if (stance.form === EAGLE_FORM && (changedForm || (stance.motion === 'dive' && before.motion !== 'dive'))) playAt('eagleCry', listener, stance);
    const set = FORM_SOUNDS[stance.form];
    if (set?.transform !== undefined && changedForm) playAt(set.transform, listener, stance);
    if (set?.attack !== undefined && stance.motion === set.attackMotion && before.motion !== stance.motion) playAt(set.attack, listener, stance);
    if (isLandingMotion(stance.motion) && !isLandingMotion(before.motion)) {
      const land = landingSound(set, stance.position, deps.waterAt);
      if (land !== undefined) playAt(land, listener, stance);
    }
  };

  const silence = (id: ActorId): void => player.stopEmitter(id);

  return {
    step({ snapshots, events, selfId, shown, listener }): void {
      const seen = new Set<ActorId>();
      current.clear();
      for (const snapshot of snapshots) {
        if (snapshot.id === selfId) continue;
        seen.add(snapshot.id);
        const stance = stanceOf(snapshot, speeds);
        current.set(snapshot.id, stance);
        const memory = memories.get(snapshot.id);
        if (memory === undefined) {
          // First seen this step: nothing has started yet, and it may be in the air after its spawn.
          memories.set(snapshot.id, { stance, airSeconds: 0, fallSpeed: 0, ignoreLanding: true });
        } else {
          if (shown(snapshot.id)) startedSounds(memory, stance, listener);
          memory.stance = stance;
        }
        if (!shown(snapshot.id)) {
          silence(snapshot.id);
          continue;
        }
        const loops = loopsOf(stance);
        for (const loop of CHARACTER_LOOPS) {
          const rate = loops.get(loop);
          player.setEmitterLoop(snapshot.id, loop, rate === undefined ? undefined : hear(listener, stance.position, REACH[loop]), rate);
        }
      }
      // Shots come as events, so a burst is heard shot by shot, from where each was fired.
      for (const event of events) {
        if (event.kind !== 'shot' || event.actor === selfId) continue;
        playAt('shot', listener, { position: event.origin });
      }
      for (const id of [...memories.keys()]) {
        if (seen.has(id)) continue;
        memories.delete(id);
        silence(id);
      }
    },
    stances: () => current,
  };
}
