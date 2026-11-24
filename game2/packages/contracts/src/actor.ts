import type { FormId } from './form.js';
import type { RayHit, Vec3 } from './geometry.js';

/** Identifies one character in the match. The local player, an NPC and (later) a remote player all have one. */
export type ActorId = string;

/** The zone of a character a shot struck. `body` is the chest and trunk. */
export type HitPart = 'head' | 'body' | 'arm' | 'leg';

/**
 * Everything a view needs to draw a character, and nothing about how the character is controlled.
 * An NPC brain, a replay and (later) the SyncEngine room state all produce this same shape.
 */
export interface ActorSnapshot {
  readonly id: ActorId;
  readonly tick: number;
  /** Position of the feet. */
  readonly position: Vec3;
  readonly velocity: Vec3;
  /**
   * Standing height in metres. The view draws the character at this height and hit tests scale their volumes with it,
   * so a remote player's size comes from the room state like everything else.
   */
  readonly height: number;
  /** Heading in radians. Yaw 0 looks along -Z. */
  readonly yaw: number;
  /** Aim angle in radians. Positive looks up. */
  readonly pitch: number;
  readonly grounded: boolean;
  readonly health: number;
  readonly maxHealth: number;
  readonly alive: boolean;
  /** True for a short time after each shot, so the view can hold the firing pose. */
  readonly firing: boolean;
  readonly reloading: boolean;
  /** Counts teleports back to a spawn point. A change tells the view not to interpolate across the jump. */
  readonly respawns: number;
  /** What the character is (soldier, eagle, ...). The view draws the body of this form and tests hits with its volumes. */
  readonly form: FormId;
  /** What the character is doing in its form (for the eagle: stand, walk, takeoff, flap, glide, dive, land). Empty when the form has no phases. */
  readonly motion: string;
}

/** A claim that `shooter` hit `target`. Today the hit is applied at once; later it becomes an action that the room validates. */
export interface HitReport {
  readonly shooter: ActorId;
  readonly target: ActorId;
  readonly part: HitPart;
  /** Health the hit takes, as the shooter's game works it out (the NPC uses it; in a match the room decides). */
  readonly damage: number;
  /** Metres from the shooter to the point hit. Damage falls off with distance. */
  readonly distanceMeters: number;
  /**
   * Set for a venomous bite: after `damage` the target loses this much health every second until it is cured or dies.
   * In a match the room's bite rule decides both numbers.
   */
  readonly venomPerSecond?: number;
}

export type ActorEvent =
  | {
      readonly kind: 'shot';
      readonly actor: ActorId;
      readonly origin: Vec3;
      readonly direction: Vec3;
      /** Where the bullet stopped: a character, the terrain or the end of its range. */
      readonly end: Vec3;
      /** The terrain point the bullet reached, when the terrain stopped it. Used for bullet marks. */
      readonly worldHit: RayHit | null;
      /** True when the bullet hit the actor it was aimed at. */
      readonly hitTarget: boolean;
    }
  | { readonly kind: 'damaged'; readonly actor: ActorId; readonly amount: number; readonly health: number }
  | { readonly kind: 'died'; readonly actor: ActorId }
  | { readonly kind: 'respawned'; readonly actor: ActorId }
  | { readonly kind: 'transformed'; readonly actor: ActorId; readonly from: FormId; readonly to: FormId };

export interface ActorUpdate {
  readonly snapshot: ActorSnapshot;
  /** Events since the previous step. */
  readonly events: readonly ActorEvent[];
  /** True when the actor should not be drawn, for example a remote player whose first pose has not arrived. */
  readonly hidden?: boolean;
}

/** Whether a hit report counted. The NPC answers at once. A remote actor answers after the room has decided. */
export interface HitResult {
  readonly accepted: boolean;
}

/**
 * Port between the game and one character. The client draws any ActorFeed the same way.
 * An NPC implements it with a local simulation; a remote player implements it by reading the room's log.
 */
export interface ActorFeed {
  readonly id: ActorId;
  /** Advances one fixed step and returns the new snapshot with the events since the previous step. */
  step(): ActorUpdate;
  /** Tells the actor it was hit. A remote actor forwards this to the room instead of changing health itself. */
  reportHit(hit: HitReport): HitResult | Promise<HitResult>;
  /** Name drawn over the character, for example another player's display name. Untrusted text, drawn as text only. */
  label?(): string;
}
