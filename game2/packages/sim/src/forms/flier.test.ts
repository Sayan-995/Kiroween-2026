import type { Bounds3, CharacterBody, InputFrame, PhysicsWorld, Vec3 } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT_CONFIG } from '../movement-config.js';
import { createCooldown } from './dive-ability.js';
import { createFlier, reachableDiveTarget } from './flier.js';
import { resolveFormsConfig } from './form-spec.js';

const BOUNDS: Bounds3 = { min: { x: -500, y: -20, z: -500 }, max: { x: 500, y: 100, z: 500 } };
/** Flat ground at y 0, nothing else. */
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
      move(desired: Vec3) {
        const y = Math.max(0, feet.y + desired.y);
        const next = { x: feet.x + desired.x, y, z: feet.z + desired.z };
        const translation = { x: next.x - feet.x, y: next.y - feet.y, z: next.z - feet.z };
        feet = next;
        return { translation, grounded: y <= 0 };
      },
    };
  },
  raycast: (origin, direction, maxDistance) => {
    if (direction.y >= 0 || origin.y < 0) return null;
    const distance = origin.y / -direction.y;
    return distance > maxDistance ? null : { distance, point: { x: origin.x + direction.x * distance, y: 0, z: origin.z + direction.z * distance }, normal: { x: 0, y: 1, z: 0 } };
  },
  overlapsCapsule: () => false,
  setObstacles: () => undefined,
  dispose() {},
};
/** The eagle's entry of config/forms.json. */
const EAGLE = {"forms": {"eagle": {"heightMeters": 0.8, "view": "chase", "canFire": false, "aimHeightRatio": 0.4, "locomotion": "flier", "hitbox": {"bodyRadius": 0.32, "bodyBottom": 0.1, "bodyTop": 0.6, "headCenter": 0.7, "headRadius": 0.14}, "ground": {"moveSpeed": 4, "sprintSpeed": 5.5, "aimSpeed": 3, "capsuleRadius": 0.22, "capsuleHeight": 0.7, "maxStepHeight": 0.2, "snapToGroundDistance": 0.2}, "flight": {"flapSpeed": 12, "glideSpeed": 11, "glideBoost": 3, "glideBrake": 5, "stallSpeed": 4, "strafeSpeed": 8, "accel": 20, "glideAccel": 8, "pitchSpeedGain": 6, "turnRateDegPerSec": 120, "glideSinkRate": 1.2, "maxClimbDeg": 55, "maxDiveDeg": 75, "maxHeightAboveGround": 45, "takeoffSeconds": 1.2, "takeoffExitSpeed": 8, "takeoffClimbSpeed": 5, "landSeconds": 1.6, "landStartHeight": 2.5, "landMinDescent": 2, "glideFlapMinSeconds": 3, "glideFlapMaxSeconds": 4, "glideFlapSeconds": 0.8, "startsInFlight": true, "startLift": 1.5, "soarSeconds": 0, "soarClimbSpeed": 6}, "dive": {"cooldownSeconds": 10, "speed": 30, "accel": 40, "damage": 50, "maxSeconds": 2.5, "minHeightAboveGround": 4, "startMeters": 15, "minMeters": 8, "maxMeters": 40, "radius": 2.5, "pullOutHeight": 1, "exitSpeedFactor": 0.6, "pullUpSeconds": 1.4, "pullUpDeg": 40, "pullUpSpeed": 14}, "chase": {"distance": 2.4, "height": 0.5, "groundDistance": 1.1, "groundHeight": 0.65, "groundMaxPitchDeg": -12, "followSeconds": 0.12, "lagSeconds": 0.12}}}};
const forms = resolveFormsConfig(EAGLE, DEFAULT_MOVEMENT_CONFIG);
if (!forms.ok) throw new Error(JSON.stringify(forms.error));
const eagle = forms.value.forms.find((form) => form.id === 'eagle');
if (eagle?.dive === undefined) throw new Error('no eagle dive');
const dive = eagle.dive;
const frame = (fire: boolean, extra: Partial<InputFrame> = {}): InputFrame => ({ moveX: 0, moveZ: 0, jump: false, yaw: 0, sprint: false, aim: false, fire, reload: false, pitch: 0, transform: false, ...extra });
/** An eagle hovering 12 m up at the origin, its cooldown ticking as the formed sim would tick it. */
function hovering() {
  const cooldown = createCooldown(Math.round(dive.cooldownSeconds * 60));
  const flier = createFlier({ world: flatWorld, bounds: BOUNDS, spec: eagle as NonNullable<typeof eagle>, spawn: { x: 0, y: 0, z: 0 }, cooldown });
  flier.enter({ x: 0, y: 12, z: 0 }, 0);
  const step = (input: InputFrame) => {
    cooldown.tick();
    return flier.step(input);
  };
  step(frame(false));
  return { flier, cooldown, step };
}

