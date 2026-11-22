import type { FormId, PoseSample, Vec3 } from '@game2/contracts';

/** What a remote player's body looks like at one moment, as drawn. */
export interface PoseView {
  readonly position: Vec3;
  readonly velocity: Vec3;
  readonly yaw: number;
  readonly pitch: number;
  readonly grounded: boolean;
  readonly firing: boolean;
  readonly reloading: boolean;
  readonly respawns: number;
  readonly form: FormId;
  readonly motion: string;
}

export interface PoseBuffer {
  /** Adds a pose. A pose that is not newer than the newest one held is dropped. `arrivedAtMs` is the receiver's clock. */
  push(pose: PoseSample, arrivedAtMs: number): void;
  /** The body at `renderTimeMs` (receiver clock), or undefined when no pose has arrived. */
  sample(renderTimeMs: number): PoseView | undefined;
  /** Receiver time of the newest pose, or -Infinity. */
  readonly lastArrivalMs: number;
  clear(): void;
}

interface Held {
  readonly pose: PoseSample;
  readonly arrivedAtMs: number;
}

const MAX_HELD = 32;
/** How far past the newest pose the body is moved on with its velocity before it is held still. */
const MAX_EXTRAPOLATION_MS = 100;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function lerpAngle(a: number, b: number, t: number): number {
  let delta = (b - a) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return a + delta * t;
}

function viewOf(pose: PoseSample, position: Vec3 = pose.position): PoseView {
  return {
    position,
    velocity: pose.velocity,
    yaw: pose.yaw,
    pitch: pose.pitch,
    grounded: pose.grounded,
    firing: pose.firing,
    reloading: pose.reloading,
    respawns: pose.respawns,
    form: pose.form,
    motion: pose.motion,
  };
}

/**
 * The recent poses of one remote player, and the drawn body between them.
 *
 * The sender's clock is only used to space poses. Each pose is placed on the receiver's clock by the smallest
 * difference `arrivedAt - sentAt` seen among the held poses, so a pose that was delayed by the network does not
 * jerk the picture. The caller asks for a time a little in the past (the interpolation delay), so there are
 * usually poses on both sides of it.
 */
export function createPoseBuffer(): PoseBuffer {
  let held: Held[] = [];
  let newestSeq = -1;

  const offset = (): number => {
    let smallest = Infinity;
    for (const entry of held) smallest = Math.min(smallest, entry.arrivedAtMs - entry.pose.sentAtMs);
    return smallest;
  };

  return {
    push(pose, arrivedAtMs) {
      if (pose.seq <= newestSeq) return;
      newestSeq = pose.seq;
      held.push({ pose, arrivedAtMs });
      if (held.length > MAX_HELD) held = held.slice(held.length - MAX_HELD);
    },

    sample(renderTimeMs) {
      const first = held[0];
      if (first === undefined) return undefined;
      const shift = offset();
      const at = (entry: Held): number => entry.pose.sentAtMs + shift;

      // The newest pose at or before the render time.
      let index = -1;
      for (let i = 0; i < held.length; i += 1) {
        const entry = held[i];
        if (entry !== undefined && at(entry) <= renderTimeMs) index = i;
        else break;
      }
      if (index < 0) return viewOf(first.pose);

      const earlier = held[index];
      if (earlier === undefined) return viewOf(first.pose);
      const later = held[index + 1];

      if (later === undefined) {
        const seconds = Math.min(renderTimeMs - at(earlier), MAX_EXTRAPOLATION_MS) / 1000;
        const { position, velocity } = earlier.pose;
        return viewOf(earlier.pose, { x: position.x + velocity.x * seconds, y: position.y + velocity.y * seconds, z: position.z + velocity.z * seconds });
      }

      // A jump to a new place (a respawn) is never drawn as a slide: hold the earlier pose until the later one is due.
      if (earlier.pose.respawns !== later.pose.respawns) return viewOf(earlier.pose);

      const span = at(later) - at(earlier);
      const t = span <= 0 ? 1 : Math.min(1, Math.max(0, (renderTimeMs - at(earlier)) / span));
      const a = earlier.pose;
      const b = later.pose;
      return {
        position: { x: lerp(a.position.x, b.position.x, t), y: lerp(a.position.y, b.position.y, t), z: lerp(a.position.z, b.position.z, t) },
        velocity: { x: lerp(a.velocity.x, b.velocity.x, t), y: lerp(a.velocity.y, b.velocity.y, t), z: lerp(a.velocity.z, b.velocity.z, t) },
        yaw: lerpAngle(a.yaw, b.yaw, t),
        pitch: lerp(a.pitch, b.pitch, t),
        grounded: a.grounded,
        firing: a.firing,
        reloading: a.reloading,
        respawns: a.respawns,
        // Form and motion are not blended: the later pose takes over once the drawn time passes the middle.
        form: t < 0.5 ? a.form : b.form,
        motion: t < 0.5 ? a.motion : b.motion,
      };
    },

    get lastArrivalMs() {
      return held.length === 0 ? -Infinity : (held[held.length - 1]?.arrivedAtMs ?? -Infinity);
    },

    clear() {
      held = [];
      newestSeq = -1;
    },
  };
}
