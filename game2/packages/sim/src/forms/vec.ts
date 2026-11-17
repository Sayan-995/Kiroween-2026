import type { Vec3 } from '@game2/contracts';

/** Small vector helpers for the flight maths. Plain objects, no allocation limits: a handful per step. */
export const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a: Vec3, k: number): Vec3 => vec(a.x * k, a.y * k, a.z * k);
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z);

export function normalize(a: Vec3, fallback: Vec3 = vec(0, 0, -1)): Vec3 {
  const l = length(a);
  return l < 1e-9 ? fallback : scale(a, 1 / l);
}

export function clampLength(a: Vec3, max: number): Vec3 {
  const l = length(a);
  return l <= max || l < 1e-9 ? a : scale(a, max / l);
}

/** Direction for a heading and an aim angle. Yaw 0 looks along -Z, positive pitch looks up. */
export function directionOf(yaw: number, pitch: number): Vec3 {
  const cosPitch = Math.cos(pitch);
  return vec(-Math.sin(yaw) * cosPitch, Math.sin(pitch), -Math.cos(yaw) * cosPitch);
}

export const yawOf = (d: Vec3): number => Math.atan2(-d.x, -d.z);
export const pitchOf = (d: Vec3): number => Math.asin(Math.max(-1, Math.min(1, d.y)));

/** Turns unit direction `from` toward unit direction `to` by at most `maxAngle` radians. */
export function rotateToward(from: Vec3, to: Vec3, maxAngle: number): Vec3 {
  const cos = Math.max(-1, Math.min(1, dot(from, to)));
  const angle = Math.acos(cos);
  if (angle <= maxAngle || angle < 1e-9) return to;
  // Opposite directions have no unique turning plane: turn about the up axis.
  const sin = Math.sin(angle);
  if (sin < 1e-6) return normalize(add(from, vec(-from.z * 0.001, 0, from.x * 0.001)));
  const a = Math.sin(angle - maxAngle) / sin;
  const b = Math.sin(maxAngle) / sin;
  return normalize(add(scale(from, a), scale(to, b)));
}

export const smoothstep = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, x));
