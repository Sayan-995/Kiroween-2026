import { Vector3 } from 'three';
import type { Pose } from '../rig/pose';
import { SIDES, type Side, sideRole, sideSign } from '../rig/rig-spec';

export const deg = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * Angles of one wing joint, written for the right wing and mirrored for the left.
 * Positive lift raises the wing tip, positive sweep moves it back, and positive pitch raises the leading edge.
 */
export interface WingJoint {
  readonly lift?: number;
  readonly sweep?: number;
  readonly pitch?: number;
}

export interface WingShape {
  readonly shoulder?: WingJoint;
  readonly elbow?: WingJoint;
  readonly wrist?: WingJoint;
  readonly hand?: WingJoint;
  /** Opens the primary feathers like a fan. Positive spreads them. */
  readonly fan?: number;
  /** Pitch of the primary feathers on top of the hand, for ripples in the wing tip. */
  readonly tipPitch?: number;
}

const scaleJoint = (joint: WingJoint | undefined, k: number): WingJoint => ({
  lift: (joint?.lift ?? 0) * k,
  sweep: (joint?.sweep ?? 0) * k,
  pitch: (joint?.pitch ?? 0) * k,
});

function rotateJoint(pose: Pose, role: string, side: Side, joint: WingJoint | undefined): void {
  if (!joint) return;
  const sign = sideSign(side);
  if (joint.lift) pose.roll(role, -sign * joint.lift);
  if (joint.sweep) pose.yaw(role, -sign * joint.sweep);
  if (joint.pitch) pose.pitch(role, joint.pitch);
}

/**
 * Poses both wings. Feather bones hang from the elbow or the shoulder in the skeleton, so they would not follow
 * the wrist and the hand by themselves: they copy a share of those joints to keep the feathers on the wing.
 */
export function applyWings(pose: Pose, left: WingShape, right: WingShape = left): void {
  for (const side of SIDES) {
    const shape = side === 'R' ? right : left;
    const at = (name: string): string => sideRole(name, side);
    rotateJoint(pose, at('shoulder'), side, shape.shoulder);
    rotateJoint(pose, at('elbow'), side, shape.elbow);
    rotateJoint(pose, at('wrist'), side, shape.wrist);
    rotateJoint(pose, at('hand'), side, shape.hand);

    const primary = at('primaryA');
    rotateJoint(pose, primary, side, shape.wrist);
    rotateJoint(pose, primary, side, scaleJoint(shape.hand, 0.6));
    for (const name of ['secondaryA', 'coverA']) rotateJoint(pose, at(name), side, scaleJoint(shape.wrist, 0.5));

    const fan = shape.fan ?? 0;
    if (fan) {
      pose.yaw(at('primaryA'), -sideSign(side) * fan);
      pose.yaw(at('secondaryA'), sideSign(side) * fan * 0.5);
    }
    const tipPitch = shape.tipPitch ?? 0;
    if (tipPitch) {
      pose.pitch(at('primaryA'), tipPitch);
      pose.pitch(at('primaryB'), tipPitch * 0.7);
      pose.pitch(at('primaryC'), tipPitch * 0.5);
    }
  }
}

/** A direction for the right wing in the creature's frame: out to the right, up, and forward (negative is back). */
const wingDirection = (out: number, up: number, forward: number): Vector3 => new Vector3(out, up, -forward);

interface FoldSegment {
  readonly role: string;
  readonly toward: string;
  readonly direction: Vector3;
  readonly twist?: number;
}

const FOLD_TWIST = 0.6;
const CROSSING_ROLES: readonly string[] = ['hand', 'primaryA', 'primaryB', 'secondaryA', 'secondaryB'];

/**
 * The folded wing, as directions for each bone (the right wing; the left is the mirror image). A resting bird holds the
 * upper arm back along its side, folds the forearm forward so the wrist sits at the shoulder, and lays the hand and the
 * long feathers back along the body to the tail. Directions are used instead of joint angles because the rig's bones
 * have no common axes, so the same angle bends different bones in different planes.
 */
