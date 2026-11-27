import type { CharacterBody, InputFrame, MoveResult, PlayerState, Vec3 } from '@game2/contracts';
import type { FlightConfig, FormSpec } from './form-spec.js';
import type { Facing, Locomotion, LocomotionDeps } from './locomotion.js';
import { createWalker } from './walker.js';
import { add, clamp, clampLength, directionOf, length, lerp, normalize, pitchOf, rotateToward, scale, smoothstep, sub, vec, yawOf } from './vec.js';

const DEG = Math.PI / 180;
const ZERO: Vec3 = Object.freeze({ x: 0, y: 0, z: 0 });
const DOWN: Vec3 = Object.freeze({ x: 0, y: -1, z: 0 });
/** The rays start this high above the origin so that they never start inside the ground. */
const RAY_LIFT = 0.3;
/** Share of the landing at which the feet touch the ground (the landing clip touches at about this point). */
const TOUCHDOWN_SHARE = 0.68;
/** The weakest dive is bent down to at least this angle below the horizontal. */
export const MIN_DIVE_ANGLE = 15 * DEG;
/** A speed below this counts as hovering. */
const HOVER_SPEED = 0.5;
/** An aimed dive has arrived when it is this close to its marker. */
const ARRIVED = 0.3;
/**
 * The point an aimed dive from `from` can reach: at most `maxMeters` ahead along the ground, and no shallower than the
 * weakest dive angle (a marker too far for the height is pulled closer). It stays at least a metre below the body.
 */
export function reachableDiveTarget(from: Vec3, target: Vec3, maxMeters: number): Vec3 {
  const drop = Math.max(1, from.y - target.y);
  const ahead = Math.hypot(target.x - from.x, target.z - from.z);
  const most = Math.min(maxMeters, drop / Math.tan(MIN_DIVE_ANGLE));
  const k = ahead > most ? most / ahead : 1;
  return vec(from.x + (target.x - from.x) * k, from.y - drop, from.z + (target.z - from.z) * k);
}

type Phase = 'ground' | 'takeoff' | 'air' | 'dive' | 'land';

/**
 * A body that walks, takes off, flies, dives and lands. On the ground it is a walker. In the air it keeps its own
 * velocity and moves through the physics world with the same kind of capsule, with ground snapping off.
 *
 * Flapping is not an input: in the air the body flaps unless Shift is held, which makes it glide.
 *
 * Holding the fire button in the air aims a dive: the body keeps flying (at the pitch it had), the client moves the marker
 * (`InputFrame.diveTarget`), and letting go dives straight at the marker and pulls up there. A quick click dives at the
 * marker's first spot. The dive cooldown starts with the dive; dropping too low or landing while aiming dives nothing.
 */
