import { Pose } from '../rig/pose';
import type { CreatureRig } from '../rig/rig';
import { SIDES } from '../rig/rig-spec';
import { applyFoldedWings, applyToes, applyWings, deg, legGeometry, placeFoot, splayLeg, standingDrop, type WingShape } from './eagle-parts';
import type { EaglePosture } from './eagle-posture';

const TAU = Math.PI * 2;

/** Values the poses need from the measured rig. */
export interface EagleContext {
  readonly rig: CreatureRig;
  /** How the bird carries itself on the ground. */
  readonly posture: EaglePosture;
  /** Height of the pelvis in metres when the bird stands on the ground. Flight poses keep the pelvis there, so the origin stays near the feet. */
  readonly standHeight: number;
}

/** The wing held flat out to the side, a little raised, as in a glide. */
export const GLIDE_WING: WingShape = {
  shoulder: { lift: deg(-32) },
  elbow: { lift: deg(-8) },
  wrist: { lift: deg(-12) },
  hand: { lift: deg(-6) },
};

interface BodyShape {
  readonly pitch: number;
  readonly roll?: number;
  readonly neck?: number;
  readonly head?: number;
  readonly headYaw?: number;
  readonly tail?: number;
  readonly tailSide?: number;
}

function applyBody(pose: Pose, body: BodyShape): void {
  pose.pitch('pelvis', body.pitch);
  if (body.roll) pose.roll('pelvis', body.roll);
  if (body.neck) pose.pitch('neck', body.neck);
  if (body.head) pose.pitch('head', body.head);
  if (body.headYaw) pose.yaw('head', body.headYaw);
  if (body.tail) pose.pitch('tail', body.tail);
  if (body.tailSide) pose.yaw('tail', body.tailSide);
}

/** Legs trailing behind the body with the toes closed, as the skeleton rests. */
function applyTrailingLegs(pose: Pose, curl: number): void {
  for (const side of SIDES) applyToes(pose, side, curl, 1);
}

/** Neck and head bends that keep the gaze level for a given body tilt. */
function gazeBends(pitch: number): { readonly neck: number; readonly head: number } {
  const total = -(pitch - deg(8));
  return { neck: total * 0.6, head: total * 0.4 };
}

/** Standing on both feet with the wings folded. */
export function standPose(pose: Pose, u: number, posture: EaglePosture): void {
  const breath = Math.sin(u * TAU);
  const pitch = deg(posture.standPitchDeg) + deg(1.2) * breath;
  const gaze = gazeBends(pitch);
  applyBody(pose, { pitch, neck: gaze.neck, head: gaze.head, headYaw: deg(12) * Math.sin(u * TAU * 2), tail: deg(-8) });
  const geometry = legGeometry(pose);
  for (const side of SIDES) {
    placeFoot(pose, side, pitch, geometry, { forward: STANCE_FORWARD, up: -standingDrop(geometry) }, deg(180));
    applyToes(pose, side, deg(12), -1);
    splayLeg(pose, side, deg(posture.stanceSplayDeg));
  }
  applyFoldedWings(pose);
}

/** Share of one step in which the foot is on the ground. */
const STANCE_SHARE = 0.55;
/** How far ahead of the hip the planted foot is on average, in rig units. */
const STANCE_FORWARD = 2;

const smooth = (x: number): number => x * x * (3 - 2 * x);

/**
 * Walking: each foot is placed on the ground and slides back under the body while it carries it, then swings forward and
 * down again, so the feet stay planted and line up. The body rocks and the head holds steady against the steps.
 * With wingsOpen it is running: the body is flatter, the strides longer, and the wings are held out as in a glide, without beating.
 */
