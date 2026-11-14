import * as RAPIER from '@dimforge/rapier3d-deterministic-compat';
import { err, ok } from '@game2/contracts';
import type {
  CharacterBody,
  CharacterConfig,
  CollisionMesh,
  PhysicsError,
  PhysicsWorld,
  PhysicsWorldFactory,
  RayHit,
  Result,
  Vec3,
} from '@game2/contracts';

/** How Rapier prepares the triangle mesh. The spike (SPIKE-RAPIER.md) picks the default. */
export type TrimeshMode = 'plain' | 'fix-internal-edges' | 'fix-internal-edges-two-sided';

export interface RapierWorldOptions {
  readonly trimeshMode?: TrimeshMode;
  /** Gap kept between the capsule and the geometry (metres). */
  readonly contactOffset?: number;
}

const DEFAULT_CONTACT_OFFSET = 0.01;
const UP: Vec3 = Object.freeze({ x: 0, y: 1, z: 0 });
const IDENTITY_ROTATION = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });
const DEG_TO_RAD = Math.PI / 180;

function trimeshFlags(mode: TrimeshMode): RAPIER.TriMeshFlags | undefined {
  switch (mode) {
    case 'plain':
      return undefined;
    case 'fix-internal-edges':
      return RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES;
    case 'fix-internal-edges-two-sided':
      return RAPIER.TriMeshFlags.FIX_INTERNAL_EDGES_TWO_SIDED;
  }
}

function validateMesh(mesh: CollisionMesh): PhysicsError | undefined {
  if (mesh.indices.length === 0 || mesh.positions.length === 0) {
    return { code: 'EMPTY_MESH', message: 'The collision mesh has no triangles' };
  }
  for (let i = 0; i < mesh.positions.length; i += 1) {
    if (!Number.isFinite(mesh.positions[i])) {
      return { code: 'NON_FINITE', message: `The collision mesh has a non-finite position at index ${i}` };
    }
  }
  return undefined;
}

function createWorld(mesh: CollisionMesh, options: RapierWorldOptions): PhysicsWorld {
  const contactOffset = options.contactOffset ?? DEFAULT_CONTACT_OFFSET;
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  let disposed = false;

  const staticBody = world.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  const flags = trimeshFlags(options.trimeshMode ?? 'fix-internal-edges-two-sided');
  const desc =
    flags === undefined
      ? RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices)
      : RAPIER.ColliderDesc.trimesh(mesh.positions, mesh.indices, flags);
  world.createCollider(desc, staticBody);
  // Scene queries (rays, shape casts, character movement) need one step to see the new collider.
  world.step();

  const assertLive = (): void => {
    if (disposed) throw new Error('This PhysicsWorld has been disposed');
  };

  // A kinematic body moves its collider only when the world steps (setTranslation alone leaves the collider behind).
  function placeBody(body: RAPIER.RigidBody, position: Vec3): void {
    body.setNextKinematicTranslation(position);
    world.step();
  }

  function createCharacter(config: CharacterConfig): CharacterBody {
    assertLive();
    const centreOffset = config.capsuleHeight / 2;
    const halfCylinder = (config.capsuleHeight - 2 * config.capsuleRadius) / 2;
    const body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
    const collider = world.createCollider(RAPIER.ColliderDesc.capsule(halfCylinder, config.capsuleRadius), body);

    const controller = world.createCharacterController(contactOffset);
    controller.setUp(UP);
    controller.setSlideEnabled(true);
    controller.setApplyImpulsesToDynamicBodies(false);
    controller.setMaxSlopeClimbAngle(config.maxSlopeClimbAngleDeg * DEG_TO_RAD);
    controller.setMinSlopeSlideAngle(config.minSlopeSlideAngleDeg * DEG_TO_RAD);
    controller.enableAutostep(config.maxStepHeight, config.minStepWidth, false);
    controller.enableSnapToGround(config.snapToGroundDistance);
    let snapping = true;

    return {
      get feet(): Vec3 {
        assertLive();
        const t = body.translation();
        return { x: t.x, y: t.y - centreOffset, z: t.z };
      },
      teleport(feet: Vec3): void {
        assertLive();
        placeBody(body, { x: feet.x, y: feet.y + centreOffset, z: feet.z });
      },
      move(desired: Vec3, moveOptions): { translation: Vec3; grounded: boolean } {
        assertLive();
        if (moveOptions.snapToGround !== snapping) {
          if (moveOptions.snapToGround) controller.enableSnapToGround(config.snapToGroundDistance);
          else controller.disableSnapToGround();
          snapping = moveOptions.snapToGround;
        }
        controller.computeColliderMovement(collider, desired, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
        const m = controller.computedMovement();
        const t = body.translation();
        placeBody(body, { x: t.x + m.x, y: t.y + m.y, z: t.z + m.z });
        return { translation: { x: m.x, y: m.y, z: m.z }, grounded: controller.computedGrounded() };
      },
    };
  }

  function raycast(origin: Vec3, direction: Vec3, maxDistance: number): RayHit | null {
    assertLive();
    const length = Math.hypot(direction.x, direction.y, direction.z);
    if (length === 0 || !Number.isFinite(length)) return null;
    const dir = { x: direction.x / length, y: direction.y / length, z: direction.z / length };
    const hit = world.castRayAndGetNormal(new RAPIER.Ray(origin, dir), maxDistance, true, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC);
    if (hit === null) return null;
    const d = hit.timeOfImpact;
    return {
      distance: d,
      point: { x: origin.x + dir.x * d, y: origin.y + dir.y * d, z: origin.z + dir.z * d },
      normal: { x: hit.normal.x, y: hit.normal.y, z: hit.normal.z },
    };
  }

  function overlapsCapsule(feet: Vec3, radius: number, height: number): boolean {
    assertLive();
    const shape = new RAPIER.Capsule((height - 2 * radius) / 2, radius);
    const centre = { x: feet.x, y: feet.y + height / 2, z: feet.z };
    return world.intersectionWithShape(centre, IDENTITY_ROTATION, shape, RAPIER.QueryFilterFlags.EXCLUDE_KINEMATIC) !== null;
  }

  return {
    createCharacter,
    raycast,
    overlapsCapsule,
    dispose(): void {
      if (disposed) return;
      disposed = true;
      world.free();
    },
  };
}

/** Factory for Rapier-backed worlds. Rapier's WebAssembly is initialised once per factory instance. */
export function createRapierWorldFactory(options: RapierWorldOptions = {}): PhysicsWorldFactory {
  let initialised: Promise<void> | undefined;
  return {
    async create(mesh: CollisionMesh): Promise<Result<PhysicsWorld, PhysicsError>> {
      const invalid = validateMesh(mesh);
      if (invalid !== undefined) return err(invalid);
      try {
        initialised ??= RAPIER.init();
        await initialised;
      } catch (cause) {
        return err({ code: 'INIT_FAILED', message: `Rapier failed to initialise: ${String(cause)}` });
      }
      return ok(createWorld(mesh, options));
    },
  };
}
