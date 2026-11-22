import { Quaternion, Vector3 } from 'three';
import type { CreatureRig } from './rig';

const AXIS_RIGHT = new Vector3(1, 0, 0);
const AXIS_UP = new Vector3(0, 1, 0);
const AXIS_FORWARD = new Vector3(0, 0, -1);

/**
 * A set of changes to the rest pose, written in the creature's own frame:
 * X is right, Y is up, and forward is -Z.
 *
 * - pitch: about the right axis. Positive lifts the nose, and swings a hanging limb forward.
 * - yaw: about the up axis. Positive turns left.
 * - roll: about the forward axis. Positive drops the right side (a bank to the right).
 *
 * Several changes to one role compose in the order they are made. A pose never mutates the rig, so one rig
 * can be asked for any number of poses.
 */
export class Pose {
  private readonly rotations = new Map<string, Quaternion>();
  private readonly offsets = new Map<string, Vector3>();
  private rootHeightMetres: number | undefined;

  /** The rig is only needed for `aim`, which has to know the rest directions and the bone hierarchy. */
  constructor(readonly rig?: CreatureRig) {}

  rotate(role: string, delta: Quaternion): this {
    const current = this.rotations.get(role);
    if (current) current.premultiply(delta);
    else this.rotations.set(role, delta.clone());
    return this;
  }

  pitch(role: string, radians: number): this {
    return this.rotate(role, new Quaternion().setFromAxisAngle(AXIS_RIGHT, radians));
  }

  yaw(role: string, radians: number): this {
    return this.rotate(role, new Quaternion().setFromAxisAngle(AXIS_UP, radians));
  }

  roll(role: string, radians: number): this {
    return this.rotate(role, new Quaternion().setFromAxisAngle(AXIS_FORWARD, radians));
  }

  /**
   * Points a bone at a direction, in the creature's frame (X right, Y up, Z back), whatever its parents are doing.
   * The bone's own axis is the line from the bone to `toward` at rest. `twist` then turns the bone about the new
   * direction, which decides which way a flat part (a wing) faces. Call it for the parent before its children.
   * It replaces earlier rotations of this role.
   * With rame, the direction is written in the frame of that bone as the pose has turned it so far (for example the
   * pelvis, so that a folded wing follows the pitch of the body); without it, in the creature's resting frame.
   */
  aim(role: string, toward: string, direction: Vector3, twist = 0, frame?: string): this {
    const rig = this.rig;
    if (!rig) throw new Error('Pose.aim needs a pose that was made with a rig.');
    const target = direction.clone().normalize();
    if (frame !== undefined) target.applyQuaternion(this.totalOf(frame));
    const total = new Quaternion().setFromUnitVectors(rig.restDirection(role, toward), target);
    if (twist) total.premultiply(new Quaternion().setFromAxisAngle(target, twist));
    const parent = rig.parentRole(role);
    const parentTotal = parent === undefined ? new Quaternion() : this.totalOf(parent);
    this.rotations.set(role, parentTotal.invert().multiply(total));
    return this;
  }

  /** The rotation of a bone from the rest pose, in the creature's frame, with all its parents included. */
  private totalOf(role: string): Quaternion {
    const rig = this.rig;
    const own = this.rotations.get(role)?.clone() ?? new Quaternion();
    const parent = rig?.parentRole(role);
    return parent === undefined ? own : this.totalOf(parent).multiply(own);
  }

  /** Moves a bone in the creature's frame, in metres. */
  translate(role: string, right: number, up: number, forward: number): this {
    const current = this.offsets.get(role) ?? new Vector3();
    current.x += right;
    current.y += up;
    current.z -= forward;
    this.offsets.set(role, current);
    return this;
  }

  /** Puts the centre bone this high above the ground, in metres. Without it the centre bone stays at its rest height. */
  height(metres: number): this {
    this.rootHeightMetres = metres;
    return this;
  }

  /** A pose between `from` (weight 0) and `to` (weight 1): rotations are slerped, offsets and height are interpolated. */
  static blend(from: Pose, to: Pose, weight: number): Pose {
    const result = new Pose(from.rig ?? to.rig);
    const identity = new Quaternion();
    const rotationRoles = new Set([...from.rotations.keys(), ...to.rotations.keys()]);
    for (const role of rotationRoles) {
      const a = from.rotations.get(role) ?? identity;
      const b = to.rotations.get(role) ?? identity;
      result.rotations.set(role, a.clone().slerp(b, weight));
    }
    const zero = new Vector3();
    const offsetRoles = new Set([...from.offsets.keys(), ...to.offsets.keys()]);
    for (const role of offsetRoles) {
      const a = from.offsets.get(role) ?? zero;
      const b = to.offsets.get(role) ?? zero;
      result.offsets.set(role, a.clone().lerp(b, weight));
    }
    const heightA = from.rootHeightMetres;
    const heightB = to.rootHeightMetres;
    if (heightA !== undefined && heightB !== undefined) result.rootHeightMetres = heightA + (heightB - heightA) * weight;
    else result.rootHeightMetres = heightA ?? heightB;
    return result;
  }

  /** Adds every change of `other` on top of this pose. */
  merge(other: Pose): this {
    for (const [role, rotation] of other.rotations) this.rotate(role, rotation);
    for (const [role, offset] of other.offsets) {
      const current = this.offsets.get(role) ?? new Vector3();
      this.offsets.set(role, current.add(offset));
    }
    if (other.rootHeightMetres !== undefined) this.rootHeightMetres = other.rootHeightMetres;
    return this;
  }

  rotationOf(role: string): Quaternion | undefined {
    return this.rotations.get(role);
  }

  offsetOf(role: string): Vector3 | undefined {
    return this.offsets.get(role);
  }

  get rootHeight(): number | undefined {
    return this.rootHeightMetres;
  }
}
