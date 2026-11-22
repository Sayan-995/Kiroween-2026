import type { InputFrame, Vec3 } from '@game2/contracts';

/** All times are in fixed steps and all angles in radians, so the brain replays the same way every time. */
export interface NpcBrainConfig {
  /** Largest heading change per step. */
  readonly turnRatePerTick: number;
  /** Closer than this (metres) the NPC backs away. */
  readonly engageMin: number;
  /** Farther than this the NPC walks toward the target. Between the two it holds and strafes. */
  readonly engageMax: number;
  /** Longest shot, in metres. */
  readonly fireRange: number;
  /** The NPC fires only when it points within this angle of the target. */
  readonly fireArc: number;
  /** Steps between two changes of strafe direction. */
  readonly strafePeriodTicks: number;
  /** A burst is `burstTicks` of fire followed by `pauseTicks` without fire. */
  readonly burstTicks: number;
  readonly pauseTicks: number;
  /** Every this many steps the NPC checks that it made progress while trying to move. */
  readonly stuckCheckTicks: number;
  /** Less horizontal distance than this (metres) over a check counts as stuck. */
  readonly stuckMinProgress: number;
  /** How long the NPC sidesteps and jumps to free itself. */
  readonly unstickTicks: number;
  /** Height above the feet that the NPC aims at on its target, in metres. */
  readonly aimHeight: number;
  /** Height of the NPC's own eyes above its feet, in metres. */
  readonly eyeHeight: number;
}

export const DEFAULT_NPC_BRAIN_CONFIG: NpcBrainConfig = Object.freeze({
  turnRatePerTick: 0.07,
  engageMin: 9,
  engageMax: 22,
  fireRange: 80,
  fireArc: 0.1,
  strafePeriodTicks: 75,
  burstTicks: 48,
  pauseTicks: 42,
  stuckCheckTicks: 30,
  stuckMinProgress: 0.6,
  unstickTicks: 50,
  aimHeight: 1.2,
  eyeHeight: 1.62,
});

/** What the brain sees. The caller measures it, so the brain needs no physics world. */
export interface Perception {
  readonly tick: number;
  /** Own feet position. */
  readonly position: Vec3;
  /** Own heading. */
  readonly yaw: number;
  /** Feet position of the target. */
  readonly target: Vec3;
  /** Height above the target's feet that is aimed at. Without it the config's `aimHeight` is used. */
  readonly aimHeight?: number;
  readonly hasLineOfSight: boolean;
}

export interface NpcIntent {
  /** Input for the movement and weapon simulations, with the new heading in `yaw`. */
  readonly frame: InputFrame;
  /** Aim angle toward the target. Positive looks up. */
  readonly pitch: number;
}

export interface NpcBrain {
  think(perception: Perception): NpcIntent;
  /** Forgets the stuck detection and the strafe state. */
  reset(): void;
}

const TWO_PI = Math.PI * 2;
const MAX_PITCH = 1.2;

function wrapAngle(angle: number): number {
  let a = angle % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  else if (a < -Math.PI) a += TWO_PI;
  return a;
}

/**
 * Chooses what the NPC does each step: face the target, close in or back off to a firing distance,
 * strafe while holding it, fire in bursts when it can see the target, and jump or sidestep when stuck.
 * The output is an ordinary InputFrame, the same input a player produces.
 */
export function createNpcBrain(config: NpcBrainConfig): NpcBrain {
  let strafeFlip = 1;
  let anchor: { x: number; z: number } | null = null;
  let anchorTick = 0;
  let movingTicks = 0;
  let unstickLeft = 0;

  return {
    reset(): void {
      strafeFlip = 1;
      anchor = null;
      anchorTick = 0;
      movingTicks = 0;
      unstickLeft = 0;
    },

    think(p: Perception): NpcIntent {
      const dx = p.target.x - p.position.x;
      const dz = p.target.z - p.position.z;
      const distance = Math.hypot(dx, dz);

      // Turn toward the target at a limited rate. Forward at yaw 0 is -Z.
      const wanted = distance > 1e-6 ? Math.atan2(-dx, -dz) : p.yaw;
      const error = wrapAngle(wanted - p.yaw);
      const turn = Math.max(-config.turnRatePerTick, Math.min(config.turnRatePerTick, error));
      const yaw = wrapAngle(p.yaw + turn);
      const remaining = Math.abs(error - turn);

      const dy = p.target.y + (p.aimHeight ?? config.aimHeight) - (p.position.y + config.eyeHeight);
      const pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, Math.atan2(dy, Math.max(distance, 1e-6))));

      // Where to move.
      let moveZ: -1 | 0 | 1 = 0;
      let moveX: -1 | 0 | 1 = 0;
      const inBand = p.hasLineOfSight && distance <= config.engageMax;
      if (!p.hasLineOfSight || distance > config.engageMax) moveZ = 1;
      else if (distance < config.engageMin) moveZ = -1;
      if (inBand) {
        const phase = Math.floor(p.tick / config.strafePeriodTicks) % 2 === 0 ? 1 : -1;
        moveX = (phase * strafeFlip) as -1 | 1;
      }

      // Stuck detection: trying to move for a whole check window but hardly getting anywhere.
      if (anchor === null) {
        anchor = { x: p.position.x, z: p.position.z };
        anchorTick = p.tick;
        movingTicks = 0;
      }
      if (moveZ !== 0 || moveX !== 0) movingTicks += 1;
      let jump = false;
      if (p.tick - anchorTick >= config.stuckCheckTicks) {
        const progress = Math.hypot(p.position.x - anchor.x, p.position.z - anchor.z);
        const tried = movingTicks >= config.stuckCheckTicks * 0.8;
        if (tried && progress < config.stuckMinProgress && unstickLeft === 0) {
          unstickLeft = config.unstickTicks;
          strafeFlip = -strafeFlip;
          jump = true;
        }
        anchor = { x: p.position.x, z: p.position.z };
        anchorTick = p.tick;
        movingTicks = 0;
      }
      if (unstickLeft > 0) {
        unstickLeft -= 1;
        moveX = strafeFlip as -1 | 1;
        if (unstickLeft === Math.floor(config.unstickTicks / 2)) jump = true;
      }

      const cycle = config.burstTicks + config.pauseTicks;
      const fire = p.hasLineOfSight && distance <= config.fireRange && remaining <= config.fireArc && p.tick % cycle < config.burstTicks;
      // Stand and shoot: the NPC plants its feet for the length of a burst and moves in the pauses.
      // Freeing itself from an obstacle comes first.
      if (fire && unstickLeft === 0) {
        moveX = 0;
        moveZ = 0;
      }

      return { frame: { moveX, moveZ, jump, yaw, sprint: false, aim: false, fire, reload: false, pitch, transform: false }, pitch };
    },
  };
}
