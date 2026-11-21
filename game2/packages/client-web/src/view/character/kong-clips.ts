import { AnimationClip, AnimationMixer, Group, LoopOnce, Quaternion, QuaternionKeyframeTrack, Vector3, VectorKeyframeTrack } from 'three';
import type { KeyframeTrack, Object3D } from 'three';

/**
 * Turns Kong's Mixamo clips (made on his own skeleton) into clips the game can play: the whole body stays on the
 * spot, so the simulation moves and turns the actor. Every clip moves the whole body through the `Armature` node.
 */

const ARMATURE = 'Armature';
const POSITION = `${ARMATURE}.position`;
const QUATERNION = `${ARMATURE}.quaternion`;
const LEFT_THIGH = 'leg_left_thigh';
const RIGHT_THIGH = 'leg_right_thigh';

/** The airborne part of the leap clip, in its own seconds. */
export interface AirWindow {
  readonly takeoff: number;
  readonly touchdown: number;
}

/** Copies the skeleton under `template` (no meshes), at rest, under a new root, so clips can be sampled on it. */
export function skeletonOf(template: Object3D): Object3D {
  const armature = template.getObjectByName(ARMATURE);
  if (armature === undefined) throw new Error(`the Kong model has no ${ARMATURE} node`);
  const root = new Group();
  root.add(armature.clone(true));
  root.updateMatrixWorld(true);
  return root;
}

/** Keeps the body's up-and-down motion but not its slide: the `Armature` position stays over the origin. */
export function inPlace(clip: AnimationClip, name: string): AnimationClip {
  const tracks = clip.tracks.map((track) => {
    const copy = track.clone();
    if (track.name !== POSITION) return copy;
    for (let k = 0; k < copy.times.length; k += 1) {
      copy.values[k * 3] = 0;
      copy.values[k * 3 + 2] = 0;
    }
    return copy;
  });
  return new AnimationClip(name, clip.duration, tracks);
}

/** Forward distance the clip's body travels per second, in model units (the walk and run step forward along +Z). */
export function travelSpeed(clip: AnimationClip): number {
  const track = clip.tracks.find((candidate) => candidate.name === POSITION);
  if (track === undefined || track.times.length < 2 || clip.duration <= 0) return 0;
  const last = track.times.length - 1;
  return Math.abs((track.values[last * 3 + 2] ?? 0) - (track.values[2] ?? 0)) / clip.duration;
}

/** Times at which to sample a clip: the frames of its densest track. */
function frameTimes(clip: AnimationClip): Float32Array {
  const frames = Math.max(2, ...clip.tracks.map((track) => track.times.length));
  return Float32Array.from({ length: frames }, (_, i) => (clip.duration * i) / (frames - 1));
}

