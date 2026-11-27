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
  /** The body at `renderTimeMs` (receiver clock), or undefined when no pose has arrived. Call with rising times. */
  sample(renderTimeMs: number): PoseView | undefined;
  /** Receiver time of the newest pose, or -Infinity. */
  readonly lastArrivalMs: number;
  /** Smoothed gap between two poses on the sender's clock, in ms (0 until two poses have arrived). */
  readonly intervalMs: number;
  /** Smoothed spread of the network delay, in ms. */
  readonly jitterMs: number;
  clear(): void;
}

interface Held {
  readonly pose: PoseSample;
}

const MAX_HELD = 32;
/** How far past the newest pose the body is moved on with its velocity. The push fades out, so the body eases to a stop. */
const MAX_EXTRAPOLATION_MS = 100;
/** The clock offset follows a faster delivery at once and a slower one slowly, so one late pose does not move the timeline. */
const OFFSET_FALL_RATE = 0.2;
const OFFSET_RISE_RATE = 0.01;
const JITTER_RATE = 0.1;
const INTERVAL_RATE = 0.1;
/** A step from the extrapolated place to the real one is spread over this time (time constant, ms). */
const CORRECTION_TIME_MS = 90;
/** A step larger than this (metres) is a teleport, not an error to smooth out. */
const MAX_CORRECTION_METRES = 2;
/** The curved path may stray this far (metres) from the straight line between two poses, else the line is used. */
const MAX_CURVE_DEVIATION_METRES = 0.6;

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

/** Cubic Hermite curve through two poses, using their velocities as slopes. `seconds` is the time between them. */
function hermite(a: PoseSample, b: PoseSample, t: number, seconds: number): Vec3 {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const h11 = t3 - t2;
  const axis = (p0: number, p1: number, v0: number, v1: number): number => h00 * p0 + h10 * seconds * v0 + h01 * p1 + h11 * seconds * v1;
  return {
    x: axis(a.position.x, b.position.x, a.velocity.x, b.velocity.x),
    y: axis(a.position.y, b.position.y, a.velocity.y, b.velocity.y),
    z: axis(a.position.z, b.position.z, a.velocity.z, b.velocity.z),
  };
}

/**
 * The recent poses of one remote player, and the drawn body between them.
 *
 * The sender's clock is only used to space poses. Each pose is placed on the receiver's clock by a smoothed
 * `arrivedAt - sentAt` offset that follows the fastest deliveries, so a pose delayed by the network does not move the
 * timeline and the picture never jerks when old poses leave the buffer. The caller asks for a time a little in the
 * past (the interpolation delay), so there are usually poses on both sides of it. Between two poses the path is a
 * curve that uses both velocities. Past the newest pose the body is carried on and eased to a stop, and when the next
 * pose arrives the gap to the real place is closed over a short time instead of in one frame.
 */
