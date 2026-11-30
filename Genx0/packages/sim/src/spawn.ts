import { err, ok } from '@game2/contracts';
import type { Bounds3, MovementConfig, PhysicsWorld, Result, Vec3 } from '@game2/contracts';

export interface SpawnError {
  readonly code: 'NO_GROUND' | 'BLOCKED';
  readonly message: string;
}

/** Height above the ground at which the feet are placed. */
const SPAWN_CLEARANCE = 0.05;
/** The overlap test uses a capsule this much smaller, so that resting contact is not an overlap. */
const OVERLAP_SHRINK = 0.02;

/** Finds the spawn height by casting a ray straight down from above the bounds. */
export function resolveSpawn(
  world: PhysicsWorld,
  bounds: Bounds3,
  point: { readonly x: number; readonly z: number },
  config: Pick<MovementConfig, 'capsuleRadius' | 'capsuleHeight'>,
): Result<Vec3, SpawnError> {
  const startY = bounds.max.y + 1;
  const hit = world.raycast({ x: point.x, y: startY, z: point.z }, { x: 0, y: -1, z: 0 }, bounds.max.y - bounds.min.y + 2);
  if (hit === null) {
    return err({ code: 'NO_GROUND', message: `No ground below the spawn point (x ${point.x}, z ${point.z})` });
  }
  const feet: Vec3 = { x: point.x, y: hit.point.y + SPAWN_CLEARANCE, z: point.z };
  const overlaps = world.overlapsCapsule(
    { x: feet.x, y: feet.y + OVERLAP_SHRINK, z: feet.z },
    config.capsuleRadius - OVERLAP_SHRINK,
    config.capsuleHeight - 2 * OVERLAP_SHRINK,
  );
  if (overlaps) {
    return err({ code: 'BLOCKED', message: `The character capsule overlaps the geometry at the spawn point (x ${point.x}, z ${point.z})` });
  }
  return ok(feet);
}