const FOLDED_WING: readonly FoldSegment[] = [
  { role: 'shoulder', toward: 'elbow', direction: wingDirection(0.18, 0.05, -0.9) },
  { role: 'elbow', toward: 'wrist', direction: wingDirection(0.12, 0.3, 0.55) },
  { role: 'wrist', toward: 'hand', direction: wingDirection(0.0, -0.05, -0.99) },
  { role: 'hand', toward: 'handTip', direction: wingDirection(-0.14, -0.08, -0.99) },
  { role: 'primaryA', toward: 'primaryB', direction: wingDirection(-0.3, -0.08, -0.95) },
  { role: 'primaryB', toward: 'primaryC', direction: wingDirection(-0.3, -0.08, -0.95) },
  { role: 'secondaryA', toward: 'secondaryB', direction: wingDirection(-0.12, -0.08, -0.99) },
  { role: 'secondaryB', toward: 'secondaryC', direction: wingDirection(-0.12, -0.08, -0.99) },
  { role: 'coverA', toward: 'coverB', direction: wingDirection(0.1, -0.05, -0.99) },
  { role: 'coverB', toward: 'coverC', direction: wingDirection(0.1, -0.05, -0.99) },
  { role: 'innerA', toward: 'innerB', direction: wingDirection(0.1, -0.05, -0.99) },
  { role: 'innerB', toward: 'innerC', direction: wingDirection(0.1, -0.05, -0.99) },
];

/** Folds both wings against the body. The pose must have been made with a rig. */
export function applyFoldedWings(pose: Pose): void {
  for (const side of SIDES) {
    const sign = sideSign(side);
    for (const segment of FOLDED_WING) {
      const direction = segment.direction.clone();
      direction.x *= sign;
      // The long feathers of the two wings cross above the tail: the right wing lies over the left one.
      if (CROSSING_ROLES.includes(segment.role)) direction.y += side === 'R' ? 0.07 : -0.05;
      pose.aim(sideRole(segment.role, side), sideRole(segment.toward, side), direction, (segment.twist ?? FOLD_TWIST) * sign, 'pelvis');
    }
  }
}

/**
 * Orientation of each leg segment as an angle in the pitch plane, 0 pointing back along the body, 90 pointing down
 * and 180 pointing forward, measured from the segment's rest direction (so 0 is the pose in the rest skeleton,
 * which has the legs trailing). Angles are totals, body pitch included, so a leg can be planted whatever the body does.
 */
export interface LegAngles {
  readonly thigh: number;
  readonly shin: number;
  readonly tarsus: number;
  readonly foot: number;
}

export function applyLeg(pose: Pose, side: Side, basePitch: number, angles: LegAngles): void {
  pose.pitch(sideRole('thigh', side), angles.thigh - basePitch);
  pose.pitch(sideRole('shin', side), angles.shin - angles.thigh);
  pose.pitch(sideRole('tarsus', side), angles.tarsus - angles.shin);
  pose.pitch(sideRole('foot', side), angles.foot - angles.tarsus);
}

const TOE_JOINTS: readonly (readonly string[])[] = [
  ['toe0a', 'toe0b', 'toe0c'],
  ['toe1a', 'toe1b', 'toe1c'],
  ['toe2a', 'toe2b', 'toe2c'],
  ['toe3a', 'toe3b', 'toe3c'],
];

/**
 * Bends the toes. A positive `curl` closes the toes towards the sole of the foot. `direction` is +1 when the toes
 * point back (flight) and -1 when they point forward (standing), because the bend is about the right axis.
 */
export function applyToes(pose: Pose, side: Side, curl: number, direction: 1 | -1): void {
  const shares = [0.5, 1, 1.1];
  for (const joints of TOE_JOINTS) {
    joints.forEach((name, index) => {
      pose.pitch(sideRole(name, side), direction * curl * (shares[index] ?? 1));
    });
  }
}

/** Lengths of the three leg segments that matter for a step, in rig units. */
export interface LegGeometry {
  /** Hip to knee: short, held in a fixed forward-and-down angle. */
  readonly femur: number;
  /** Knee to the backward-pointing joint (the hock). */
  readonly tibia: number;
  /** Hock to the base of the toes. */
  readonly tarsus: number;
  /** The direction of each segment at rest, as an angle in the walking plane (0 back, 90 down, 180 forward). */
  readonly restFemur: number;
  readonly restTibia: number;
  readonly restTarsus: number;
}

