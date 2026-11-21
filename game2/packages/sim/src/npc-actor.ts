import type {
  ActorEvent,
  ActorFeed,
  ActorId,
  ActorSnapshot,
  ActorUpdate,
  Bounds3,
  HitReport,
  HitResult,
  InputFrame,
  MovementConfig,
  PhysicsWorld,
  Vec3,
} from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';
import { findActorHit } from './hit-test.js';
import type { ActorHitbox } from './hit-test.js';
import { createNpcBrain } from './npc-brain.js';
import type { NpcBrainConfig } from './npc-brain.js';
import { createPlayerSim } from './player-sim.js';
import { createWeaponSim } from './weapon-sim.js';
import type { WeaponConfig, WeaponSim } from './weapon-sim.js';

export interface NpcActorDeps {
  readonly id: ActorId;
  readonly world: PhysicsWorld;
  /** Movement rules. The NPC moves with the same simulation as the player, only with its own speeds. */
  readonly movement: MovementConfig;
  /** Feet position where the NPC starts and respawns. */
  readonly spawn: Vec3;
  readonly bounds: Bounds3;
  readonly weapon: WeaponConfig;
  readonly brain: NpcBrainConfig;
  readonly hitbox: ActorHitbox;
  readonly maxHealth: number;
  /** Standing height in metres. It goes into every snapshot. */
  readonly height: number;
  /** Heading the NPC has at the start. */
  readonly initialYaw: number;
  /** Longest shot in metres. */
  readonly shotRange: number;
  /** Largest angle (radians) a bullet may miss its aim point by. */
  readonly maxSpread: number;
  /** What the NPC fights, or null when there is nothing to fight. Read once per step. */
  readonly target: () => NpcTarget | null;
}

/** The body the NPC aims at and tests its bullets against. A soldier and an eagle differ in all four values. */
export interface NpcTarget {
  /** Feet position (the origin of the character). */
  readonly position: Vec3;
  /** Height above `position` that is aimed at, in metres. */
  readonly aimHeight: number;
  /** Standing height in metres. */
  readonly height: number;
  readonly hitbox: ActorHitbox;
}

export interface NpcActor extends ActorFeed {
  readonly snapshot: ActorSnapshot;
  /** Puts the NPC back at its spawn with full health. */
  respawn(): void;
}

/** After a shot the snapshot keeps `firing` set for this many steps. */
const FIRING_HOLD_TICKS = 14;
/** Spread uses the golden angle and the golden ratio, so shots cover the cone evenly without any random numbers. */
const GOLDEN_ANGLE = 2.399963229728653;
const GOLDEN_RATIO_FRACTION = 0.618033988749895;
/** Line of sight stops a little before the target so that its own body does not block. */
const SIGHT_MARGIN = 0.4;

const IDLE_FRAME = (yaw: number): InputFrame => ({
  moveX: 0,
  moveZ: 0,
  jump: false,
  yaw,
  sprint: false,
  aim: false,
  fire: false,
  reload: false,
  pitch: 0,
  transform: false,
});