/** Plays `clip` on a fresh copy of `skeleton` and calls `visit` at every frame, with the copy posed. */
function sample(skeleton: Object3D, clip: AnimationClip, visit: (pose: Object3D, frame: number) => void): Float32Array {
  const pose = skeleton.clone(true);
  const mixer = new AnimationMixer(pose);
  const action = mixer.clipAction(clip);
  // Played once and held, so that sampling the last frame does not wrap round to the first.
  action.setLoop(LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();
  const times = frameTimes(clip);
  times.forEach((time, frame) => {
    mixer.setTime(time);
    pose.updateMatrixWorld(true);
    visit(pose, frame);
  });
  mixer.stopAllAction();
  mixer.uncacheRoot(pose);
  return times;
}

/** The horizontal line from the right thigh to the left one: it turns with the body. */
function hipLine(pose: Object3D): Vector3 {
  const left = pose.getObjectByName(LEFT_THIGH);
  const right = pose.getObjectByName(RIGHT_THIGH);
  if (left === undefined || right === undefined) throw new Error('the Kong skeleton has no thighs');
  const line = left.getWorldPosition(new Vector3()).sub(right.getWorldPosition(new Vector3()));
  line.y = 0;
  return line.normalize();
}

/** Takes the turn of the whole body out of a turning clip: the legs step and the body twists, but it ends facing as it began. */
export function withoutTurn(clip: AnimationClip, skeleton: Object3D, name: string): AnimationClip {
  const rest = hipLine(skeleton);
  const values: number[] = [];
  const unturn = new Quaternion();
  const times = sample(skeleton, clip, (pose) => {
    const armature = pose.getObjectByName(ARMATURE);
    if (armature === undefined) throw new Error(`no ${ARMATURE} node`);
    unturn.setFromUnitVectors(hipLine(pose), rest);
    // The Armature hangs from the root, so a turn about the world's up axis is put in front of its own rotation.
    values.push(...unturn.clone().multiply(armature.quaternion).toArray());
  });
  const tracks = clip.tracks.filter((track) => track.name !== QUATERNION).map((track) => track.clone());
  tracks.push(new QuaternionKeyframeTrack(QUATERNION, times, values));
  return new AnimationClip(name, clip.duration, tracks);
}

const TOES: readonly string[] = ['leg_left_toes', 'leg_right_toes'];
const lowestToe = (pose: Object3D): number => Math.min(...TOES.map((name) => pose.getObjectByName(name)?.getWorldPosition(new Vector3()).y ?? 0));

/**
 * Takes the leap's height out of the air part of a jump clip: inside `air` the body is lowered so that the lowest toe
 * stays where it was at take-off. The legs still tuck and stretch; the simulation lifts the actor.
 */
export function withoutLift(clip: AnimationClip, skeleton: Object3D, name: string, air: AirWindow): AnimationClip {
  const heights: number[] = [];
  const armatureY: number[] = [];
  const times = sample(skeleton, clip, (pose) => {
    heights.push(lowestToe(pose));
    armatureY.push(pose.getObjectByName(ARMATURE)?.position.y ?? 0);
  });
  const ground = heights[times.findIndex((time) => time >= air.takeoff)] ?? 0;
  const values: number[] = [];
  times.forEach((time, frame) => {
    const lift = time > air.takeoff && time < air.touchdown ? (heights[frame] ?? ground) - ground : 0;
    values.push(0, (armatureY[frame] ?? 0) - lift, 0);
  });
  const tracks = clip.tracks.filter((track) => track.name !== POSITION).map((track) => track.clone());
  tracks.push(new VectorKeyframeTrack(POSITION, times, values));
  return new AnimationClip(name, clip.duration, tracks);
}

/** The bone on the other side of the body: `arm_left_elbow` and `arm_right_elbow`. A bone on the middle line is its own. */
export const mirrorName = (name: string): string => name.replace(/left|right/g, (side) => (side === 'left' ? 'right' : 'left'));

/** The same world rotation seen in the mirror of the body's middle plane (x = 0). */
const mirrored = (q: Quaternion): Quaternion => q.set(q.x, -q.y, -q.z, q.w);

/**
 * The clip with left and right swapped (a right turn becomes a left turn). Each bone gets the mirrored world rotation
 * change from rest of its partner on the other side, so the bones' own axes do not need to be symmetric.
 */
export function mirrorClip(clip: AnimationClip, skeleton: Object3D, name: string): AnimationClip {
  const animated = [...new Set(clip.tracks.filter((track) => track.name.endsWith('.quaternion')).map((track) => track.name.slice(0, -'.quaternion'.length)))];
  // Nodes parents first. A name can appear more than once (the FBX nests copies of shared bones): the first is the one clips drive.
  const order: Object3D[] = [];
  skeleton.traverse((node) => {
    if (node !== skeleton) order.push(node);
  });
  const firstByName = new Map<string, number>();
  order.forEach((node, index) => {
    if (!firstByName.has(node.name)) firstByName.set(node.name, index);
  });
  const restWorld = order.map((node) => node.getWorldQuaternion(new Quaternion()));
  const indexOf = new Map(order.map((node, index) => [node, index]));
  const parents = order.map((node) => (node.parent === null ? -1 : (indexOf.get(node.parent) ?? -1)));
  const tracks = new Map<string, number[]>(animated.map((bone) => [bone, []]));
  const positions: number[] = [];
  const world: Quaternion[] = order.map(() => new Quaternion());
  const target: Quaternion[] = order.map(() => new Quaternion());
  const times = sample(skeleton, clip, (pose) => {
    const posed: Object3D[] = [];
    pose.traverse((node) => {
      if (node !== pose) posed.push(node);
    });
    posed.forEach((node, index) => node.getWorldQuaternion(world[index] ?? new Quaternion()));
    order.forEach((node, index) => {
      const parentIndex = parents[index] ?? -1;
      const parentWorld = parentIndex < 0 ? new Quaternion() : (target[parentIndex] ?? new Quaternion());
      if (!tracks.has(node.name)) {
        // Not animated: it follows its parent with its rest rotation, as it will when the clip plays.
        target[index] = parentWorld.clone().multiply(node.quaternion);
        return;
      }
      const partner = firstByName.get(mirrorName(node.name)) ?? index;
      const change = (world[partner] ?? new Quaternion()).clone().multiply((restWorld[partner] ?? new Quaternion()).clone().invert());
      target[index] = mirrored(change).multiply(restWorld[index] ?? new Quaternion());
    });
    order.forEach((node, index) => {
      if (firstByName.get(node.name) !== index || !tracks.has(node.name)) return;
      const parentIndex = parents[index] ?? -1;
      const parentWorld = parentIndex < 0 ? new Quaternion() : (target[parentIndex] ?? new Quaternion());
      tracks.get(node.name)?.push(...parentWorld.clone().invert().multiply(target[index] ?? new Quaternion()).toArray());
    });
    const armature = pose.getObjectByName(ARMATURE);
    if (armature !== undefined) positions.push(-armature.position.x, armature.position.y, armature.position.z);
  });
  const out: KeyframeTrack[] = [...tracks].map(([bone, values]) => new QuaternionKeyframeTrack(`${bone}.quaternion`, times, values));
  if (clip.tracks.some((track) => track.name === POSITION)) out.push(new VectorKeyframeTrack(POSITION, times, positions));
  return new AnimationClip(name, clip.duration, out);
}