/** Angle in the walking plane of a direction written in the creature's frame: 0 points back, 90 down, 180 forward. */
const planeAngle = (direction: Vector3): number => Math.atan2(-direction.y, direction.z);

/** Reads the leg lengths and rest directions from the skeleton, so the solver needs no numbers for a given model. */
export function legGeometry(pose: Pose): LegGeometry {
  const rig = pose.rig;
  if (!rig) throw new Error('The leg solver needs a pose that was made with a rig.');
  const length = (from: string, to: string): number => rig.bone(from).restPosition.distanceTo(rig.bone(to).restPosition);
  return {
    femur: length('thigh.R', 'shin.R'),
    tibia: length('shin.R', 'tarsus.R'),
    tarsus: length('tarsus.R', 'foot.R'),
    restFemur: planeAngle(rig.restDirection('thigh.R', 'shin.R')),
    restTibia: planeAngle(rig.restDirection('shin.R', 'tarsus.R')),
    restTarsus: planeAngle(rig.restDirection('tarsus.R', 'foot.R')),
  };
}

/** Where the foot should be, relative to the hip, in rig units: `forward` ahead of the hip, `up` above the ground line (negative is below). */
export interface FootTarget {
  readonly forward: number;
  readonly up: number;
}

/** The femur points down and a little forward. */
const FEMUR_ANGLE = deg(122);

/**
 * Puts one foot at a target by turning the leg segments, which keeps the foot where it should be whatever the body does.
 * The femur is fixed; the tibia and the tarsus are solved as two links, with the hock pointing back as in a bird.
 * `base` is the body tilt. The toes are set to lie flat (`foot` is the total turn of the foot from its rest pose).
 */
export function placeFoot(pose: Pose, side: Side, base: number, geometry: LegGeometry, target: FootTarget, foot: number): void {
  // Directions in the walking plane: angle a points (-cos a, -sin a) in (forward, up).
  const toVector = (angle: number): { x: number; y: number } => ({ x: -Math.cos(angle), y: -Math.sin(angle) });
  const knee = toVector(FEMUR_ANGLE);
  knee.x *= geometry.femur;
  knee.y *= geometry.femur;

  const dx = target.forward - knee.x;
  const dy = target.up - knee.y;
  const reach = Math.min(geometry.tibia + geometry.tarsus - 0.01, Math.max(Math.abs(geometry.tibia - geometry.tarsus) + 0.01, Math.hypot(dx, dy)));
  const toFoot = Math.atan2(-dy, -dx);
  const cosA = (geometry.tibia * geometry.tibia + reach * reach - geometry.tarsus * geometry.tarsus) / (2 * geometry.tibia * reach);
  const bend = Math.acos(Math.max(-1, Math.min(1, cosA)));
  // Turning toward "back" (a smaller angle) puts the hock behind the line from the knee to the foot.
  const tibiaAngle = toFoot - bend;
  const hock = toVector(tibiaAngle);
  const hockX = knee.x + hock.x * geometry.tibia;
  const hockY = knee.y + hock.y * geometry.tibia;
  const tarsusAngle = Math.atan2(-(target.up - hockY), -(target.forward - hockX));

  applyLeg(pose, side, base, {
    thigh: FEMUR_ANGLE - geometry.restFemur,
    shin: tibiaAngle - geometry.restTibia,
    tarsus: tarsusAngle - geometry.restTarsus,
    foot,
  });
}

/** Spreads the leg out to the side by `splay` radians, so that the two feet are not on one line. Call it after `placeFoot`. */
export function splayLeg(pose: Pose, side: Side, splay: number): void {
  pose.roll(sideRole('thigh', side), -sideSign(side) * splay);
}

/** How far below the hip the foot rests when standing, in rig units: the femur's drop plus most of the rest of the leg. */
export function standingDrop(geometry: LegGeometry): number {
  return Math.sin(FEMUR_ANGLE) * geometry.femur + (geometry.tibia + geometry.tarsus) * 0.8;
}
