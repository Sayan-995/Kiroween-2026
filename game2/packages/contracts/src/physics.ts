import type { CollisionMesh, RayHit, Vec3 } from './geometry.js';
import type { MovementConfig } from './movement-config.js';
import type { Result } from './result.js';

export interface MoveOptions {
  /** When false the body is not pulled down to the ground (used while moving upward). */
  readonly snapToGround: boolean;
}

export interface MoveResult {
  /** The translation that the physics accepted. */
  readonly translation: Vec3;
  readonly grounded: boolean;
}

/** A capsule that moves through a PhysicsWorld. Positions are feet positions. */
export interface CharacterBody {
  readonly feet: Vec3;
  teleport(feet: Vec3): void;
  move(desired: Vec3, options: MoveOptions): MoveResult;
}

export type CharacterConfig = Pick<
  MovementConfig,
  | 'capsuleRadius'
  | 'capsuleHeight'
  | 'maxSlopeClimbAngleDeg'
  | 'minSlopeSlideAngleDeg'
  | 'maxStepHeight'
  | 'minStepWidth'
  | 'snapToGroundDistance'
>;

/** Owns static collision geometry and answers movement and query calls. One instance per match or room. */
export interface PhysicsWorld {
  createCharacter(config: CharacterConfig): CharacterBody;
  raycast(origin: Vec3, direction: Vec3, maxDistance: number): RayHit | null;
  /** True when a capsule with its feet at `feet` overlaps the static geometry. */
  overlapsCapsule(feet: Vec3, radius: number, height: number): boolean;
  dispose(): void;
}

export interface PhysicsError {
  readonly code: 'EMPTY_MESH' | 'NON_FINITE' | 'INIT_FAILED';
  readonly message: string;
}

export interface PhysicsWorldFactory {
  create(mesh: CollisionMesh): Promise<Result<PhysicsWorld, PhysicsError>>;
}
