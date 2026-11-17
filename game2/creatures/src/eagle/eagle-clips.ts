import type { AnimationClip } from 'three';
import { buildPoseClip, type GroundSpec, groundedHeight, type PoseClipSpec } from '../clip/pose-clip';
import { Pose } from '../rig/pose';
import type { CreatureRig } from '../rig/rig';
import { SIDES } from '../rig/rig-spec';
import { applyLeg, applyToes, applyWings, deg, type LegAngles, type WingShape } from './eagle-parts';
import type { EaglePosture } from './eagle-posture';
import { type EagleContext, divePose, flapPose, glidePose, standPose, walkPose } from './eagle-poses';

export const EAGLE_CLIP_NAMES = ['stand', 'walk', 'run', 'takeoff', 'flap', 'glide', 'dive', 'land'] as const;
export type EagleClipName = (typeof EAGLE_CLIP_NAMES)[number];

/** Clips that play once and then hold or hand over to another clip. The rest loop. */
export const EAGLE_ONE_SHOT_CLIPS: readonly EagleClipName[] = ['takeoff', 'dive', 'land'];

export const EAGLE_CLIP_SECONDS: Readonly<Record<EagleClipName, number>> = {
  stand: 4,
  walk: 1,
  run: 0.7,
  takeoff: 1.2,
  flap: 0.8,
  glide: 3,
  dive: 0.9,
  land: 1.6,
};

const FEET_ROLES: readonly string[] = SIDES.flatMap((side) =>
  ['toe0c', 'toe1c', 'toe2c', 'toe3c', 'toe0a', 'toe1a', 'toe2a', 'toe3a'].map((name) => `${name}.${side}`),
);

const GROUND: GroundSpec = { roles: FEET_ROLES, clearanceMetres: 0.012 };

const FPS = 30;
/** Distance from the head bone to the top of the head. */
const HEAD_RADIUS_METRES = 0.07;

interface Key {
  readonly at: number;
  readonly pose: Pose;
}

const smooth = (x: number): number => x * x * (3 - 2 * x);

/** Interpolates between key poses laid out along u, easing each step. */
function sequence(keys: readonly Key[], u: number): Pose {
  const first = keys[0];
  const last = keys[keys.length - 1];
  if (!first || !last) throw new Error('A sequence needs key poses.');
  if (u <= first.at) return first.pose;
  if (u >= last.at) return last.pose;
  for (let i = 1; i < keys.length; i++) {
    const to = keys[i];
    const from = keys[i - 1];
    if (to && from && u <= to.at) return Pose.blend(from.pose, to.pose, smooth((u - from.at) / (to.at - from.at)));
  }
  return last.pose;
}

function made(rig: CreatureRig, fill: (pose: Pose) => void): Pose {
  const pose = new Pose(rig);
  fill(pose);
  return pose;
}

const RAISED_WING: WingShape = {
  shoulder: { lift: deg(18) },
  elbow: { lift: deg(10) },
  wrist: { lift: deg(10), sweep: deg(-6) },
  hand: { lift: deg(14) },
  fan: deg(10),
};

const DOWNSTROKE_WING: WingShape = {
  shoulder: { lift: deg(-62) },
  elbow: { lift: deg(-14) },
  wrist: { lift: deg(-26) },
  hand: { lift: deg(-34) },
  fan: deg(6),
};

function legs(pose: Pose, body: number, angles: LegAngles, toeCurl: number, direction: 1 | -1): void {
  for (const side of SIDES) {
    applyLeg(pose, side, body, angles);
    applyToes(pose, side, toeCurl, direction);
  }
}

function takeoffKeys(context: EagleContext): readonly Key[] {
  const stand = made(context.rig, (p) => standPose(p, 0, context.posture));
  stand.height(context.standHeight);
  const crouch = made(context.rig, (p) => {
    p.pitch('pelvis', deg(24));
    p.pitch('neck', deg(-10));
    p.pitch('head', deg(-8));
    p.pitch('tail', deg(-6));
    legs(p, deg(24), { thigh: deg(70), shin: deg(95), tarsus: deg(75), foot: deg(180) }, deg(20), -1);
    applyWings(p, RAISED_WING);
    p.height(context.standHeight * 0.8);
  });
  const push = made(context.rig, (p) => {
    p.pitch('pelvis', deg(32));
    p.pitch('neck', deg(-14));
    p.pitch('head', deg(-6));
    legs(p, deg(32), { thigh: deg(50), shin: deg(60), tarsus: deg(80), foot: deg(160) }, deg(-8), -1);
    applyWings(p, DOWNSTROKE_WING);
    p.height(context.standHeight + 0.22);
  });
  const tuck = made(context.rig, (p) => {
    p.pitch('pelvis', deg(16));
    p.pitch('neck', deg(-8));
    p.pitch('head', deg(-5));
    for (const side of SIDES) applyToes(p, side, deg(35), 1);
    applyWings(p, RAISED_WING);
    p.height(context.standHeight + 0.1);
  });
  const flap = made(context.rig, (p) => flapPose(p, 0, context));
  return [
    { at: 0, pose: stand },
    { at: 0.2, pose: crouch },
    { at: 0.42, pose: crouch },
    { at: 0.62, pose: push },
    { at: 0.82, pose: tuck },
    { at: 1, pose: flap },
  ];
}

