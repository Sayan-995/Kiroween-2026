import { AnimationClip, type KeyframeTrack, QuaternionKeyframeTrack, VectorKeyframeTrack } from 'three';
import { Pose } from '../rig/pose';
import type { CreatureRig, SolvedPose } from '../rig/rig';

export interface PoseFrame {
  /** Position in the clip, 0 at the first frame and 1 at the last. */
  readonly u: number;
  /** Seconds since the start of the clip. */
  readonly t: number;
}

export interface GroundSpec {
  /** Bones that must not go below the ground. The lowest of them rests on it in every frame. */
  readonly roles: readonly string[];
  /** Extra height in metres, for the thickness of what the bones stand for (a toe pad, a claw). */
  readonly clearanceMetres: number;
  /** Frames where the creature is in the air can opt out. Without it every frame is grounded. */
  readonly when?: (frame: PoseFrame) => boolean;
}

export interface PoseClipSpec {
  readonly name: string;
  readonly duration: number;
  /** Poses per second that are baked into keyframes. The mixer interpolates between them. */
  readonly fps: number;
  /** A looping clip must give the same pose at u = 0 and u = 1: the last keyframe is copied from the first. */
  readonly loop: boolean;
  /** Writes the pose of the creature at one moment. It must depend only on the frame, so clips are deterministic. */
  readonly pose: (pose: Pose, frame: PoseFrame) => void;
  readonly ground?: GroundSpec;
}

/** Bakes a pose function into an animation clip by sampling it, so playing it costs the same as any imported clip. */
export function buildPoseClip(rig: CreatureRig, spec: PoseClipSpec): AnimationClip {
  const frames = Math.max(2, Math.round(spec.duration * spec.fps));
  const times: number[] = [];
  const solvedFrames: SolvedPose[] = [];
  for (let k = 0; k <= frames; k++) {
    const source = spec.loop && k === frames ? 0 : k;
    const frame: PoseFrame = { u: source / frames, t: (source / frames) * spec.duration };
    const solved = solveFrame(rig, spec, frame);
    times.push((k / frames) * spec.duration);
    solvedFrames.push(solved);
  }

  const tracks: KeyframeTrack[] = [];
  const centerNode = rig.center.node;
  const roleCount = solvedFrames[0]?.length ?? 0;
  for (let index = 0; index < roleCount; index++) {
    const first = solvedFrames[0]?.[index];
    if (!first) continue;
    const quaternions: number[] = [];
    const positions: number[] = [];
    for (const solved of solvedFrames) {
      const entry = solved[index];
      if (!entry) continue;
      quaternions.push(entry.quaternion.x, entry.quaternion.y, entry.quaternion.z, entry.quaternion.w);
      positions.push(entry.position.x, entry.position.y, entry.position.z);
    }
    tracks.push(new QuaternionKeyframeTrack(`${first.bone.node.name}.quaternion`, times, quaternions));
    if (first.bone.node === centerNode) tracks.push(new VectorKeyframeTrack(`${first.bone.node.name}.position`, times, positions));
  }
  return new AnimationClip(spec.name, spec.duration, tracks);
}

function solveFrame(rig: CreatureRig, spec: PoseClipSpec, frame: PoseFrame): SolvedPose {
  const pose = new Pose(rig);
  spec.pose(pose, frame);
  const ground = spec.ground;
  if (!ground || (ground.when && !ground.when(frame))) return rig.solve(pose);
  return rig.solve(pose, groundLiftUnits(rig, pose, ground));
}

function groundLiftUnits(rig: CreatureRig, pose: Pose, ground: GroundSpec): number {
  const lowest = rig.lowestPoint(rig.solve(pose), ground.roles);
  return -lowest + ground.clearanceMetres * rig.spec.unitsPerMetre;
}

/** Height of the centre bone, in metres, at which the pose stands on the ground. */
export function groundedHeight(rig: CreatureRig, pose: Pose, ground: GroundSpec): number {
  const lift = groundLiftUnits(rig, pose, ground);
  const height = pose.rootHeight ?? rig.restHeightMetres;
  return height + lift / rig.spec.unitsPerMetre;
}
