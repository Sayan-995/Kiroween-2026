import type { Vec3 } from './geometry.js';

export interface PlayerState {
  readonly tick: number;
  /** Position of the feet. */
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly grounded: boolean;
  readonly respawns: number;
}