function landKeys(context: EagleContext, touchdownHeight: number): readonly Key[] {
  const glide = made(context.rig, (p) => glidePose(p, 0, context));
  const flare = made(context.rig, (p) => {
    p.pitch('pelvis', deg(40));
    p.pitch('neck', deg(-30));
    p.pitch('head', deg(-10));
    p.pitch('tail', deg(-34));
    legs(p, deg(40), { thigh: deg(30), shin: deg(60), tarsus: deg(90), foot: deg(130) }, deg(-10), -1);
    applyWings(p, { ...RAISED_WING, shoulder: { lift: deg(10), pitch: deg(20) }, fan: deg(16) });
    p.height(context.standHeight + 0.05);
  });
  const brake = made(context.rig, (p) => {
    p.pitch('pelvis', deg(52));
    p.pitch('neck', deg(-36));
    p.pitch('head', deg(-12));
    p.pitch('tail', deg(-30));
    legs(p, deg(52), { thigh: deg(70), shin: deg(80), tarsus: deg(80), foot: deg(160) }, deg(-12), -1);
    applyWings(p, { ...DOWNSTROKE_WING, shoulder: { lift: deg(-40), sweep: deg(-14), pitch: deg(18) }, fan: deg(16) });
    p.height(context.standHeight + 0.02);
  });
  const touch = made(context.rig, (p) => {
    standPose(p, 0, context.posture);
    p.merge(made(context.rig, (q) => applyWings(q, { ...RAISED_WING, shoulder: { lift: deg(-4) }, fan: deg(12) })));
    p.height(touchdownHeight);
  });
  const settled = made(context.rig, (p) => standPose(p, 0, context.posture));
  settled.height(touchdownHeight);
  return [
    { at: 0, pose: glide },
    { at: 0.28, pose: flare },
    { at: 0.5, pose: brake },
    { at: 0.68, pose: touch },
    { at: 1, pose: settled },
  ];
}

/** Height of the pelvis above the ground, in metres, when the eagle stands. Flight poses keep the pelvis at this height. */
export function measureEagleStandHeight(rig: CreatureRig, posture: EaglePosture): number {
  return groundedHeight(rig, made(rig, (p) => standPose(p, 0, posture)), GROUND);
}

/**
 * Height of the top of the standing eagle's head above the ground, in metres: the highest head bone plus the size of the head.
 * Measured from the skeleton, which is cheap and does not depend on stray vertices.
 */
export function measureEaglePerchedHeight(rig: CreatureRig, posture: EaglePosture): number {
  const pose = made(rig, (p) => standPose(p, 0, posture));
  const lift = -rig.lowestPoint(rig.solve(pose), FEET_ROLES) + GROUND.clearanceMetres * rig.spec.unitsPerMetre;
  const top = rig.highestPoint(rig.solve(pose, lift), ['head', 'beak', 'neck']);
  return top / rig.spec.unitsPerMetre + HEAD_RADIUS_METRES;
}
/** Bakes the six eagle animations (plus a standing pose for the idle moments between them) from poses. No files are read. */
export function buildEagleClips(rig: CreatureRig, posture: EaglePosture): Readonly<Record<EagleClipName, AnimationClip>> {
  const standHeight = measureEagleStandHeight(rig, posture);
  const context: EagleContext = { rig, posture, standHeight };
  const takeoff = takeoffKeys(context);
  const land = landKeys(context, standHeight);

  const clip = (name: EagleClipName, loop: boolean, pose: PoseClipSpec['pose'], ground?: GroundSpec): AnimationClip =>
    buildPoseClip(rig, { name, loop, fps: FPS, duration: EAGLE_CLIP_SECONDS[name], pose, ...(ground ? { ground } : {}) });

  return {
    stand: clip('stand', true, (pose, { u }) => standPose(pose, u, posture), GROUND),
    walk: clip('walk', true, (pose, { u }) => walkPose(pose, u, posture), GROUND),
    run: clip('run', true, (pose, { u }) => walkPose(pose, u, posture, true), GROUND),
    takeoff: clip('takeoff', false, (pose, { u }) => pose.merge(sequence(takeoff, u))),
    flap: clip('flap', true, (pose, { u }) => flapPose(pose, u, context)),
    glide: clip('glide', true, (pose, { u }) => glidePose(pose, u, context)),
    dive: clip('dive', false, (pose, { u }) => divePose(pose, smooth(Math.min(1, u / 0.45)), u, context)),
    land: clip('land', false, (pose, { u }) => pose.merge(sequence(land, u)), { ...GROUND, when: ({ u }) => u >= 0.68 }),
  };
}
