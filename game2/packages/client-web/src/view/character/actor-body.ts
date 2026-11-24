import type { ActorSnapshot } from '@game2/contracts';
import type { Object3D, Vector3 } from 'three';

/** What a body needs to pose itself for one drawn frame. */
export interface BodyFrame {
  readonly previous: ActorSnapshot;
  readonly current: ActorSnapshot;
  /** Heading and aim of the drawn moment, already interpolated between the two snapshots. */
  readonly yaw: number;
  readonly pitch: number;
  /** Heading the camera looks along, for the local player only (undefined for everyone else). Animals turn their head toward it. */
  readonly lookYaw?: number;
  readonly deltaSeconds: number;
  /**
   * Height of the ground under the world point (`x`, `z`), looked for from a little above `fromY` down, or undefined
   * when there is none near. Bodies that lie along the ground (the snake) use it to keep every part above it.
   */
  readonly groundHeight?: GroundHeight;
}

export type GroundHeight = (x: number, z: number, fromY: number) => number | undefined;

/**
 * The part of a character's view that depends on its form: the model, its animator and what it carries.
 * The shell (`ActorView`) places it, turns it to the heading and swaps it when the snapshot's form changes.
 * The origin of a body is at the feet of the character, and it faces -Z at yaw 0 once the shell has turned it.
 */
export interface ActorBody {
  readonly root: Object3D;
  update(frame: BodyFrame): void;
  /** Plays the muzzle flash, for bodies that carry a weapon. */
  onShot(): void;
  /** The body's bite has just reached someone: the hit-stop, for bodies that bite. */
  onBiteHit?(): void;
  /** Writes the world position of the barrel tip into `out`. Undefined for bodies without a weapon. */
  muzzleWorld(out: Vector3): Vector3 | undefined;
  dispose(): void;
}

/** Makes one body. Called when a character first shows this form. */
export type BodyFactory = () => ActorBody;
