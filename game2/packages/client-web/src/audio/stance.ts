import type { ActorId, ActorSnapshot, FormId, Vec3 } from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';

/** How a character is moving: what its sounds are made of. */
export type StanceMove = 'dead' | 'airborne' | 'still' | 'walk' | 'sprint';

/**
 * Where a character is and what it is doing, for its sounds. Worked out on every fixed step from what the game already
 * knows of every character (the poses other players send, or the NPC's own simulation), so it needs nothing new on the
 * network and is the same for every kind of character.
 */
export interface Stance {
  readonly id: ActorId;
  /** Position of the feet: the sounds come from here. */
  readonly position: Vec3;
  readonly form: FormId;
  /** What the body does in its form (eagle: takeoff, flap, glide, dive; snake: bite; '' for the soldier). */
  readonly motion: string;
  readonly move: StanceMove;
  /** Speed over the ground in m/s. */
  readonly groundSpeed: number;
  /** Up (positive) or down speed in m/s. */
  readonly verticalSpeed: number;
  readonly grounded: boolean;
  readonly reloading: boolean;
  /** Counts respawns: a change means the character jumped to a new place. */
  readonly respawns: number;
}

export interface StanceSpeeds {
  /** Slower than this on the ground is standing still (m/s). */
  readonly stillBelow: number;
  /** A soldier on the ground at least this fast is sprinting (m/s). */
  readonly sprintFrom: number;
}

/** The stance of a character from its snapshot. */
export function stanceOf(snapshot: ActorSnapshot, speeds: StanceSpeeds): Stance {
  const groundSpeed = Math.hypot(snapshot.velocity.x, snapshot.velocity.z);
  let move: StanceMove;
  if (!snapshot.alive) move = 'dead';
  else if (!snapshot.grounded) move = 'airborne';
  else if (groundSpeed < speeds.stillBelow) move = 'still';
  else if (snapshot.form === SOLDIER_FORM && groundSpeed >= speeds.sprintFrom) move = 'sprint';
  else move = 'walk';
  return {
    id: snapshot.id,
    position: snapshot.position,
    form: snapshot.form,
    motion: snapshot.motion,
    move,
    groundSpeed,
    verticalSpeed: snapshot.velocity.y,
    grounded: snapshot.grounded,
    reloading: snapshot.reloading,
    respawns: snapshot.respawns,
  };
}

/** Where the local player hears from, and which way it faces (on the ground plane). */
export interface Listener {
  readonly position: Vec3;
  /** The direction the view looks, on the ground plane. Need not be of length 1. */
  readonly forward: { readonly x: number; readonly z: number };
}

/** How far one kind of sound carries, in metres. */
export interface Reach {
  /** Full loudness up to this distance. */
  readonly full: number;
  /** Silent from this distance on. */
  readonly range: number;
}

/** Sounds this close are heard in both ears alike. */
const CENTRE_RADIUS = 0.75;
/** Sounds fully to one side keep a little of the other ear, as a real head does. */
const PAN_WIDTH = 0.85;
/** The last part of the range over which the sound fades to nothing, so it never stops with a jump. */
const EDGE = 0.3;

/**
 * How loud and from which side a sound at `source` reaches `listener`, or undefined when it is out of hearing. Full
 * loudness up to `reach.full`, then the natural fall-off with distance (half as loud at twice the distance), faded to
 * silence over the last part of the range. Always quieter farther away: 10 m is quieter than 5 m.
 */
export function hear(listener: Listener, source: Vec3, reach: Reach): { readonly volume: number; readonly pan: number } | undefined {
  const dx = source.x - listener.position.x;
  const dy = source.y - listener.position.y;
  const dz = source.z - listener.position.z;
  const distance = Math.hypot(dx, dy, dz);
  if (!Number.isFinite(distance) || distance >= reach.range) return undefined;
  const falloff = distance <= reach.full ? 1 : reach.full / distance;
  const edgeStart = reach.range * (1 - EDGE);
  const edge = distance <= edgeStart ? 1 : (reach.range - distance) / (reach.range - edgeStart);
  const volume = falloff * edge;
  if (volume <= 0) return undefined;

  const flat = Math.hypot(dx, dz);
  const facing = Math.hypot(listener.forward.x, listener.forward.z);
  if (flat < CENTRE_RADIUS || facing < 1e-6) return { volume, pan: 0 };
  // Yaw 0 looks along -Z with +X on the right: the right is the forward turned a quarter to the right.
  const rightX = -listener.forward.z / facing;
  const rightZ = listener.forward.x / facing;
  const side = (dx * rightX + dz * rightZ) / flat;
  // Close by, the side fades in, so walking past someone does not flip the sound from ear to ear.
  const nearness = Math.min(1, (flat - CENTRE_RADIUS) / CENTRE_RADIUS);
  return { volume, pan: side * PAN_WIDTH * nearness };
}
