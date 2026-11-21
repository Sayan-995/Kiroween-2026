import type { Bounds3, CharacterBody, InputFrame, PhysicsWorld, Vec3 } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT_CONFIG } from '../movement-config.js';
import { resolveFormsConfig } from './form-spec.js';
import type { FormSpec } from './form-spec.js';
import { createWalker } from './walker.js';

const BOUNDS: Bounds3 = { min: { x: -500, y: -20, z: -500 }, max: { x: 500, y: 40, z: 500 } };

/** Flat ground at y 0. */
const flatWorld: PhysicsWorld = {
  createCharacter(): CharacterBody {
    let feet: Vec3 = { x: 0, y: 0, z: 0 };
    return {
      get feet() {
        return feet;
      },
      teleport(to: Vec3) {
        feet = to;
      },
      move(desired: Vec3, options) {
        let y = feet.y + desired.y;
        const grounded = y <= 0 || (options.snapToGround && y < 0.05);
        if (grounded) y = 0;
        const next = { x: feet.x + desired.x, y, z: feet.z + desired.z };
        const translation = { x: next.x - feet.x, y: next.y - feet.y, z: next.z - feet.z };
        feet = next;
        return { translation, grounded };
      },
    };
  },
  raycast: () => null,
  overlapsCapsule: () => false,
  dispose() {},
};

const frame = (moveX: -1 | 0 | 1, moveZ: -1 | 0 | 1, jump = false): InputFrame => ({ moveX, moveZ, jump, yaw: 0, sprint: false, aim: false, fire: false, reload: false, pitch: 0, transform: false });

function spec(extra: Record<string, unknown>): FormSpec {
  const resolved = resolveFormsConfig(
    {
      forms: {
        ape: {
          heightMeters: 2.2,
          view: 'chase',
          canFire: false,
          aimHeightRatio: 0.6,
          locomotion: 'walker',
          hitbox: { bodyRadius: 0.5, bodyBottom: 0, bodyTop: 1.7, headCenter: 1.9, headRadius: 0.28 },
          ground: { moveSpeed: 2, sprintSpeed: 5, aimSpeed: 1.5, gravity: 12, jumpHeight: 7, airAcceleration: 1.5, capsuleRadius: 0.5, capsuleHeight: 2 },
          chase: { distance: 5, height: 1.2, groundDistance: 4, groundHeight: 1.3, groundMaxPitchDeg: -10, followSeconds: 0.12, lagSeconds: 0.12 },
          ...extra,
        },
      },
    },
    DEFAULT_MOVEMENT_CONFIG,
  );
  if (!resolved.ok) throw new Error(JSON.stringify(resolved.error));
  const found = resolved.value.forms.find((form) => form.id === 'ape');
  if (found === undefined) throw new Error('no form');
  return found;
}

const walkerOf = (extra: Record<string, unknown>) => {
  const walker = createWalker({ world: flatWorld, bounds: BOUNDS, spec: spec(extra), spawn: { x: 0, y: 0, z: 0 }, cooldown: undefined });
  for (let i = 0; i < 5; i += 1) walker.step(frame(0, 0));
  return walker;
};

describe('walker', () => {
  it('turns on the spot before walking off sideways', () => {
    const walker = walkerOf({ turnRateDegPerSec: 90, turnInPlaceAboveDeg: 45 });
    // Facing -Z (yaw 0); D asks to walk toward +X, 90 degrees to the right: about one second of turning at 90 degrees per second.
    walker.step(frame(1, 0));
    expect(walker.motion).toBe('turnRight');
    for (let i = 0; i < 50; i += 1) walker.step(frame(1, 0));
    expect(walker.motion).toBe('turnRight');
    expect(Math.hypot(walker.state.position.x, walker.state.position.z)).toBe(0);
    for (let i = 0; i < 30; i += 1) walker.step(frame(1, 0));
    expect(walker.facing.yaw).toBeCloseTo(-Math.PI / 2, 5);
    expect(walker.state.position.x).toBeGreaterThan(0);
    expect(walker.motion).toBe('walk');
  });

  it('walks off at once when the new direction is close to the heading', () => {
    const walker = walkerOf({ turnRateDegPerSec: 90, turnInPlaceAboveDeg: 45 });
    walker.step(frame(0, 1));
    expect(walker.motion).not.toBe('turnLeft');
    expect(walker.state.position.z).toBeLessThan(0);
  });

  it('carries a standing jump forward, where the body faces', () => {
    const walker = walkerOf({ jumpForwardSpeed: 8 });
    walker.step(frame(0, 0, true));
    let steps = 0;
    while (!walker.state.grounded && steps < 300) {
      walker.step(frame(0, 0));
      steps += 1;
    }
    // About 2.2 s in the air (7 m at gravity 12), moving along -Z.
    expect(steps).toBeGreaterThan(120);
    expect(walker.state.position.z).toBeLessThan(-12);
    expect(Math.abs(walker.state.position.x)).toBeLessThan(0.01);
  });

  it('crouches on the spot before it leaves the ground', () => {
    const walker = walkerOf({ jumpForwardSpeed: 8, jumpWindupSeconds: 0.5 });
    walker.step(frame(0, 1, true));
    expect(walker.motion).toBe('windup');
    for (let i = 0; i < 28; i += 1) walker.step(frame(0, 1));
    expect(walker.motion).toBe('windup');
    expect(walker.state.grounded).toBe(true);
    expect(Math.abs(walker.state.position.z)).toBeLessThan(0.01);
    for (let i = 0; i < 3; i += 1) walker.step(frame(0, 1));
    expect(walker.state.grounded).toBe(false);
    expect(walker.state.velocity.z).toBeLessThan(-7);
  });

  it('holds still for the landing, keys ignored', () => {
    const walker = walkerOf({ jumpForwardSpeed: 8, jumpLandSeconds: 1 });
    walker.step(frame(0, 0, true));
    while (!walker.state.grounded) walker.step(frame(0, 0));
    expect(walker.motion).toBe('land');
    for (let i = 0; i < 30; i += 1) walker.step(frame(0, 1));
    const held = walker.state.position.z;
    for (let i = 0; i < 20; i += 1) walker.step(frame(0, 1));
    expect(walker.motion).toBe('land');
    expect(walker.state.position.z).toBeCloseTo(held, 5);
    for (let i = 0; i < 20; i += 1) walker.step(frame(0, 1));
    expect(walker.motion).not.toBe('land');
  });
});