export function createFlier(deps: LocomotionDeps): Locomotion {
  const { world, bounds, spec, cooldown } = deps;
  const flight = requireFlight(spec);
  const dive = spec.dive;
  const hz = spec.ground.fixedStepHz;
  const dt = 1 / hz;
  const walker = createWalker(deps);
  const ticks = (seconds: number): number => Math.max(1, Math.round(seconds * hz));
  const takeoffTicks = ticks(flight.takeoffSeconds);
  const landTicks = ticks(flight.landSeconds);
  const turnRate = flight.turnRateDegPerSec * DEG * dt;
  const maxClimb = flight.maxClimbDeg * DEG;
  const maxDive = flight.maxDiveDeg * DEG;
  // The soft wall stands at the edge of the terrain itself: beyond it there is no ground to land on.
  const margin = 0;

  let body: CharacterBody | undefined;
  const flightBody = (): CharacterBody => (body ??= world.createCharacter(spec.ground, deps.owner));

  let phase: Phase = 'ground';
  let phaseTicks = 0;
  let tick = 0;
  let position: Vec3 = walker.state.position;
  let velocity: Vec3 = ZERO;
  let grounded = false;
  /** Unit heading in the air. */
  let dir: Vec3 = directionOf(0, 0);
  let gliding = false;
  let glideSpeed = 0;
  let landHeight = 0;
  let landVelocity: Vec3 = ZERO;
  let diveSpeed = 0;
  let diveTicks = 0;
  let state: PlayerState = walker.state;
  /** Ticks left of the climb after a dive. The keys do not steer it: the bird pulls up and away. */
  let recoveryTicks = 0;
  let recoveryDir: Vec3 = directionOf(0, 0);
  /** Seeded pseudo-random numbers for the pause between the wingbeats of a glide: the same inputs give the same beats. */
  let randomState = 0x2f6e2b1;
  const nextRandom = (): number => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const glideFlapGap = (): number => ticks(lerp(flight.glideFlapMinSeconds, flight.glideFlapMaxSeconds, nextRandom()));
  /** Ticks until the next wingbeat of a glide, and ticks left of the wingbeat that is running. */
  let glideFlapIn = 0;
  let flapBurstLeft = 0;
  /** Ticks left of the climb that follows a transformation, and its full length. */
  let soarTicks = 0;
  let soarTotal = 1;
  /** True from a press of the fire button in the air while it stays held: the dive is aimed. */
  let aiming = false;
  /** The pitch the body flies at while aiming: the view's pitch is the marker's then. */
  let aimPitch = 0;
  /** The fire button was held on the last step, so a press is told from a hold. */
  let diveFireHeld = true;
  /** Where the running dive ends. */
  let diveTarget: Vec3 = ZERO;

  /** Height of the origin above the ground below it. */
  function heightAboveGround(): number {
    const hit = world.raycast(vec(position.x, position.y + RAY_LIFT, position.z), DOWN, flight.maxHeightAboveGround + 5);
    return hit === null ? Number.POSITIVE_INFINITY : Math.max(0, hit.distance - RAY_LIFT);
  }

  /** Moves the flight body. The terrain bounds are a soft wall: the part of the move that would leave them is dropped. */
  function moveBody(desired: Vec3, snapToGround: boolean): MoveResult {
    const target = add(position, desired);
    const wanted = vec(
      clamp(target.x, bounds.min.x - margin, bounds.max.x + margin) - position.x,
      Math.max(desired.y, bounds.min.y - position.y),
      clamp(target.z, bounds.min.z - margin, bounds.max.z + margin) - position.z,
    );
    const result = flightBody().move(wanted, { snapToGround });
    position = flightBody().feet;
    return result;
  }

  function publish(grounded_: boolean): PlayerState {
    tick += 1;
    state = Object.freeze({ tick, position, velocity, grounded: grounded_, respawns: walker.state.respawns });
    return state;
  }

  function startTakeoff(): void {
    phase = 'takeoff';
    phaseTicks = 0;
    position = walker.state.position;
    flightBody().teleport(position);
    const yaw = walker.facing.yaw;
    dir = directionOf(yaw, 0);
    gliding = false;
  }

  function takeoffStep(): PlayerState {
    phaseTicks += 1;
    const t = smoothstep(phaseTicks / takeoffTicks);
    const horizontal = normalize(vec(dir.x, 0, dir.z));
    velocity = add(scale(horizontal, lerp(1, flight.takeoffExitSpeed, t)), vec(0, lerp(flight.takeoffClimbSpeed, 2, t), 0));
    moveBody(scale(velocity, dt), false);
    if (phaseTicks >= takeoffTicks) {
      phase = 'air';
      dir = normalize(velocity, dir);
      gliding = false;
    }
    return publish(false);
  }

  function startLand(height: number): void {
    aiming = false;
    phase = 'land';
    phaseTicks = 0;
    landHeight = height;
    landVelocity = vec(velocity.x, 0, velocity.z);
    dir = normalize(vec(dir.x, 0, dir.z), dir);
  }

  function landStep(): PlayerState {
    phaseTicks += 1;
    const t = phaseTicks / landTicks;
    const slow = 1 - smoothstep(t / TOUCHDOWN_SHARE);
    const descent = t < TOUCHDOWN_SHARE ? landHeight / (TOUCHDOWN_SHARE * flight.landSeconds) : grounded ? 0 : 2;
    velocity = vec(landVelocity.x * slow, -descent, landVelocity.z * slow);
    const result = moveBody(scale(velocity, dt), true);
    grounded = result.grounded;
    if (phaseTicks >= landTicks) {
      phase = 'ground';
      velocity = ZERO;
      walker.enter(position, yawOf(dir));
      state = Object.freeze({ ...walker.state, tick: tick + 1 });
      return state;
    }
    return publish(grounded);
  }

  /** The ground (or what stands on it) `metres` ahead along `yaw`; below the body when the ray finds nothing. */
  function groundAhead(yaw: number, metres: number): Vec3 {
    const ahead = directionOf(yaw, 0);
    const x = position.x + ahead.x * metres;
    const z = position.z + ahead.z * metres;
    const hit = world.raycast(vec(x, position.y + RAY_LIFT, z), DOWN, flight.maxHeightAboveGround + 5);
    return vec(x, hit === null ? position.y - metres : hit.point.y, z);
  }
  function startDive(input: InputFrame, config: NonNullable<typeof dive>): void {
    phase = 'dive';
    diveTicks = 0;
    recoveryTicks = 0;
    flapBurstLeft = 0;
    diveSpeed = Math.max(length(velocity), 10);
    // The client's marker, or the first spot of a marker when the click was too quick for it to be sent.
    diveTarget = reachableDiveTarget(position, input.diveTarget ?? groundAhead(input.yaw, config.startMeters), config.maxMeters);
    dir = normalize(sub(diveTarget, position), dir);
    cooldown?.start();
  }

  function finishDive(): void {
    phase = 'air';
    gliding = false;
    flapBurstLeft = 0;
    velocity = scale(dir, diveSpeed * (dive?.exitSpeedFactor ?? 0.6));
    if (dive === undefined) return;
    // Pull up: keep the heading, climb at the set angle for a while, then the keys take over again.
    const horizontal = normalize(vec(dir.x, 0, dir.z), dir);
    const angle = dive.pullUpDeg * DEG;
    recoveryDir = normalize(add(scale(horizontal, Math.cos(angle)), vec(0, Math.sin(angle), 0)));
    recoveryTicks = ticks(dive.pullUpSeconds);
  }

  function diveStep(): PlayerState {
    const config = dive;
    if (config === undefined) {
      finishDive();
      return publish(false);
    }
    // Straight at the marker, speeding up; the last step stops on it.
    const toTarget = sub(diveTarget, position);
    dir = normalize(toTarget, dir);
    diveSpeed = Math.min(config.speed, diveSpeed + config.accel * dt);
    velocity = scale(dir, diveSpeed);
    const desired = scale(dir, Math.min(diveSpeed * dt, length(toTarget)));
    const result = moveBody(desired, false);
    diveTicks += 1;
    const arrived = length(sub(diveTarget, position)) < ARRIVED;
    const blocked = !arrived && length(result.translation) < 0.6 * length(desired);
    if (arrived || blocked || diveTicks >= ticks(config.maxSeconds) || heightAboveGround() < config.pullOutHeight) finishDive();
    return publish(false);
  }

  function airStep(input: InputFrame, pressed: boolean): PlayerState {
    const height = heightAboveGround();
    if (soarTicks > 0) soarTicks -= 1;
    if (dive !== undefined && cooldown !== undefined) {
      if (pressed && !aiming && cooldown.ticksLeft === 0 && height >= dive.minHeightAboveGround) {
        aiming = true;
        aimPitch = input.pitch;
      }
      if (aiming && height < dive.minHeightAboveGround) {
        // Too low to dive: the aim ends, and the cooldown has not started.
        aiming = false;
      } else if (aiming && !input.fire) {
        aiming = false;
        startDive(input, dive);
        return diveStep();
      }
    }
    // A landing is a real descent toward the ground (looking down and flying): a hover, a level pass, a glide
    // along a slope or the pull-up after a dive never count.
    if (recoveryTicks === 0 && !input.sprint && velocity.y < -flight.landMinDescent && height <= flight.landStartHeight) {
      startLand(height);
      return landStep();
    }

    const wantsGlide = input.sprint;
    const aim3 = directionOf(input.yaw, clamp(aiming ? aimPitch : input.pitch, -maxDive, maxClimb));
    const right = vec(Math.cos(input.yaw), 0, -Math.sin(input.yaw));
    const back = vec(Math.sin(input.yaw), 0, Math.cos(input.yaw));

    if (recoveryTicks > 0 && dive !== undefined) {
      // Pulling up after a dive: climb away along the set direction.
      recoveryTicks -= 1;
      velocity = add(velocity, clampLength(sub(scale(recoveryDir, dive.pullUpSpeed), velocity), flight.accel * 2 * dt));
      dir = rotateToward(dir, recoveryDir, turnRate * 2);
      gliding = false;
      flapBurstLeft = 0;
    } else if (!wantsGlide) {
      // Flapping: WASD as on the ground, forward along the aim, the rest horizontal. No key held: hover.
      flapBurstLeft = 0;
      const forward = Math.max(input.moveZ, 0);
      const backward = Math.max(-input.moveZ, 0);
      let wanted = add(add(scale(aim3, flight.flapSpeed * forward), scale(back, flight.strafeSpeed * backward)), scale(right, flight.strafeSpeed * input.moveX));
      wanted = clampLength(wanted, flight.flapSpeed);
      if (soarTicks > 0) wanted = add(wanted, vec(0, flight.soarClimbSpeed * smoothstep(soarTicks / soarTotal), 0));
      velocity = add(velocity, clampLength(sub(wanted, velocity), flight.accel * dt));
      const facingWanted = length(velocity) > HOVER_SPEED ? normalize(velocity, dir) : normalize(vec(aim3.x, 0, aim3.z), dir);
      dir = rotateToward(dir, facingWanted, turnRate);
      gliding = false;
    } else {
      // Gliding: momentum along the heading, steered toward the aim. The keys only trim the speed.
      if (!gliding) {
        gliding = true;
        glideSpeed = length(velocity);
        if (glideSpeed > HOVER_SPEED) dir = normalize(velocity, dir);
        else dir = normalize(vec(dir.x, 0, dir.z), dir);
        glideFlapIn = glideFlapGap();
        flapBurstLeft = 0;
      }
      // Now and then, every five to seven seconds, the bird flaps once while it glides.
      if (flapBurstLeft > 0) {
        flapBurstLeft -= 1;
      } else {
        glideFlapIn -= 1;
        if (glideFlapIn <= 0) {
          flapBurstLeft = ticks(flight.glideFlapSeconds);
          glideFlapIn = glideFlapGap();
        }
      }
      dir = rotateToward(dir, aim3, turnRate);
      const wanted = Math.max(flight.stallSpeed, flight.glideSpeed + flight.glideBoost * Math.max(input.moveZ, 0) - flight.glideBrake * Math.max(-input.moveZ, 0));
      glideSpeed += clamp(wanted - glideSpeed, -flight.glideAccel * dt, flight.glideAccel * dt);
      glideSpeed += -flight.pitchSpeedGain * dir.y * dt;
      glideSpeed = clamp(glideSpeed, 0, dive?.speed ?? flight.flapSpeed * 2);
      velocity = add(add(scale(dir, glideSpeed), scale(right, flight.strafeSpeed * input.moveX)), vec(0, flapBurstLeft > 0 ? 0 : -flight.glideSinkRate, 0));
    }
    if (height >= flight.maxHeightAboveGround && velocity.y > 0) velocity = vec(velocity.x, 0, velocity.z);

    const result = moveBody(scale(velocity, dt), false);
    if (recoveryTicks === 0 && result.grounded && velocity.y < -flight.landMinDescent) {
      startLand(0);
      grounded = true;
    }
    return publish(false);
  }

  function facing(): Facing {
    if (phase === 'ground') return walker.facing;
    return { yaw: yawOf(dir), pitch: pitchOf(dir) };
  }

  return {
    get state(): PlayerState {
      return phase === 'ground' ? Object.freeze({ ...walker.state, tick }) : state;
    },
    get motion(): string {
      switch (phase) {
        case 'ground':
          return walker.motion;
        case 'takeoff':
          return 'takeoff';
        case 'air':
          return gliding && flapBurstLeft === 0 ? 'glide' : 'flap';
        case 'dive':
          return 'dive';
        case 'land':
          return 'land';
      }
    },
    get facing(): Facing {
      return facing();
    },
    jumpCharge: undefined,
    get diveActive(): boolean {
      return phase === 'dive';
    },
    get diveAiming(): boolean {
      return aiming;
    },
    get diveTarget(): Vec3 | undefined {
      return phase === 'dive' ? diveTarget : undefined;
    },
    biteActive: false,
    biteDirection: undefined,
    biteAim: undefined,
    endBite(): void {},
    step(input: InputFrame): PlayerState {
      const pressed = input.fire && !diveFireHeld;
      diveFireHeld = input.fire;
      if (phase !== 'air') aiming = false;
      switch (phase) {
        case 'ground': {
          if (input.jump && walker.state.grounded) {
            startTakeoff();
            return takeoffStep();
          }
          tick += 1;
          walker.step({ ...input, jump: false });
          state = Object.freeze({ ...walker.state, tick });
          position = state.position;
          return state;
        }
        case 'takeoff':
          return takeoffStep();
        case 'air':
          return airStep(input, pressed);
        case 'dive':
          return diveStep();
        case 'land':
          return landStep();
      }
    },
    enter(feet: Vec3, yaw: number, carried?: Vec3): PlayerState {
      velocity = ZERO;
      aiming = false;
      // A button still held from before (a shot as the soldier) must be let go before it aims a dive.
      diveFireHeld = true;
      soarTicks = 0;
      gliding = false;
      flapBurstLeft = 0;
      recoveryTicks = 0;
      position = feet;
      dir = directionOf(yaw, 0);
      walker.enter(feet, yaw);
      if (!flight.startsInFlight) {
        phase = 'ground';
        return (state = Object.freeze({ ...walker.state, tick }));
      }
      // Start in the air: lifted a little above the ground, unless something is in the way.
      const lifted = vec(feet.x, feet.y + flight.startLift, feet.z);
      position = world.overlapsCapsule(lifted, spec.ground.capsuleRadius, spec.ground.capsuleHeight) ? feet : lifted;
      flightBody().teleport(position);
      phase = 'air';
      // Keep the speed of the previous form, so that a runner does not have to pick up pace again, and soar upward.
      if (carried !== undefined) {
        velocity = clampLength(vec(carried.x, 0, carried.z), flight.flapSpeed);
        if (length(velocity) > HOVER_SPEED) dir = normalize(velocity, dir);
      }
      soarTicks = flight.soarSeconds > 0 ? ticks(flight.soarSeconds) : 0;
      soarTotal = Math.max(1, soarTicks);
      return publish(false);
    },
    endDive(): void {
      if (phase === 'dive') finishDive();
    },
    respawn(): PlayerState {
      aiming = false;
      phase = 'ground';
      velocity = ZERO;
      return (state = Object.freeze({ ...walker.respawn(), tick }));
    },
    respawnAt(feet: Vec3): PlayerState {
      aiming = false;
      phase = 'ground';
      velocity = ZERO;
      return (state = Object.freeze({ ...walker.respawnAt(feet), tick }));
    },
  };
}

function requireFlight(spec: FormSpec): FlightConfig {
  if (spec.flight === undefined) throw new Error('Form "' + spec.id + '" is a flier but has no flight settings.');
  return spec.flight;
}
