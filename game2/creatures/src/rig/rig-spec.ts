/** Which side of the creature a paired bone is on, seen from the creature itself. */
export type Side = 'L' | 'R';

export type Vec3Tuple = readonly [number, number, number];

/**
 * Names the bones of one skeleton by what they are for. Clips and poses talk about roles only,
 * so another creature with another skeleton needs a new spec and no new animation code.
 */
export interface RigSpec {
  /** Rig units in one metre (glTF exports from 3ds Max are often in centimetres: 100). */
  readonly unitsPerMetre: number;
  /** Up direction of the skeleton at rest, in the space of the loaded scene. */
  readonly up: Vec3Tuple;
  /** The role every other bone is measured against, and the origin of the creature (usually the pelvis). */
  readonly centerRole: string;
  /** The body axis points from `from` to `to` (for example tail base to head). */
  readonly forward: { readonly from: string; readonly to: string };
  /** Role to bone name, for bones that exist once. */
  readonly single: Readonly<Record<string, string>>;
  /**
   * Role to the two bone names of a left/right pair, in any order. The rig decides which one is the
   * creature's left and right by where the bone sits, so the roles become `role.L` and `role.R`.
   */
  readonly paired: Readonly<Record<string, readonly [string, string]>>;
}

export const sideRole = (role: string, side: Side): string => `${role}.${side}`;

/** Sign used to mirror a left/right movement: +1 on the right, -1 on the left. */
export const sideSign = (side: Side): 1 | -1 => (side === 'R' ? 1 : -1);

export const SIDES: readonly Side[] = ['R', 'L'];