export function createPoseBuffer(): PoseBuffer {
  let held: Held[] = [];
  let newestSeq = -1;
  let offset: number | undefined;
  let jitter = 0;
  let interval = 0;
  let lastArrivalMs = -Infinity;
  // Smoothing of steps between the extrapolated and the real place.
  let correction: Vec3 = { x: 0, y: 0, z: 0 };
  let lastShown: Vec3 | undefined;
  let lastRenderTime: number | undefined;
  let lastExtrapolated = false;
  let lastRespawns = -1;

  const resetSmoothing = (): void => {
    correction = { x: 0, y: 0, z: 0 };
    lastShown = undefined;
    lastRenderTime = undefined;
    lastExtrapolated = false;
  };

  return {
    push(pose, arrivedAtMs) {
      if (pose.seq <= newestSeq) return;
      const previous = held[held.length - 1];
      if (previous !== undefined) {
        const gap = pose.sentAtMs - previous.pose.sentAtMs;
        if (gap > 0 && gap < 1000) interval = interval === 0 ? gap : interval + (gap - interval) * INTERVAL_RATE;
      }
      newestSeq = pose.seq;
      lastArrivalMs = arrivedAtMs;

      const delay = arrivedAtMs - pose.sentAtMs;
      if (offset === undefined) offset = delay;
      else {
        jitter += (Math.abs(delay - offset) - jitter) * JITTER_RATE;
        offset += (delay - offset) * (delay < offset ? OFFSET_FALL_RATE : OFFSET_RISE_RATE);
      }

      held.push({ pose });
      if (held.length > MAX_HELD) held = held.slice(held.length - MAX_HELD);
    },

    sample(renderTimeMs) {
      const first = held[0];
      if (first === undefined || offset === undefined) return undefined;
      const shift = offset;
      const at = (entry: Held): number => entry.pose.sentAtMs + shift;

      // The newest pose at or before the render time.
      let index = -1;
      for (let i = 0; i < held.length; i += 1) {
        const entry = held[i];
        if (entry !== undefined && at(entry) <= renderTimeMs) index = i;
        else break;
      }

      let raw: PoseView;
      let extrapolated = false;
      const earlier = index < 0 ? undefined : held[index];
      const later = index < 0 ? undefined : held[index + 1];

      if (earlier === undefined) {
        raw = viewOf(first.pose);
      } else if (later === undefined) {
        // No newer pose: carry the body on with its velocity, with less push as time passes, so it eases to a stop.
        const ms = Math.min(Math.max(renderTimeMs - at(earlier), 0), MAX_EXTRAPOLATION_MS);
        const seconds = (ms - (ms * ms) / (2 * MAX_EXTRAPOLATION_MS)) / 1000;
        const { position, velocity } = earlier.pose;
        raw = viewOf(earlier.pose, { x: position.x + velocity.x * seconds, y: position.y + velocity.y * seconds, z: position.z + velocity.z * seconds });
        extrapolated = true;
      } else if (earlier.pose.respawns !== later.pose.respawns) {
        // A jump to a new place (a respawn) is never drawn as a slide: hold the earlier pose until the later one is due.
        raw = viewOf(earlier.pose);
      } else {
        const spanMs = at(later) - at(earlier);
        const t = spanMs <= 0 ? 1 : Math.min(1, Math.max(0, (renderTimeMs - at(earlier)) / spanMs));
        const a = earlier.pose;
        const b = later.pose;
        const line: Vec3 = { x: lerp(a.position.x, b.position.x, t), y: lerp(a.position.y, b.position.y, t), z: lerp(a.position.z, b.position.z, t) };
        const curve = spanMs <= 0 ? line : hermite(a, b, t, spanMs / 1000);
        const stray = Math.hypot(curve.x - line.x, curve.y - line.y, curve.z - line.z);
        raw = {
          position: stray > MAX_CURVE_DEVIATION_METRES ? line : curve,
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
      }

      // A new place after a respawn is a jump on purpose; start the smoothing again.
      if (raw.respawns !== lastRespawns) {
        lastRespawns = raw.respawns;
        resetSmoothing();
      }

      // The body was drawn at an extrapolated place and a real pose has arrived: keep the old picture and close the gap over time.
      if (lastExtrapolated && !extrapolated && lastShown !== undefined) {
        const gap = { x: lastShown.x - raw.position.x, y: lastShown.y - raw.position.y, z: lastShown.z - raw.position.z };
        if (Math.hypot(gap.x, gap.y, gap.z) <= MAX_CORRECTION_METRES) correction = gap;
      }
      const elapsed = lastRenderTime === undefined ? 0 : Math.max(0, renderTimeMs - lastRenderTime);
      const keep = Math.exp(-elapsed / CORRECTION_TIME_MS);
      correction = { x: correction.x * keep, y: correction.y * keep, z: correction.z * keep };
      const position: Vec3 = { x: raw.position.x + correction.x, y: raw.position.y + correction.y, z: raw.position.z + correction.z };

      lastShown = position;
      lastRenderTime = renderTimeMs;
      lastExtrapolated = extrapolated;
      return { ...raw, position };
    },

    get lastArrivalMs() {
      return lastArrivalMs;
    },

    get intervalMs() {
      return interval;
    },

    get jitterMs() {
      return jitter;
    },

    clear() {
      held = [];
      newestSeq = -1;
      offset = undefined;
      jitter = 0;
      interval = 0;
      lastArrivalMs = -Infinity;
      lastRespawns = -1;
      resetSmoothing();
    },
  };
}
