import type { Bounds3, MovementConfig, PhysicsWorld, Vec3 } from '@game2/contracts';
import { resolveSpawn } from '@game2/sim';
import type { KitPlacement } from '../view/health-kits.js';

/** Ground position on the x/z plane, in metres. */
export interface GroundPoint {
  readonly x: number;
  readonly z: number;
}

/** Finds open ground for a new pickup about `distance` metres from `from`, and not close to any point in `avoid`. */
export type PickupGround = (from: GroundPoint, distance: number, avoid: readonly GroundPoint[]) => Vec3 | undefined;

export interface PickupGroundDeps {
  readonly world: PhysicsWorld;
  readonly bounds: Bounds3;
  readonly movementConfig: Pick<MovementConfig, 'capsuleRadius' | 'capsuleHeight'>;
  /** Known open ground (the spawn points, metres), used when no free spot is found at the distance. */
  readonly fallback: readonly GroundPoint[];
  /** A number in [0, 1). */
  readonly random: () => number;
}

/** Random spots tried at the wanted distance before the fallback points are used. */
const TRIES = 40;
/** A spot is taken within this share of the wanted distance, either way, so pickups do not lie on a perfect ring. */
const SPREAD = 0.2;
/** Ground steeper than this (the up part of the normal) is skipped, as for the spawn points. */
const MIN_NORMAL_Y = 0.9;
/** The big flat areas at about 4.05 m are the sea; pickups lie on land above it, as the spawn points do. */
const MIN_GROUND_Y = 4.3;
/** Nothing (a trunk, a rock) within this many metres at knee and chest height. */
const CLEAR_RADIUS = 1.5;
const PROBE_HEIGHTS = [0.5, 1.2] as const;
const PROBE_DIRECTIONS = 8;
/** Two pickups of one player are at least this far apart. */
const MIN_GAP = 4;
/** And this far from the edge of the island. */
const EDGE_MARGIN = 5;

/**
 * Looks for open, walkable land with the same tests the spawn point generator uses (`tools/generate-spawn-points.ts`):
 * flat enough, above the sea, room for the character, and nothing standing right next to it.
 */
export function createPickupGround(deps: PickupGroundDeps): PickupGround {
  const { world, bounds } = deps;
  const isOpen = (feet: Vec3): boolean => {
    for (const height of PROBE_HEIGHTS) {
      for (let i = 0; i < PROBE_DIRECTIONS; i += 1) {
        const angle = (i / PROBE_DIRECTIONS) * Math.PI * 2;
        if (world.raycast({ x: feet.x, y: feet.y + height, z: feet.z }, { x: Math.cos(angle), y: 0, z: Math.sin(angle) }, CLEAR_RADIUS) !== null) return false;
      }
    }
    return true;
  };
  const farFromAll = (point: GroundPoint, avoid: readonly GroundPoint[]): boolean => avoid.every((a) => Math.hypot(a.x - point.x, a.z - point.z) >= MIN_GAP);
  const groundAt = (point: GroundPoint): Vec3 | undefined => {
    if (point.x < bounds.min.x + EDGE_MARGIN || point.x > bounds.max.x - EDGE_MARGIN || point.z < bounds.min.z + EDGE_MARGIN || point.z > bounds.max.z - EDGE_MARGIN) return undefined;
    const hit = world.raycast({ x: point.x, y: bounds.max.y + 1, z: point.z }, { x: 0, y: -1, z: 0 }, bounds.max.y - bounds.min.y + 2);
    if (hit === null || hit.normal.y < MIN_NORMAL_Y) return undefined;
    const feet = resolveSpawn(world, bounds, point, deps.movementConfig);
    if (!feet.ok || feet.value.y < MIN_GROUND_Y || !isOpen(feet.value)) return undefined;
    return feet.value;
  };

  return (from, distance, avoid) => {
    const keepAway = [...avoid, from];
    for (let i = 0; i < TRIES; i += 1) {
      const angle = deps.random() * Math.PI * 2;
      const radius = Math.max(MIN_GAP, distance * (1 - SPREAD + 2 * SPREAD * deps.random()));
      const point = { x: from.x + Math.cos(angle) * radius, z: from.z + Math.sin(angle) * radius };
      if (!farFromAll(point, keepAway)) continue;
      const ground = groundAt(point);
      if (ground !== undefined) return ground;
    }
    // No open ground at that distance (the player stands by the sea, say): the known point whose distance is the closest match.
    const ranked = deps.fallback
      .filter((point) => farFromAll(point, keepAway))
      .map((point) => ({ point, off: Math.abs(Math.hypot(point.x - from.x, point.z - from.z) - distance) }))
      .sort((a, b) => a.off - b.off);
    for (const { point } of ranked) {
      const feet = resolveSpawn(world, bounds, point, deps.movementConfig);
      if (feet.ok) return feet.value;
    }
    return undefined;
  };
}

/** What one kind of pickup (the kits, or the packs) needs to decide what is out. */
export interface OwnPickupsInput {
  /** Server time from which each of them can be taken (from the room). */
  readonly readyAt: readonly number[];
  readonly now: number;
  /** How many should be out now (see `wantedPickups`). */
  readonly wanted: number;
  /** Where the player stands, and how far from it a new one goes. */
  readonly from: GroundPoint;
  readonly distance: number;
  /** Where the player's other pickups lie, so no two share a place. */
  readonly others: readonly GroundPoint[];
}

export interface OwnPickups {
  /**
   * The ones out now, each where it was put. The first `wanted` ones that are back are out; a new one is put at
   * `distance` from the player at that moment and stays there until it is taken or no longer needed.
   */
  update(input: OwnPickupsInput): readonly KitPlacement[];
  /** Forgets every place (a new game, or the player is dead): the next ones are put afresh. */
  clear(): void;
}

/** The places of one kind of the local player's own pickups. Nobody else sees them. */
export function createOwnPickups(ground: PickupGround): OwnPickups {
  const placed = new Map<number, Vec3>();
  return {
    update(input) {
      const out: number[] = [];
      input.readyAt.forEach((at, id) => {
        if (out.length < input.wanted && input.now >= at) out.push(id);
      });
      const keep = new Set(out);
      // One that was taken, or is no longer needed, goes; when it is out again it gets a new place.
      for (const id of [...placed.keys()]) if (!keep.has(id)) placed.delete(id);
      const result: KitPlacement[] = [];
      for (const id of out) {
        let spot = placed.get(id);
        if (spot === undefined) {
          spot = ground(input.from, input.distance, [...input.others, ...placed.values()]);
          if (spot === undefined) continue;
          placed.set(id, spot);
        }
        result.push({ id, x: spot.x, y: spot.y, z: spot.z, shown: true });
      }
      return result;
    },
    clear() {
      placed.clear();
    },
  };
}
