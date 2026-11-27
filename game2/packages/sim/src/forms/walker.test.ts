import type { Bounds3, CharacterBody, InputFrame, PhysicsWorld, Vec3 } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT_CONFIG } from '../movement-config.js';
import { chargedLaunch, flatJumpDistance, predictLanding } from './charged-jump.js';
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
  setObstacles: () => undefined,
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

  describe('aimed leap', () => {
    // The plain jump (2 m/s forward) is far smaller than the nearest leap (8 m/s, 7 m high).
    const CHARGE = { jumpForwardSpeed: 2, jumpWindupSeconds: 0.45, jumpLandSeconds: 0.5, jumpCharge: { windupSeconds: 0.45, minForwardSpeed: 8, minJumpHeight: 7, maxForwardSpeed: 16, maxJumpHeight: 11, landSeconds: 1.1 } };
    const form = spec(CHARGE);
    const nearest = flatJumpDistance(form, 0);
    const farthest = flatJumpDistance(form, 1);
    /** The fire button held, with movement keys, the aim's distance and the view's heading. */
    const aiming = (moveX: -1 | 0 | 1, moveZ: -1 | 0 | 1, jumpAim?: number, yaw = 0): InputFrame => ({ ...frame(moveX, moveZ), fire: true, yaw, ...(jumpAim === undefined ? {} : { jumpAim }) });
    /** Aims at `jumpAim` metres, lets go, and flies to the landing; returns the take-off and how far it went. */
    const leap = (jumpAim: number): { readonly up: number; readonly forward: number; readonly distance: number; readonly charge: number | undefined } => {
      const walker = walkerOf(CHARGE);
      for (let i = 0; i < 10; i += 1) walker.step(aiming(0, 0, jumpAim));
      const charge = walker.jumpCharge;
      let steps = 0;
      while (walker.state.grounded && steps < 400) {
        walker.step(frame(0, 0));
        steps += 1;
      }
      const up = walker.state.velocity.y;
      const forward = -walker.state.velocity.z;
      while (!walker.state.grounded && steps < 1000) {
        walker.step(frame(0, 0));
        steps += 1;
      }
      expect(walker.motion).toBe('leapLand');
      return { up, forward, distance: -walker.state.position.z, charge };
    };
    it('Space is the plain jump: no charge, the plain motions, its own small speed', () => {
      const walker = walkerOf(CHARGE);
      walker.step(frame(0, 0, true));
      expect(walker.motion).toBe('windup');
      expect(walker.jumpCharge).toBeUndefined();
      while (walker.state.grounded) walker.step(frame(0, 0));
      expect(-walker.state.velocity.z).toBeCloseTo(2, 5);
      while (!walker.state.grounded) walker.step(frame(0, 0));
      expect(walker.motion).toBe('land');
      expect(-walker.state.position.z).toBeGreaterThan(1);
      expect(-walker.state.position.z).toBeLessThan(3);
    });
    it('with no plain crouch, Space leaves the ground at once and lands without a hold, while the leap still crouches', () => {
      const walker = walkerOf({ ...CHARGE, jumpWindupSeconds: undefined, jumpForwardSpeed: undefined, jumpLandSeconds: undefined });
      walker.step(frame(0, 0, true));
      expect(walker.state.grounded).toBe(false);
      expect(walker.state.velocity.z).toBeCloseTo(0, 5);
      while (!walker.state.grounded) walker.step(frame(0, 0));
      expect(walker.motion).toBe('stand');
      for (let i = 0; i < 5; i += 1) walker.step(aiming(0, 0, nearest));
      walker.step(frame(0, 0));
      expect(walker.motion).toBe('leapWindup');
      for (let i = 0; i < 20; i += 1) walker.step(frame(0, 0));
      expect(walker.state.grounded).toBe(true);
    });
    it('a form that cannot jump ignores Space, and its leap still leaves the ground', () => {
      const walker = walkerOf({ ...CHARGE, canJump: false });
      for (let i = 0; i < 30; i += 1) walker.step(frame(0, 0, true));
      expect(walker.state.grounded).toBe(true);
      expect(walker.motion).toBe('stand');
      for (let i = 0; i < 5; i += 1) walker.step(aiming(0, 0, nearest));
      while (walker.state.grounded) walker.step(frame(0, 0, true));
      expect(walker.state.velocity.y).toBeGreaterThan(5);
    });
    it('holding fire aims while the body keeps walking, and Space does nothing meanwhile', () => {
      const walker = walkerOf(CHARGE);
      for (let i = 0; i < 60; i += 1) walker.step(aiming(0, 1, nearest));
      expect(walker.jumpCharge).toBe(0);
      expect(walker.motion).toBe('walk');
      expect(-walker.state.position.z).toBeGreaterThan(1);
      walker.step({ ...aiming(0, 1, nearest), jump: true });
      expect(walker.state.grounded).toBe(true);
      expect(walker.motion).toBe('walk');
    });
    it('letting go crouches still, turns to the view, and leaps that way', () => {
      const walker = walkerOf(CHARGE);
      for (let i = 0; i < 30; i += 1) walker.step(aiming(1, 0, nearest, 0));
      // Released with the view turned to 1.5 rad: the body walked off to the right, the leap goes along the view.
      walker.step({ ...frame(0, 0), yaw: 1.5 });
      expect(walker.motion).toBe('leapWindup');
      const held = walker.state.position;
      for (let i = 0; i < 10; i += 1) walker.step(frame(1, 1));
      expect(walker.state.position.x).toBeCloseTo(held.x, 1);
      while (walker.state.grounded) walker.step(frame(0, 0));
      expect(walker.facing.yaw).toBeCloseTo(1.5, 5);
      expect(walker.state.velocity.x / -Math.sin(1.5)).toBeCloseTo(8, 0);
      expect(walker.state.velocity.z / -Math.cos(1.5)).toBeCloseTo(8, 0);
    });
    it('the aim sets the distance, from the plain jump out to the farthest leap, farther and higher', () => {
      const plain = leap(nearest);
      const half = leap((nearest + farthest) / 2);
      const full = leap(farthest + 10);
      expect(plain.charge).toBe(0);
      expect(Math.abs(plain.distance - nearest)).toBeLessThan(0.5);
      expect(half.distance).toBeGreaterThan(plain.distance + 5);
      expect(full.distance).toBeGreaterThan(half.distance + 5);
      expect(full.charge).toBe(1);
      expect(full.forward).toBeCloseTo(16, 5);
      expect(full.up / plain.up).toBeCloseTo(Math.sqrt(11 / 7), 1);
      // Nearer than the plain jump is the plain jump.
      expect(leap(1).charge).toBe(0);
    });
    it('a press in the air does not aim', () => {
      const walker = walkerOf(CHARGE);
      walker.step(frame(0, 0, true));
      while (walker.state.grounded) walker.step(frame(0, 0));
      walker.step(aiming(0, 0, farthest));
      expect(walker.jumpCharge).toBeUndefined();
    });
    it('lands where the prediction from the aim says, within half a metre', () => {
      const flatRay: Pick<PhysicsWorld, 'raycast'> = {
        raycast: (origin, direction, maxDistance) => {
          if (direction.y >= 0) return null;
          const distance = origin.y / -direction.y;
          return distance > maxDistance ? null : { distance, point: { x: origin.x + direction.x * distance, y: 0, z: origin.z + direction.z * distance }, normal: { x: 0, y: 1, z: 0 } };
        },
      };
      for (const aimAt of [nearest, (nearest + farthest) / 2, farthest]) {
        const real = leap(aimAt);
        const launch = chargedLaunch(form, real.charge ?? 0);
        const hit = predictLanding(flatRay, { x: 0, y: 0, z: 0 }, { x: 0, y: launch.upSpeed, z: -launch.forwardSpeed }, form.ground.gravity, form.ground.airAcceleration);
        expect(Math.abs(-(hit?.point.z ?? 0) - real.distance)).toBeLessThan(0.5);
        expect(Math.abs(aimAt - real.distance)).toBeLessThan(0.5);
      }
    });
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
  describe('charged bite', () => {
    const BITE = {
      bite: {
        cooldownSeconds: 5,
        damage: 10,
        venomPerSecond: 5,
        lungeSeconds: 0.35,
        reach: 1.1,
        heightRatio: 0.3,
        strike: { hitFromSeconds: 0.33, hitToSeconds: 0.62, seconds: 0.92 },
        charge: { maxLungeMeters: 6 },
      },
    };
    /** Holds the fire button past a tap with the view aiming `metres` out, then lets go. */
    const strikeAfterAiming = (walker: ReturnType<typeof walkerOf>, metres: number): void => {
      for (let i = 0; i < 20; i += 1) walker.step({ ...frame(0, 0), fire: true, biteAim: metres });
      walker.step(frame(0, 0));
    };
    it('slithers the aimed distance, then strikes from where it stopped', () => {
      const walker = walkerOf(BITE);
      strikeAfterAiming(walker, 5.75);
      const motions: string[] = [];
      const dartAt: number[] = [];
      for (let i = 0; i < 200 && walker.biteActive; i += 1) {
        walker.step(frame(0, 0));
        if (walker.biteActive) motions.push(walker.motion);
        if (walker.biteDirection !== undefined) dartAt.push(-walker.state.position.z);
      }
      expect(walker.biteActive).toBe(false);
      expect(motions[0]).toBe('run');
      expect(motions).toContain('bite');
      // The strike clip runs to the end without going back to the travel.
      expect(motions.slice(motions.indexOf('bite')).every((m) => m === 'bite')).toBe(true);
      // The dart opens for the steps between hitFrom and hitTo, with the body at the aimed distance, braking its last centimetres.
      expect(dartAt.length).toBeGreaterThanOrEqual(15);
      expect(Math.abs((dartAt[0] ?? 0) - 5.75)).toBeLessThan(0.15);
      expect((dartAt.at(-1) ?? 0) - (dartAt[0] ?? 0)).toBeLessThan(0.1);
    });
    it('strikes at once when something blocks the travel', () => {
      // A wall 2 m ahead: the body cannot go past z = -2.
      const walled: PhysicsWorld = {
        ...flatWorld,
        createCharacter(config, owner) {
          const body = flatWorld.createCharacter(config, owner);
          return {
            get feet() {
              return body.feet;
            },
            teleport: (to: Vec3) => body.teleport(to),
            move(desired, options) {
              const before = body.feet.z;
              const moved = body.move(desired, options);
              if (body.feet.z < -2) body.teleport({ ...body.feet, z: -2 });
              return { ...moved, translation: { ...moved.translation, z: body.feet.z - before } };
            },
          };
        },
      };
      const walker = createWalker({ world: walled, bounds: BOUNDS, spec: spec(BITE), spawn: { x: 0, y: 0, z: 0 }, cooldown: undefined });
      for (let i = 0; i < 5; i += 1) walker.step(frame(0, 0));
      strikeAfterAiming(walker, 5.75);
      let steps = 0;
      while (walker.biteDirection === undefined && walker.biteActive) {
        walker.step(frame(0, 0));
        steps += 1;
      }
      expect(walker.biteDirection).toBeDefined();
      // A 5.75 m travel takes over a second; blocked at 2 m it strikes well before that.
      expect(steps).toBeLessThan(50);
    });
    it('moves with the keys while aiming, and a quick click bites at the plain distance', () => {
      const walker = walkerOf(BITE);
      for (let i = 0; i < 30; i += 1) walker.step({ ...frame(0, 1), fire: true, biteAim: 4 });
      expect(walker.state.position.z).toBeLessThan(-0.5);
      expect(walker.biteAim).toBe(4);
      walker.step(frame(0, 0));
      expect(walker.biteActive).toBe(true);
      const quick = walkerOf({ ...BITE, bite: { ...BITE.bite, cooldownSeconds: 0 } });
      quick.step({ ...frame(0, 0), fire: true, biteAim: 6 });
      quick.step(frame(0, 0));
      let dart: number | undefined;
      while (quick.biteActive) {
        quick.step(frame(0, 0));
        if (dart === undefined && quick.biteDirection !== undefined) dart = -quick.state.position.z;
      }
      expect(Math.abs((dart ?? 0) - 1.75)).toBeLessThan(0.1);
    });
    it('bites nothing when let go in the air, and Space still jumps', () => {
      const walker = walkerOf(BITE);
      walker.step({ ...frame(0, 0), fire: true });
      walker.step({ ...frame(0, 0, true), fire: true });
      expect(walker.state.grounded).toBe(false);
      walker.step(frame(0, 0));
      expect(walker.biteActive).toBe(false);
    });
    it('strikes where the view faces when it is let go', () => {
      const walker = walkerOf(BITE);
      // The view turned right while aiming, toward +X (yaw -90 degrees).
      for (let i = 0; i < 20; i += 1) walker.step({ ...frame(0, 0), fire: true, biteAim: 3, yaw: -Math.PI / 2 });
      walker.step({ ...frame(0, 0), yaw: -Math.PI / 2 });
      while (walker.biteActive) walker.step(frame(0, 0));
      expect(walker.state.position.x).toBeGreaterThan(2.8);
      expect(Math.abs(walker.state.position.z)).toBeLessThan(0.1);
    });
    it('cannot reach twice: a hit closes the dart', () => {
      const walker = walkerOf(BITE);
      strikeAfterAiming(walker, 1.75);
      while (walker.biteDirection === undefined && walker.biteActive) walker.step(frame(0, 0));
      expect(walker.biteDirection).toBeDefined();
      walker.endBite();
      expect(walker.biteDirection).toBeUndefined();
      walker.step(frame(0, 0));
      expect(walker.biteDirection).toBeUndefined();
    });
  });
});
