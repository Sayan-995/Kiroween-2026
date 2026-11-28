import type { InputFrame, PlayerState, Vec3 } from '@game2/contracts';
import { createPlayerSim } from '../player-sim.js';
import { chargeForDistance, chargedLaunch, flatJumpDistance } from './charged-jump.js';
import type { Locomotion, LocomotionDeps } from './locomotion.js';
import { directionOf } from './vec.js';

/** How fast an animal turns to face where it walks, in degrees per second, unless its form sets `turnRateDegPerSec`. */
const WALK_TURN_RATE_DEG = 540;
/** Horizontal speed above which the body counts as walking. */
const WALK_SPEED = 0.15;
/** Above this share of the walking speed the body counts as running (it is sprinting). */
const RUN_SHARE = 1.2;
/** Holding the fire button longer than this aims the bite; a shorter press is a tap, the plain bite. */
const TAP_SECONDS = 0.2;

function angleTo(current: number, target: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

function turnToward(current: number, target: number, maxStep: number): number {
  return current + Math.max(-maxStep, Math.min(maxStep, angleTo(current, target)));
}

/** Heading the movement keys ask for, as `player-sim.ts` reads them; undefined when no key is held. */
function wishYaw(input: InputFrame): number | undefined {
  if (input.moveX === 0 && input.moveZ === 0) return undefined;
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  return Math.atan2(-(cos * input.moveX - sin * input.moveZ), -(-sin * input.moveX - cos * input.moveZ));
}

/**
 * Ground movement with the standard player simulation and the capsule of the form.
 * The soldier faces where it aims. An animal (`turnsToMove`) faces where it walks and keeps its heading when it stands.
 * A form with a bite uses the fire button for it: on release the body turns to where the player looks, slithers that way
 * at its sprint speed whatever keys are held, and strikes; only the strike's dart tests for a target (see `biteDirection`).
 * With `turnInPlaceAboveDeg` a standing animal turns on the spot before it walks off in a new direction, and with
 * `jumpForwardSpeed` its jump carries it forward. With `jumpWindupSeconds` it crouches before
 * a jump, and with `jumpLandSeconds` it stays put after landing from one. With `jumpCharge` the fire button aims a leap
 * while the body keeps moving with the keys: the client sets its distance (`jumpAim`) and the view its heading (`yaw`), and
 * on release the body crouches (`jumpCharge.windupSeconds`), turns to that heading and leaps; Space stays the plain jump
 * and is ignored while aiming.
 * The leap reports `leapWindup` and `leapLand` where the plain jump reports `windup` and `land`. With `canJump` false
 * Space does nothing.
 */
export function createWalker(deps: LocomotionDeps): Locomotion {
  const { spec } = deps;
  const sim = createPlayerSim({ world: deps.world, config: spec.ground, spawn: deps.spawn, bounds: deps.bounds, ...(deps.owner === undefined ? {} : { owner: deps.owner }) });
  const bite = spec.bite;
  const maxTurn = (((spec.turnRateDegPerSec ?? WALK_TURN_RATE_DEG) * Math.PI) / 180) / spec.ground.fixedStepHz;
  const turnFirst = spec.turnInPlaceAboveDeg === undefined ? undefined : (spec.turnInPlaceAboveDeg * Math.PI) / 180;
  const jumpForward = spec.jumpForwardSpeed ?? 0;
  const landTicks = Math.round((spec.jumpLandSeconds ?? 0) * spec.ground.fixedStepHz);
  /** True from a jump until the body is back on the ground. */
  let jumping = false;
  /** Steps left of the landing, in which the keys are ignored. */
  let landLeft = 0;
  const windupTicks = Math.round((spec.jumpWindupSeconds ?? 0) * spec.ground.fixedStepHz);
  /** Steps left of the crouch before a jump, in which the keys are ignored. */
  let windupLeft = 0;
  const hz = spec.ground.fixedStepHz;
  const aim = spec.jumpCharge;
  const nearest = aim === undefined ? 0 : flatJumpDistance(spec, 0);
  const leapLandTicks = Math.round((aim?.landSeconds ?? 0) * hz);
  const leapWindupTicks = Math.round((aim?.windupSeconds ?? 0) * hz);
  const tapTicks = Math.round(TAP_SECONDS * hz);
  /** True from a press of the fire button while it stays held: the leap is aimed, and the body keeps moving. */
  let charging = false;
  /** The fire button was held on the last step, so a press is told from a hold (a leap form only). */
  let leapFireHeld = false;
  /** True from the release of an aimed leap until its landing ends: the crouch, the air and the landing are the leap's. */
  let leaping = false;
  /** Heading of the leap, from the view at the release. */
  let leapYaw = 0;
  /** Share of the full charge of the leap under way (aiming, crouching to take off, or in the air); undefined for a plain jump. */
  let jumpCharge: number | undefined;
  const plainUpSpeed = Math.sqrt(2 * spec.ground.gravity * spec.ground.jumpHeight);
  let yaw = 0;
  let pitch = 0;
  /** +1 while turning on the spot to the left (yaw grows), -1 to the right, 0 otherwise. */
  let turning = 0;
  let walking = false;
  let running = false;
  /** True from the release of a bite until its strike ends. */
  let biting = false;
  let lungeYaw = 0;
  /** Metres the bite's travel has still to slither. */
  let travelLeft = 0;
  /** Steps the travel has run, and the most it may run (it ends early when something blocks the body). */
  let travelTicks = 0;
  let travelMaxTicks = 0;
  /** Steps since the strike clip began; -1 while the body is still only travelling. */
  let strikeTick = -1;
  /** False once the strike has reached a target. */
  let biteHit = false;

  const biteCharge = bite?.charge;
  /** Metres the plain bite's lunge carries the head: sprint speed for the lunge time. */
  const plainLunge = bite === undefined ? 0 : spec.ground.sprintSpeed * bite.lungeSeconds;
  const maxLunge = Math.max(plainLunge, biteCharge?.maxLungeMeters ?? plainLunge);
  const hitFromTicks = bite === undefined ? 0 : Math.round(bite.strike.hitFromSeconds * hz);
  const hitToTicks = bite === undefined ? 0 : Math.round(bite.strike.hitToSeconds * hz);
  const strikeTicks = bite === undefined ? 0 : Math.round(bite.strike.seconds * hz);
  /** The strike clip starts this far before the travel ends, so its draw-back plays on the move and the dart lands at the stop. */
  const windupMetres = spec.ground.sprintSpeed * (bite?.strike.hitFromSeconds ?? 0);
  /** Steps the body needs to reach sprint speed: a slower step after them means something blocks it. */
  const rampTicks = Math.ceil((spec.ground.sprintSpeed / spec.ground.groundAcceleration) * hz) + 1;
  /** True from a press of the bite button while it stays held: the strike is aimed. */
  let biteCharging = false;
  /** The fire button was held on the last step, so a press is told from a hold. */
  let fireHeld = false;
  let biteHeldTicks = 0;
  /** Metres the aimed strike will travel before it strikes. */
  let biteAimMeters = 0;

  const stopBite = (): void => {
    biting = false;
    strikeTick = -1;
    biteCharging = false;
  };

  return {
    get state(): PlayerState {
      return sim.state;
    },
    get motion(): string {
      if (biting) return strikeTick >= 0 ? 'bite' : 'run';
      if (!spec.turnsToMove) return '';
      if (windupLeft > 0) return leaping ? 'leapWindup' : 'windup';
      if (landLeft > 0) return leaping ? 'leapLand' : 'land';
      if (turning !== 0) return turning > 0 ? 'turnLeft' : 'turnRight';
      return running ? 'run' : walking ? 'walk' : 'stand';
    },
    get facing() {
      return { yaw, pitch };
    },
    get jumpCharge(): number | undefined {
      return jumpCharge;
    },
    diveActive: false,
    diveAiming: false,
    diveTarget: undefined,
    get biteActive(): boolean {
      return biting;
    },
    get biteDirection(): Vec3 | undefined {
      const darting = biting && !biteHit && strikeTick >= hitFromTicks && strikeTick < hitToTicks;
      return darting ? { x: -Math.sin(lungeYaw), y: 0, z: -Math.cos(lungeYaw) } : undefined;
    },
    endBite(): void {
      biteHit = true;
    },
    get biteAim(): number | undefined {
      return biteCharging ? biteAimMeters : undefined;
    },
    step(pressed: InputFrame): PlayerState {
      // A form that cannot jump ignores Space; its own leap still leaves the ground through the crouch below.
      const input = spec.canJump === false ? { ...pressed, jump: false } : pressed;
      if (bite !== undefined) {
        // The fire button is the bite and Space stays the jump. With a charge, holding the button aims and letting go bites.
        const ready = deps.biteCooldown === undefined || deps.biteCooldown.ticksLeft === 0;
        const startLunge = (heading: number, metres: number): void => {
          biting = true;
          lungeYaw = heading;
          travelLeft = metres;
          travelTicks = 0;
          travelMaxTicks = Math.ceil((metres / spec.ground.sprintSpeed) * hz) + rampTicks;
          strikeTick = -1;
          biteHit = false;
          turning = 0;
          deps.biteCooldown?.start();
        };
        const pressed = input.fire && !fireHeld;
        fireHeld = input.fire;
        if (pressed && !biting && !biteCharging && ready && sim.state.grounded) {
          if (biteCharge === undefined) startLunge(input.yaw, plainLunge);
          else {
            biteCharging = true;
            biteHeldTicks = 0;
          }
        }
        if (biteCharging) {
          if (input.fire) {
            // The client aims the strike; the body keeps moving with the keys meanwhile.
            biteAimMeters = Math.max(plainLunge, Math.min(maxLunge, input.biteAim ?? plainLunge));
            biteHeldTicks = Math.min(biteHeldTicks + 1, tapTicks + 1);
          } else {
            biteCharging = false;
            // Let go in the air: no bite, and it stays ready. A quick click bites at the plain distance.
            if (sim.state.grounded) startLunge(input.yaw, biteHeldTicks > tapTicks ? biteAimMeters : plainLunge);
          }
        }
        if (biting) {
          if (strikeTick < 0 && (travelLeft <= windupMetres || travelTicks >= travelMaxTicks)) strikeTick = 0;
          // The body slithers until the dart starts or it has gone the whole way, less the distance it needs to brake.
          const from = sim.state.position;
          const braking = (sim.state.velocity.x ** 2 + sim.state.velocity.z ** 2) / (2 * spec.ground.groundAcceleration);
          const moving = travelLeft > braking && strikeTick < hitFromTicks;
          const lunged = sim.step({ ...input, moveX: 0, moveZ: moving ? 1 : 0, yaw: lungeYaw, sprint: moving, aim: false, jump: false });
          const moved = Math.hypot(lunged.position.x - from.x, lunged.position.z - from.z);
          travelLeft -= moved;
          travelTicks += 1;
          // Blocked (a rock, a tree, the target's own body): strike from here at once.
          if (moving && strikeTick < 0 && travelTicks > rampTicks && moved < (0.25 * spec.ground.sprintSpeed) / hz) strikeTick = 0;
          if (strikeTick >= 0) strikeTick += 1;
          if (strikeTick >= strikeTicks) stopBite();
          yaw = lungeYaw;
          pitch = 0;
          return lunged;
        }
      }
      const before = sim.state;
      let frame = input;
      const idle = windupLeft === 0 && landLeft === 0 && !jumping && before.grounded;
      if (aim !== undefined) {
        // The fire button aims the leap: a press on the ground starts it, the client's aim sets the distance, letting go leaps.
        const pressed = input.fire && !leapFireHeld;
        leapFireHeld = input.fire;
        const leapReady = deps.leapCooldown === undefined || deps.leapCooldown.ticksLeft === 0;
        if (pressed && idle && !charging && leapReady) {
          charging = true;
          jumpCharge = 0;
        }
        if (charging) {
          if (!before.grounded) {
            // Walked or knocked off the ground while aiming: no leap.
            charging = false;
            jumpCharge = undefined;
          } else if (input.fire) {
            jumpCharge = chargeForDistance(spec, input.jumpAim ?? nearest);
          } else {
            // Let go: the crouch, the turn to the aim and the leap follow.
            charging = false;
            leaping = true;
            leapYaw = input.yaw;
            windupLeft = leapWindupTicks + 1;
            deps.leapCooldown?.start();
          }
        }
      }
      // Space is the plain jump; while a leap is aimed it does nothing.
      if (idle && !charging && windupLeft === 0 && windupTicks > 0 && input.jump) windupLeft = windupTicks + 1;
      if (windupLeft > 0) {
        // Crouching: stand still (a leap turns to its heading meanwhile), and jump on the last step of the crouch.
        windupLeft -= 1;
        if (leaping) yaw = windupLeft === 0 ? leapYaw : turnToward(yaw, leapYaw, maxTurn);
        turning = 0;
        frame = { ...input, moveX: 0, moveZ: 0, jump: windupLeft === 0 };
      } else if (landLeft > 0) {
        landLeft -= 1;
        frame = { ...input, moveX: 0, moveZ: 0, jump: false };
      } else {
        // Aiming a leap, the body still walks; only the release leaps.
        if (charging) frame = { ...input, jump: false };
        if (spec.turnsToMove && turnFirst !== undefined) {
          const wish = wishYaw(frame);
          const standing = before.grounded && Math.hypot(before.velocity.x, before.velocity.z) < WALK_SPEED;
          const delta = wish === undefined ? 0 : angleTo(yaw, wish);
          if (wish !== undefined && standing && (turning !== 0 || Math.abs(delta) > turnFirst) && Math.abs(delta) > maxTurn) {
            // Turn on the spot first: the keys do not move the body until it faces about the right way.
            turning = Math.sign(delta);
            yaw = turnToward(yaw, wish, maxTurn);
            frame = { ...frame, moveX: 0, moveZ: 0 };
          } else {
            turning = 0;
          }
        }
      }
      let state = sim.step(frame);
      if (frame.jump && before.grounded && state.velocity.y > 0) jumping = true;
      else if (jumping && state.grounded) {
        jumping = false;
        landLeft = leaping ? leapLandTicks : landTicks;
      }
      // The charge belongs to one leap: it ends with the landing, or if the crouch ended without leaving the ground.
      if (!jumping && windupLeft === 0 && !charging) jumpCharge = undefined;
      if (!jumping && windupLeft === 0 && landLeft === 0) leaping = false;
      const launched = frame.jump && before.grounded && state.velocity.y > 0;
      if (launched && (jumpForward > 0 || leaping)) {
        // The jump carries the body forward, where it faces, at least at its (charged) forward speed, and a charge lifts it higher.
        const launch = leaping ? chargedLaunch(spec, jumpCharge ?? 0) : { forwardSpeed: jumpForward, upSpeed: plainUpSpeed };
        const forward = directionOf(yaw, 0);
        const speed = Math.max(launch.forwardSpeed, forward.x * state.velocity.x + forward.z * state.velocity.z);
        state = sim.placeAt(state.position, { x: forward.x * speed, y: state.velocity.y + launch.upSpeed - plainUpSpeed, z: forward.z * speed });
      }
      if (spec.turnsToMove) {
        const speed = Math.hypot(state.velocity.x, state.velocity.z);
        walking = speed > WALK_SPEED;
        running = speed > spec.ground.moveSpeed * RUN_SHARE;
        if (walking && turning === 0) yaw = turnToward(yaw, Math.atan2(-state.velocity.x, -state.velocity.z), maxTurn);
        pitch = 0;
      } else {
        yaw = input.yaw;
        pitch = input.pitch;
      }
      return state;
    },
    enter(feet: Vec3, heading: number): PlayerState {
      yaw = heading;
      pitch = 0;
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      charging = false;
      leaping = false;
      // A button still held from before (a shot as the soldier) must be let go before it aims a leap.
      leapFireHeld = true;
      jumpCharge = undefined;
      walking = false;
      running = false;
      stopBite();
      return sim.placeAt(feet);
    },
    endDive(): void {},
    respawn(): PlayerState {
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      charging = false;
      leaping = false;
      // A button still held from before (a shot as the soldier) must be let go before it aims a leap.
      leapFireHeld = true;
      jumpCharge = undefined;
      walking = false;
      running = false;
      stopBite();
      return sim.respawn();
    },
    respawnAt(feet: Vec3): PlayerState {
      turning = 0;
      jumping = false;
      landLeft = 0;
      windupLeft = 0;
      charging = false;
      leaping = false;
      // A button still held from before (a shot as the soldier) must be let go before it aims a leap.
      leapFireHeld = true;
      jumpCharge = undefined;
      walking = false;
      running = false;
      stopBite();
      return sim.respawnAt(feet);
    },
  };
}