export function walkPose(pose: Pose, u: number, posture: EaglePosture, wingsOpen = false): void {
  const pitch = deg(wingsOpen ? posture.runPitchDeg : posture.walkPitchDeg) + deg(2) * Math.sin(u * TAU * 2);
  const gaze = gazeBends(pitch);
  applyBody(pose, { pitch, neck: gaze.neck + deg(4) * Math.sin(u * TAU * 2), head: gaze.head, roll: deg(3) * Math.sin(u * TAU), tail: deg(-8) });
  pose.translate('neck', 0, 0, 0.025 * Math.sin(u * TAU * 2 + 1));
  const geometry = legGeometry(pose);
  const stride = wingsOpen ? 44 : 34;
  const stepHeight = wingsOpen ? 11 : 8;
  for (const side of SIDES) {
    const p = (u + (side === 'R' ? 0 : 0.5)) % 1;
    let forward = STANCE_FORWARD;
    let lift = 0;
    if (p < STANCE_SHARE) {
      forward += stride * (0.5 - p / STANCE_SHARE);
    } else {
      const s = (p - STANCE_SHARE) / (1 - STANCE_SHARE);
      forward += stride * (-0.5 + smooth(s));
      lift = stepHeight * Math.sin(Math.PI * s);
    }
    const lifted = lift / stepHeight;
    placeFoot(pose, side, pitch, geometry, { forward, up: -standingDrop(geometry) + lift }, deg(180) - deg(25) * lifted);
    applyToes(pose, side, deg(10) + deg(45) * lifted, -1);
    splayLeg(pose, side, deg(posture.stanceSplayDeg));
  }
  if (wingsOpen) {
    const sway = deg(3) * Math.sin(u * TAU * 2);
    applyWings(pose, { ...GLIDE_WING, shoulder: { lift: (GLIDE_WING.shoulder?.lift ?? 0) + sway }, fan: deg(10) });
  } else {
    applyFoldedWings(pose);
  }
}
function waveform(phase: number): number {
  // A slightly quicker downstroke than upstroke.
  return Math.cos(phase + 0.28 * Math.sin(phase));
}

/** Powered flight, one wingbeat per loop. The wave travels from the shoulder to the wing tip. */
export function flapPose(pose: Pose, u: number, context: EagleContext): void {
  const phase = u * TAU;
  const beat = (lag: number): number => waveform(phase - lag);
  const wing: WingShape = {
    shoulder: { lift: deg(-16) + deg(36) * beat(0), pitch: deg(8) * Math.sin(phase) },
    elbow: { lift: deg(24) * beat(0.8), sweep: deg(10) * (0.5 - 0.5 * beat(0.4)) },
    wrist: { lift: deg(30) * beat(1.6), sweep: deg(14) * (0.5 - 0.5 * beat(0.9)) },
    hand: { lift: deg(36) * beat(2.3), pitch: deg(-10) * Math.sin(phase - 1) },
    fan: deg(7) + deg(5) * beat(1.4),
    tipPitch: deg(8) * Math.sin(phase - 2.4),
  };
  applyWings(pose, wing);
  applyBody(pose, { pitch: deg(8) + deg(3) * Math.sin(phase), neck: deg(-6), head: deg(-4), tail: deg(-6) + deg(5) * Math.sin(phase - 0.6) });
  applyTrailingLegs(pose, deg(35));
  pose.height(context.standHeight + 0.04 * Math.sin(phase - 0.2));
}

/** Soaring on flat wings: nothing beats, the tips ripple and the body sways a little. */
export function glidePose(pose: Pose, u: number, context: EagleContext): void {
  const phase = u * TAU;
  const ripple = Math.sin(phase);
  const wing: WingShape = {
    shoulder: { lift: GLIDE_WING.shoulder?.lift ?? 0, pitch: deg(2) * ripple },
    elbow: { lift: (GLIDE_WING.elbow?.lift ?? 0) + deg(2) * Math.sin(phase - 0.5) },
    wrist: { lift: (GLIDE_WING.wrist?.lift ?? 0) + deg(3) * Math.sin(phase - 1) },
    hand: { lift: (GLIDE_WING.hand?.lift ?? 0) + deg(4) * Math.sin(phase - 1.5) },
    fan: deg(12) + deg(3) * Math.sin(phase * 2),
    tipPitch: deg(4) * Math.sin(phase - 2),
  };
  applyWings(pose, wing);
  applyBody(pose, { pitch: deg(3), roll: deg(2.5) * Math.sin(phase), neck: deg(-4), head: deg(-3), tail: deg(-3) * Math.sin(phase + 1), tailSide: deg(4) * Math.sin(phase) });
  applyTrailingLegs(pose, deg(40));
  pose.height(context.standHeight);
}

/** The stoop: wings swept back and closed, legs tucked, neck stretched. `amount` goes from 0 (gliding) to 1 (full dive). */
export function divePose(pose: Pose, amount: number, u: number, context: EagleContext): void {
  const glide = new Pose(context.rig);
  glidePose(glide, 0, context);
  const dive = new Pose(context.rig);
  const flutter = deg(1.5) * Math.sin(u * TAU * 6);
  applyWings(dive, {
    shoulder: { lift: deg(-48), sweep: deg(62) },
    elbow: { lift: deg(-10), sweep: deg(-60) },
    wrist: { lift: deg(-15), sweep: deg(72) },
    hand: { sweep: deg(10) + flutter },
    fan: deg(-4),
  });
  applyBody(dive, { pitch: deg(-4), neck: deg(8), head: deg(10), tail: deg(-14) });
  applyTrailingLegs(dive, deg(55));
  dive.height(context.standHeight);
  pose.merge(Pose.blend(glide, dive, amount));
}
