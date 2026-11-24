import type { InputFrame, PlayerState, Vec3 } from '@game2/contracts';
import { createPlayerSim } from '../player-sim.js';
import { chargedLaunch, flatJumpDistance } from './charged-jump.js';
import type { Locomotion, LocomotionDeps } from './locomotion.js';
import { directionOf } from './vec.js';

/** How fast an animal turns to face where it walks, in degrees per second, unless its form sets `turnRateDegPerSec`. */
const WALK_TURN_RATE_DEG = 540;
/** Horizontal speed above which the body counts as walking. */
const WALK_SPEED = 0.15;
/** Above this share of the walking speed the body counts as running (it is sprinting). */
const RUN_SHARE = 1.2;
/** Holding the jump key longer than this is a charge; a shorter press is a tap, the plain jump. */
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
 * A form with a bite uses Space for it, never for a jump: the body turns to where the player looks and lunges that way
 * at its sprint speed, whatever keys are held, while the bite tests for a target in front of the head (see `biteDirection`).
 * With `turnInPlaceAboveDeg` a standing animal turns on the spot before it walks off in a new direction, and with
 * `jumpForwardSpeed` its jump carries it forward. With `jumpWindupSeconds` it crouches before
 * a jump, and with `jumpLandSeconds` it stays put after landing from one. With `jumpCharge` it stands still while the key
 * is held and the movement keys aim the jump (W and S farther and closer, A and D turn it on the spot), and the crouch
 * and jump follow once the key is let go; a tap is the plain jump.
 */
