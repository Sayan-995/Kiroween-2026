import type { Vec3 } from './geometry.js';
/** The input for one simulation step. Axes are integers so that the frame is exact data. */
export interface InputFrame {
  /** D is +1, A is -1. */
  readonly moveX: -1 | 0 | 1;
  /** W (forward) is +1, S is -1. */
  readonly moveZ: -1 | 0 | 1;
  /** True on the one step that consumes a jump press. */
  readonly jump: boolean;
  /** Heading in radians. Yaw 0 looks along -Z. */
  readonly yaw: number;
  /** Shift held. Sprinting also needs forward movement and no aiming. */
  readonly sprint: boolean;
  /** Right mouse button held: aim down the sights. Aiming slows walking and cancels sprinting. */
  readonly aim: boolean;
  /** Fire held, or pressed since the previous step. */
  readonly fire: boolean;
  /** True on the one step that consumes a reload press. */
  readonly reload: boolean;
  /** Aim angle in radians, positive looks up. Flight and dives read it; the soldier's movement does not. */
  readonly pitch: number;
  /** True on the one step that consumes a transform key press. */
  readonly transform: boolean;
  /** Metres an aimed bite would travel, from the client's aim. Only a form with a bite reads it. */
  readonly biteAim?: number;
  /** Metres an aimed leap would carry on flat ground, from the client's aim. Only a form with a charged jump reads it. */
  readonly jumpAim?: number;
  /** The point an aimed dive ends at, from the client's marker (on the ground or the water surface). Only a flier reads it. */
  readonly diveTarget?: Vec3;
}

/** Produces one InputFrame per fixed step. `yaw` is the current camera heading and `pitch` the aim angle. */
export interface InputSource {
  sample(yaw: number, pitch?: number): InputFrame;
}
