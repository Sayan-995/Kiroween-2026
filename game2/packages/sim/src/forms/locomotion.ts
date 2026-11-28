import type { Bounds3, InputFrame, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import type { Cooldown } from './dive-ability.js';
import type { FormSpec } from './form-spec.js';

/** The direction a body faces: yaw 0 looks along -Z and positive pitch looks up. */
export interface Facing {
  readonly yaw: number;
  readonly pitch: number;
}

/** The way a form moves. One instance per form and per player. */
export interface Locomotion {
  readonly state: PlayerState;
  /** What the body is doing, for the view (`''` when the form has no phases). */
  readonly motion: string;
  readonly facing: Facing;
  /** Share (0 to 1) of the full charge of the jump being charged or flown; undefined when there is none. */
  readonly jumpCharge: number | undefined;
  readonly diveActive: boolean;
  /** True while the fire button aims a dive (a flier in the air). */
  readonly diveAiming: boolean;
  /** Where the running dive ends; undefined when none runs. */
  readonly diveTarget: Vec3 | undefined;
  /** True while the lunge of a bite runs. */
  readonly biteActive: boolean;
  /** Horizontal unit direction of the bite while its lunge runs. */
  readonly biteDirection: Vec3 | undefined;
  /** Stops a bite from hitting again (it reached a target); the lunge itself runs to its end. */
  endBite(): void;
  /** While the bite button is held: metres the aimed strike will travel before it strikes; undefined otherwise. */
  readonly biteAim: number | undefined;
  step(input: InputFrame): PlayerState;
  /** Takes over a character that another form was moving: same place and heading, no velocity. */
  enter(feet: Vec3, yaw: number, velocity?: Vec3): PlayerState;
  /** Ends a dive that is running (after a hit, or when the form changes). */
  endDive(): void;
  respawn(): PlayerState;
  respawnAt(feet: Vec3): PlayerState;
}

export interface LocomotionDeps {
  readonly world: PhysicsWorld;
  readonly bounds: Bounds3;
  readonly spec: FormSpec;
  /** Where the body is created. It is moved to the real place by `enter`. */
  readonly spawn: Vec3;
  /** The dive cooldown of this player, shared by every form. */
  readonly cooldown: Cooldown | undefined;
  /** The bite cooldown of this player, shared by every form. */
  readonly biteCooldown?: Cooldown | undefined;
  /** The aimed-leap cooldown of this player, shared by every form. */
  readonly leapCooldown?: Cooldown | undefined;
  /** Whose body this is (an actor id); the physics lets a character pass through its own obstacle. */
  readonly owner?: string | undefined;
}
