import type { ActorId, HitPart, Vec3 } from '@game2/contracts';

/** Hit volumes of a standing character, measured from the feet in metres. */
export interface ActorHitbox {
  /** Radius of the body capsule. */
  readonly bodyRadius: number;
  /** Height of the lower end of the body capsule's axis. */
  readonly bodyBottom: number;
  /** Height of the upper end of the body capsule's axis. */
  readonly bodyTop: number;
  readonly headCenter: number;
  readonly headRadius: number;
}

export const DEFAULT_ACTOR_HITBOX: ActorHitbox = Object.freeze({
  bodyRadius: 0.3,
  bodyBottom: 0.3,
  bodyTop: 1.3,
  headCenter: 1.62,
  headRadius: 0.17,
});

/** Height that DEFAULT_ACTOR_HITBOX is measured for. Other heights scale the hitbox in proportion. */
export const REFERENCE_ACTOR_HEIGHT = 1.8;

export interface HitTarget {
  readonly id: ActorId;
  /** Position of the feet. */
  readonly position: Vec3;
  readonly alive: boolean;
  /** Standing height in metres. */
  readonly height: number;
  /** Hit volumes of this target's form. Without it the hitbox argument of findActorHit is used. */
  readonly hitbox?: ActorHitbox;
}

export interface ActorHit {
  readonly id: ActorId;
  readonly part: HitPart;
  readonly distance: number;
  readonly point: Vec3;
}

/** Distance along a ray (unit direction) to a sphere, or null. A ray that starts inside reports 0. */
function raySphere(o: Vec3, d: Vec3, cx: number, cy: number, cz: number, r: number): number | null {
  const ox = o.x - cx;
  const oy = o.y - cy;
  const oz = o.z - cz;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c > 0 && b > 0) return null;
  const disc = b * b - c;
  if (disc < 0) return null;
  return Math.max(0, -b - Math.sqrt(disc));
}

/** Distance along a ray (unit direction) to a vertical capsule whose axis runs from y0 to y1, or null. */
function rayVerticalCapsule(o: Vec3, d: Vec3, cx: number, cz: number, y0: number, y1: number, r: number): number | null {
  let best: number | null = null;
  const consider = (t: number | null): void => {
    if (t !== null && (best === null || t < best)) best = t;
  };
  const ox = o.x - cx;
  const oz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-9) {
    const b = ox * d.x + oz * d.z;
    const c = ox * ox + oz * oz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const root = Math.sqrt(disc);
      for (const t of [(-b - root) / a, (-b + root) / a]) {
        if (t < 0) continue;
        const y = o.y + d.y * t;
        if (y >= y0 && y <= y1) {
          consider(t);
          break;
        }
      }
    }
  }
  consider(raySphere(o, d, cx, y0, cz, r));
  consider(raySphere(o, d, cx, y1, cz, r));
  return best;
}

/**
 * Finds the nearest living target a ray hits within `maxDistance`. `direction` must have length 1.
 * The head sphere is checked first and wins when the ray enters it before it enters the body.
 */
export function findActorHit(
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
  targets: readonly HitTarget[],
  hitbox: ActorHitbox = DEFAULT_ACTOR_HITBOX,
): ActorHit | null {
  let best: ActorHit | null = null;
  for (const target of targets) {
    if (!target.alive) continue;
    const { x, y, z } = target.position;
    const k = target.height / REFERENCE_ACTOR_HEIGHT;
    const volumes = target.hitbox ?? hitbox;
    const head = raySphere(origin, direction, x, y + volumes.headCenter * k, z, volumes.headRadius * k);
    const body = rayVerticalCapsule(origin, direction, x, z, y + volumes.bodyBottom * k, y + volumes.bodyTop * k, volumes.bodyRadius * k);
    let distance: number | null = null;
    let part: HitPart = 'body';
    if (head !== null && (body === null || head <= body + volumes.headRadius)) {
      distance = head;
      part = 'head';
    } else if (body !== null) {
      distance = body;
    }
    if (distance === null || distance > maxDistance) continue;
    if (best !== null && best.distance <= distance) continue;
    best = {
      id: target.id,
      part,
      distance,
      point: { x: origin.x + direction.x * distance, y: origin.y + direction.y * distance, z: origin.z + direction.z * distance },
    };
  }
  return best;
}