function normalize(v: Vec3): Vec3 {
  const length = Math.hypot(v.x, v.y, v.z);
  return length < 1e-9 ? { x: 0, y: 0, z: -1 } : { x: v.x / length, y: v.y / length, z: v.z / length };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

/** An NPC fighter. A pure simulation: it needs a physics world and a target position, nothing else. */
export function createNpcActor(deps: NpcActorDeps): NpcActor {
  const { id, world, hitbox, maxHealth } = deps;
  const sim = createPlayerSim({ world, config: deps.movement, spawn: deps.spawn, bounds: deps.bounds, owner: id });
  const brain = createNpcBrain(deps.brain);
  let weapon: WeaponSim = createWeaponSim(deps.weapon);
  let health = maxHealth;
  let alive = true;
  let yaw = deps.initialYaw;
  let pitch = 0;
  let lastShotTick = -Infinity;
  let pending: ActorEvent[] = [];
  /** Health the venom of a bite takes every second; 0 while the NPC is not poisoned. It has no kit, so only death or a respawn cures it. */
  let venomPerSecond = 0;
  let venomTicks = 0;
  const ticksPerSecond = Math.max(1, Math.round(deps.movement.fixedStepHz));

  /** Takes health and reports it; the NPC dies at 0. */
  function takeHealth(amount: number): void {
    const taken = Math.min(health, amount);
    health -= taken;
    pending.push({ kind: 'damaged', actor: id, amount: taken, health });
    if (health <= 0) {
      alive = false;
      venomPerSecond = 0;
      pending.push({ kind: 'died', actor: id });
    }
  }

  function lineOfSight(eye: Vec3, aimPoint: Vec3): boolean {
    const direction = normalize({ x: aimPoint.x - eye.x, y: aimPoint.y - eye.y, z: aimPoint.z - eye.z });
    const distance = Math.hypot(aimPoint.x - eye.x, aimPoint.y - eye.y, aimPoint.z - eye.z);
    const hit = world.raycast(eye, direction, distance);
    return hit === null || hit.distance >= distance - SIGHT_MARGIN;
  }

  /** Builds the bullet for one shot: a ray from the eyes toward the target, bent by a fixed spread pattern. */
  function fireBullet(eye: Vec3, aimPoint: Vec3, target: NpcTarget, shotIndex: number): ActorEvent {
    const toTarget = normalize({ x: aimPoint.x - eye.x, y: aimPoint.y - eye.y, z: aimPoint.z - eye.z });
    const right = normalize(cross(toTarget, { x: 0, y: 1, z: 0 }));
    const up = cross(right, toTarget);
    const angle = shotIndex * GOLDEN_ANGLE;
    const size = deps.maxSpread * ((shotIndex * GOLDEN_RATIO_FRACTION) % 1);
    const direction = normalize({
      x: toTarget.x + (right.x * Math.cos(angle) + up.x * Math.sin(angle)) * size,
      y: toTarget.y + (right.y * Math.cos(angle) + up.y * Math.sin(angle)) * size,
      z: toTarget.z + (right.z * Math.cos(angle) + up.z * Math.sin(angle)) * size,
    });
    const worldHit = world.raycast(eye, direction, deps.shotRange);
    const reach = worldHit === null ? deps.shotRange : worldHit.distance;
    const targetHit = findActorHit(eye, direction, reach, [{ id: 'target', position: target.position, alive: true, height: target.height, hitbox: target.hitbox }], hitbox);
    const distance = targetHit !== null ? targetHit.distance : reach;
    return {
      kind: 'shot',
      actor: id,
      origin: eye,
      direction,
      end: { x: eye.x + direction.x * distance, y: eye.y + direction.y * distance, z: eye.z + direction.z * distance },
      worldHit: targetHit === null ? worldHit : null,
      hitTarget: targetHit !== null,
    };
  }

  function buildSnapshot(): ActorSnapshot {
    const state = sim.state;
    const weaponState = weapon.state;
    return Object.freeze({
      id,
      tick: state.tick,
      position: state.position,
      velocity: state.velocity,
      height: deps.height,
      yaw,
      pitch,
      grounded: state.grounded,
      health,
      maxHealth,
      alive,
      firing: alive && state.tick - lastShotTick < FIRING_HOLD_TICKS,
      reloading: alive && weaponState.phase === 'reloading',
      respawns: state.respawns,
      form: SOLDIER_FORM,
      motion: '',
    });
  }

  function step(): ActorUpdate {
    if (alive && venomPerSecond > 0) {
      venomTicks += 1;
      if (venomTicks >= ticksPerSecond) {
        venomTicks = 0;
        takeHealth(venomPerSecond);
      }
    }
    const events = pending;
    pending = [];
    const before = sim.state;
    const eye: Vec3 = { x: before.position.x, y: before.position.y + deps.brain.eyeHeight, z: before.position.z };
    const target = alive ? deps.target() : null;

    let frame: InputFrame = IDLE_FRAME(yaw);
    let aimPoint: Vec3 | null = null;
    if (target !== null) {
      aimPoint = { x: target.position.x, y: target.position.y + target.aimHeight, z: target.position.z };
      const intent = brain.think({
        tick: before.tick,
        position: before.position,
        yaw,
        target: target.position,
        aimHeight: target.aimHeight,
        hasLineOfSight: lineOfSight(eye, aimPoint),
      });
      frame = intent.frame;
      pitch = intent.pitch;
      yaw = frame.yaw;
    }

    const after = sim.step(frame);
    if (alive && target !== null && aimPoint !== null) {
      const result = weapon.step(frame);
      for (const event of result.events) {
        if (event !== 'shot') continue;
        lastShotTick = after.tick;
        events.push(fireBullet({ x: after.position.x, y: after.position.y + deps.brain.eyeHeight, z: after.position.z }, aimPoint, target, result.state.shotsFired));
      }
    }
    return { snapshot: buildSnapshot(), events };
  }

  return {
    id,
    get snapshot(): ActorSnapshot {
      return buildSnapshot();
    },
    step,
    reportHit(hit: HitReport): HitResult {
      const venom = hit.venomPerSecond ?? 0;
      if (!alive || hit.target !== id || (hit.damage <= 0 && venom <= 0)) return { accepted: false };
      if (hit.damage > 0) takeHealth(hit.damage);
      // A second bite keeps the rhythm of the venom that is already working.
      if (alive && venom > 0) {
        if (venomPerSecond === 0) venomTicks = 0;
        venomPerSecond = Math.max(venomPerSecond, venom);
      }
      return { accepted: true };
    },
    respawn(): void {
      sim.respawn();
      weapon = createWeaponSim(deps.weapon);
      brain.reset();
      health = maxHealth;
      alive = true;
      venomPerSecond = 0;
      venomTicks = 0;
      pitch = 0;
      lastShotTick = -Infinity;
      pending = [{ kind: 'respawned', actor: id }];
    },
  };
}
