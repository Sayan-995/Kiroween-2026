import { describe, expect, it } from 'vitest';
import type { CharacterConfig, CollisionMesh, PhysicsWorld, Vec3 } from '@game2/contracts';
import { createRapierWorldFactory } from './rapier-world.js';

const W = 5;

/** Ground at y 0 everywhere, and quads given as four corners each. */
function meshOf(quads: readonly (readonly Vec3[])[]): CollisionMesh {
  const all = [[{ x: -W, y: 0, z: -W }, { x: W, y: 0, z: -W }, { x: W, y: 0, z: W }, { x: -W, y: 0, z: W }], ...quads];
  const positions = new Float32Array(all.flatMap((quad) => quad.flatMap((p) => [p.x, p.y, p.z])));
  const indices = new Uint32Array(all.flatMap((_, q) => [0, 2, 1, 0, 3, 2].map((i) => q * 4 + i)));
  const ys = all.flatMap((quad) => quad.map((p) => p.y));
  return { positions, indices, bounds: { min: { x: -W, y: Math.min(...ys), z: -W }, max: { x: W, y: Math.max(...ys), z: W } } };
}

/** A pavement laid over the ground from z 0 on, `height` above it, with a bare edge and no kerb face (as on the island). */
const pavement = (height: number): CollisionMesh =>
  meshOf([[{ x: -W, y: height, z: 0 }, { x: W, y: height, z: 0 }, { x: W, y: height, z: W }, { x: -W, y: height, z: W }]]);

/** A bank rising from z 0 at `degrees`, up to 3 m. */
const bank = (degrees: number): CollisionMesh => {
  const run = 3 / Math.tan((degrees * Math.PI) / 180);
  return meshOf([[{ x: -W, y: 0, z: 0 }, { x: W, y: 0, z: 0 }, { x: W, y: 3, z: run }, { x: -W, y: 3, z: run }]]);
};

/** Kong's movement capsule (config/forms.json). */
const KONG: CharacterConfig = {
  capsuleRadius: 0.5,
  capsuleHeight: 2,
  maxSlopeClimbAngleDeg: 50,
  minSlopeSlideAngleDeg: 55,
  maxStepHeight: 0.4,
  minStepWidth: 0.2,
  snapToGroundDistance: 0.3,
};

async function worldOf(mesh: CollisionMesh): Promise<PhysicsWorld> {
  const created = await createRapierWorldFactory().create(mesh);
  if (!created.ok) throw new Error(created.error.message);
  return created.value;
}

/** Walks at `speed` m/s along +z, `degrees` off straight, for 3 s at 60 Hz under gravity 12, as the walker does. */
function walk(world: PhysicsWorld, speed: number, degrees = 0): { feet: Vec3; fastest: number } {
  const body = world.createCharacter(KONG);
  body.teleport({ x: 0, y: 0.02, z: -1.5 });
  const dt = 1 / 60;
  const a = (degrees * Math.PI) / 180;
  let vy = 0;
  let fastest = 0;
  for (let i = 0; i < 180; i += 1) {
    vy -= 12 * dt;
    const result = body.move({ x: Math.sin(a) * speed * dt, y: vy * dt, z: Math.cos(a) * speed * dt }, { snapToGround: true });
    if (result.grounded) vy = 0;
    fastest = Math.max(fastest, Math.hypot(result.translation.x, result.translation.z));
  }
  return { feet: body.feet, fastest };
}

describe('stepping up', () => {
  it('a wide, slow character walks onto a raised pavement within its step height, straight on and at an angle', async () => {
    for (const height of [0.3, 0.39]) {
      const world = await worldOf(pavement(height));
      for (const degrees of [0, 30]) {
        const { feet, fastest } = walk(world, 2, degrees);
        expect(feet.z).toBeGreaterThan(1);
        expect(feet.y).toBeCloseTo(height, 1);
        // The push onto the step is not reported as travel, so the walker does not lurch forward.
        expect(fastest).toBeLessThan((2 / 60) * 1.05);
      }
      world.dispose();
    }
  });

  it('a pavement above the step height still blocks', async () => {
    const world = await worldOf(pavement(0.55));
    const { feet } = walk(world, 2);
    expect(feet.z).toBeLessThan(0);
    expect(feet.y).toBeLessThan(0.1);
    world.dispose();
  });

  it('a bank steeper than the climb angle is not climbed a step at a time', async () => {
    const world = await worldOf(bank(65));
    expect(walk(world, 2).feet.y).toBeLessThan(KONG.maxStepHeight + 0.05);
    world.dispose();
  });

  it('a climbable slope is still walked up', async () => {
    const world = await worldOf(bank(30));
    expect(walk(world, 2).feet.y).toBeGreaterThan(1.5);
    world.dispose();
  });
});