export function createWalker(deps: LocomotionDeps): Locomotion {
  const { spec } = deps;
  const sim = createPlayerSim({ world: deps.world, config: spec.ground, spawn: deps.spawn, bounds: deps.bounds, ...(deps.owner === undefined ? {} : { owner: deps.owner }) });
  const bite = spec.bite;
  const lungeTicks = bite === undefined ? 0 : Math.max(1, Math.round(bite.lungeSeconds * spec.ground.fixedStepHz));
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
  /** Metres between the plain jump's landing and the farthest one: W and S move the charge by aim speed over this. */
  const reach = aim === undefined ? 0 : Math.max(0.1, flatJumpDistance(spec, 1) - nearest);
  const tapTicks = Math.round(TAP_SECONDS * hz);

  /** True from a press while the key stays held: the body stands and the jump charges. */
  let charging = false;
  let heldTicks = 0;
  /** Share of the full charge of the jump under way (charging, crouching to take off, or in the air); undefined for a tap. */
  let jumpCharge: number | undefined;
  const plainUpSpeed = Math.sqrt(2 * spec.ground.gravity * spec.ground.jumpHeight);
  let yaw = 0;
  let pitch = 0;
  /** +1 while turning on the spot to the left (yaw grows), -1 to the right, 0 otherwise. */
  let turning = 0;
  let walking = false;
  let running = false;
  /** Fixed steps left of the lunge; 0 when no bite runs. */
  let lungeLeft = 0;
  let lungeYaw = 0;
  /** False once the running bite has reached a target. */
  let biteLive = false;

  const biteCharge = bite?.charge;
  /** Metres the plain bite's lunge carries the head: sprint speed for the lunge time. */
  const plainLunge = bite === undefined ? 0 : spec.ground.sprintSpeed * bite.lungeSeconds;
  const maxLunge = Math.max(plainLunge, biteCharge?.maxLungeMeters ?? plainLunge);
  /** True from a bite press while the key stays held: the body stands and the strike is aimed. */
  let biteCharging = false;
  let biteHeldTicks = 0;
  /** Metres of lunge the aimed strike will carry the head. */
  let biteAimMeters = 0;

  const stopBite = (): void => {
    lungeLeft = 0;
    biteLive = false;
    biteCharging = false;
  };

  return {
    get state(): PlayerState {
      return sim.state;
    },
    get motion(): string {
      if (lungeLeft > 0) return 'bite';
      if (!spec.turnsToMove) return '';
      if (windupLeft > 0) return 'windup';
      if (landLeft > 0) return 'land';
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
    diveDirection: undefined,
    get biteActive(): boolean {
      return lungeLeft > 0;
    },
    get biteDirection(): Vec3 | undefined {
      return lungeLeft > 0 && biteLive ? { x: -Math.sin(lungeYaw), y: 0, z: -Math.cos(lungeYaw) } : undefined;
    },
    endBite(): void {
      biteLive = false;
    },
    get biteAim(): number | undefined {
      return biteCharging && biteHeldTicks > tapTicks ? biteAimMeters : undefined;
    },
    step(input: InputFrame): PlayerState {
      if (bite !== undefined) {
        // Space is the bite here. With a charged bite a tap of it is the jump.
        const ready = deps.biteCooldown === undefined || deps.biteCooldown.ticksLeft === 0;
        const startLunge = (heading: number, ticks: number): void => {
          lungeLeft = ticks;
          lungeYaw = heading;
          biteLive = true;
          turning = 0;
          deps.biteCooldown?.start();
        };
        /** A tap of the key with a charged bite: the plain jump, on this step. */
        let tapJump = false;
        if (input.jump && lungeLeft === 0 && !biteCharging && sim.state.grounded) {
          if (biteCharge !== undefined) {
            // With a charge the press first waits, as Kong's leap: a tap jumps, a hold aims the bite.
            if (input.jumpHeld === true) {
              biteCharging = true;
              biteHeldTicks = 0;
              biteAimMeters = plainLunge;
            } else {
              // Pressed and let go between two steps.
              tapJump = true;
            }
          } else if (ready) {
            startLunge(input.yaw, lungeTicks);
          }
        }
        if (biteCharging && biteCharge !== undefined) {
          if (!sim.state.grounded) {
            // Knocked off the ground while holding: no strike, and the bite is still ready.
            biteCharging = false;
          } else if (input.jumpHeld === true) {
            biteHeldTicks = Math.min(biteHeldTicks + 1, tapTicks + 1);
            if (biteHeldTicks > tapTicks) {
              if (!ready) {
                // A hold while the bite cools down aims nothing: the press is spent, and letting go does nothing.
                biteCharging = false;
              } else {
                // W and S move the strike farther and closer at aim speed. The body stands, coiled, facing where the player looks.
                biteAimMeters = Math.max(plainLunge, Math.min(maxLunge, biteAimMeters + (input.moveZ * biteCharge.aimSpeed) / hz));
                yaw = input.yaw;
                pitch = 0;
                turning = 0;
                walking = false;
                running = false;
                return sim.step({ ...input, moveX: 0, moveZ: 0, sprint: false, aim: false, jump: false, jumpHeld: false });
              }
            }
          } else {
            biteCharging = false;
            if (biteHeldTicks > tapTicks) {
              // Let go after aiming: strike. The lunge runs at sprint speed for as long as the aimed distance takes.
              startLunge(input.yaw, Math.max(lungeTicks, Math.round((biteAimMeters / spec.ground.sprintSpeed) * hz)));
            } else {
              // Let go within a tap: jump.
              tapJump = true;
            }
          }
        }
        if (lungeLeft > 0) {
          const lunged = sim.step({ ...input, moveX: 0, moveZ: 1, yaw: lungeYaw, sprint: true, aim: false, jump: false, jumpHeld: false });
          yaw = lungeYaw;
          pitch = 0;
          lungeLeft -= 1;
          if (lungeLeft === 0) biteLive = false;
          return lunged;
        }
        // Without a charge Space is only the bite; with one, a tap is the jump and nothing else of the key goes on.
        input = { ...input, jump: tapJump, jumpHeld: false };
      }
      const before = sim.state;
      let frame = input;
      if (windupLeft === 0 && !charging && windupTicks > 0 && input.jump && before.grounded && landLeft === 0) {
        heldTicks = 0;
        // A form with a charged jump stands while the key is held and crouches once it is let go; otherwise it crouches at once.
        if (aim !== undefined && input.jumpHeld === true) charging = true;
        else windupLeft = windupTicks + 1;
      }
      if (charging) {
        if (!before.grounded) {
          // Knocked off the ground while charging: no jump.
          charging = false;
          jumpCharge = undefined;
        } else if (input.jumpHeld === true) {
          heldTicks = Math.min(heldTicks + 1, tapTicks + 1);
          turning = 0;
          if (heldTicks > tapTicks && aim !== undefined) {
            // Past a tap the landing shows where the plain jump lands; the keys move it at aim speed, and it waits for the release.
            const charge = Math.max(0, Math.min(1, (jumpCharge ?? 0) + (input.moveZ * aim.aimSpeed) / hz / reach));
            jumpCharge = charge;
            // A and D swing the landing sideways at aim speed: the body turns on the spot to face it (A left, yaw grows).
            turning = -input.moveX;
            yaw += (turning * aim.aimSpeed) / hz / Math.max(1, nearest + charge * reach);
          }
        } else {
          // Let go: the whole crouch and the jump follow.
          charging = false;
          turning = 0;
          windupLeft = windupTicks + 1;
        }
      }
      if (windupLeft > 0) {
        // Crouching: stand still, and jump on the last step of the crouch.
        windupLeft -= 1;
        frame = { ...input, moveX: 0, moveZ: 0, jump: windupLeft === 0 };
      } else if (charging) {
        frame = { ...input, moveX: 0, moveZ: 0, jump: false };
      } else if (landLeft > 0) {
        landLeft -= 1;
        frame = { ...input, moveX: 0, moveZ: 0, jump: false };
      } else if (spec.turnsToMove && turnFirst !== undefined) {
        const wish = wishYaw(input);
        const standing = before.grounded && Math.hypot(before.velocity.x, before.velocity.z) < WALK_SPEED;
        const delta = wish === undefined ? 0 : angleTo(yaw, wish);
        if (wish !== undefined && standing && (turning !== 0 || Math.abs(delta) > turnFirst) && Math.abs(delta) > maxTurn) {
          // Turn on the spot first: the keys do not move the body until it faces about the right way.
          turning = Math.sign(delta);
          yaw = turnToward(yaw, wish, maxTurn);
          frame = { ...input, moveX: 0, moveZ: 0 };
        } else {
          turning = 0;
        }
      }
      let state = sim.step(frame);
      if (frame.jump && before.grounded && state.velocity.y > 0) jumping = true;
      else if (jumping && state.grounded) {
        jumping = false;
        landLeft = landTicks;
      }
      // The charge belongs to one jump: it ends with the landing, or if the crouch ended without leaving the ground.
      if (!jumping && windupLeft === 0 && !charging) jumpCharge = undefined;
      const launched = frame.jump && before.grounded && state.velocity.y > 0;
      if (launched && (jumpForward > 0 || jumpCharge !== undefined)) {
        // The jump carries the body forward, where it faces, at least at its (charged) forward speed, and a charge lifts it higher.
        const launch = chargedLaunch(spec, jumpCharge ?? 0);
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
      jumpCharge = undefined;
      walking = false;
      running = false;
      stopBite();
      return sim.respawnAt(feet);
    },
  };
}