describe('aimed dive', () => {
  it('holding fire aims while it flies on, letting go dives onto the marker and pulls up there', () => {
    const { flier, cooldown, step } = hovering();
    step(frame(true));
    expect(flier.diveAiming).toBe(true);
    expect(cooldown.ticksLeft).toBe(0);
    const marker = { x: 5, y: 0, z: -20 };
    for (let i = 0; i < 10; i += 1) step(frame(true, { diveTarget: marker }));
    expect(flier.diveActive).toBe(false);
    step(frame(false, { diveTarget: marker }));
    expect(flier.diveActive).toBe(true);
    expect(cooldown.ticksLeft).toBeGreaterThan(0);
    let closest = Infinity;
    for (let i = 0; i < 300 && flier.diveActive; i += 1) {
      const p = step(frame(false)).position;
      closest = Math.min(closest, Math.hypot(p.x - marker.x, p.y - marker.y, p.z - marker.z));
    }
    expect(flier.diveActive).toBe(false);
    // It ends within the pull-out height of the marker, well inside the damage radius.
    expect(closest).toBeLessThan(dive.pullOutHeight + 0.5);
  });

  it('a quick click dives at the first spot ahead', () => {
    const { flier, step } = hovering();
    step(frame(true));
    step(frame(false));
    const target = flier.diveTarget;
    expect(target).toBeDefined();
    expect(-(target?.z ?? 0)).toBeCloseTo(dive.startMeters, 1);
    expect(target?.y).toBeCloseTo(0, 5);
  });

  it('does not aim while cooling down or too low', () => {
    const { flier, cooldown, step } = hovering();
    step(frame(true));
    step(frame(false));
    for (let i = 0; i < 600 && flier.diveActive; i += 1) step(frame(false));
    step(frame(true));
    expect(flier.diveAiming).toBe(false);
    for (let i = 0; i < cooldown.ticksTotal; i += 1) step(frame(false));
    const low = createFlier({ world: flatWorld, bounds: BOUNDS, spec: eagle as NonNullable<typeof eagle>, spawn: { x: 0, y: 0, z: 0 }, cooldown: createCooldown(600) });
    low.enter({ x: 0, y: 0, z: 0 }, 0);
    low.step(frame(false));
    low.step(frame(true));
    expect(low.diveAiming).toBe(false);
  });

  it('a marker too far for the height is pulled closer, never shallower than the weakest dive', () => {
    const from = { x: 0, y: 5, z: 0 };
    const reached = reachableDiveTarget(from, { x: 0, y: 0, z: -40 }, dive.maxMeters);
    const ahead = Math.hypot(reached.x, reached.z);
    expect(ahead).toBeLessThan(40);
    expect(Math.atan2(from.y - reached.y, ahead)).toBeGreaterThanOrEqual((15 * Math.PI) / 180 - 1e-9);
    expect(reachableDiveTarget({ x: 0, y: 30, z: 0 }, { x: 0, y: 0, z: -100 }, dive.maxMeters).z).toBeCloseTo(-dive.maxMeters, 5);
  });
});
