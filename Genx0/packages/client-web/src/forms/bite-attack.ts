import type { ActorId, HitResult, PhysicsWorld, PlayerState, Vec3 } from '@game2/contracts';
import { REFERENCE_ACTOR_HEIGHT, findActorHit } from '@game2/sim';
import type { BiteConfig, FormedPlayerSim, FormRegistry } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';

export interface BiteAttackDeps {
  readonly sim: FormedPlayerSim;
  readonly registry: FormRegistry;
  readonly actors: () => ActorRegistry | undefined;
  readonly selfId: ActorId;
  /** The static world: a bite does not reach through rock, trees or walls. */
  readonly world: Pick<PhysicsWorld, 'raycast'>;
  /** Told on the step the strike reaches a character, before anyone has accepted it: the biter's own feel of the hit. */
  readonly onContact?: (target: ActorId) => void;
  /** Told when a bite reached a character and the character (or the room) accepted it. */
  readonly onBite?: (target: ActorId) => void;
}

export interface BiteAttack {
  /** Tests the strike of the last fixed step. Does nothing unless the strike's dart runs and has not hit yet. */
  step(previous: PlayerState, current: PlayerState): void;
  /**
   * The character a bite from `feet` toward heading `yaw` would reach now, if any. The aim marker uses it to show
   * whether a bite would land.
   */
  preview(feet: Vec3, yaw: number): ActorId | undefined;
}

/**
 * Half the width of the bite, in metres, added around every target's hit volumes: the head is not a line, and without it
 * another snake had to be within a hand's breadth of the line to be reached.
 */
const BITE_HALF_WIDTH = 0.15;

/** The snake rears up to three times its bite height as it strikes: a soldier's legs, but not his chest. */
const MAX_STRIKE_LEVEL = 3;

/**
 * The snake's bite hurts the first living character in front of its head and leaves venom in it. As with a rifle shot,
 * the biter's client decides that it reached the target and reports it to the target's feed: the NPC takes it at once,
 * a remote player's feed sends it to the room, whose bite rule decides the damage and starts the venom.
 */
export function createBiteAttack(deps: BiteAttackDeps): BiteAttack {
  const { sim, registry, selfId, world } = deps;
  const ray = { x: 0, y: 0, z: 0 };
  const head = { x: 0, y: 0, z: 0 };
  const sight = { x: 0, y: 0, z: 0 };

  /**
   * The nearest character within `reach` of `feet` along `direction` that nothing solid hides. Each target is tested at
   * the height of the middle of its body, as far as the snake can rear, so a snake is bitten low and a soldier higher up.
   */
  const reached = (actors: ActorRegistry, bite: BiteConfig, feet: Vec3, direction: Vec3, reach: number): ActorId | undefined => {
    const own = registry.spec(sim.form).heightMeters;
    const lowest = own * bite.heightRatio;
    let best: { id: ActorId; distance: number } | undefined;
    for (const snapshot of actors.snapshots()) {
      if (snapshot.id === selfId || !snapshot.alive) continue;
      // Someone on a ledge above or below is out of reach, as for Kong's slam.
      if (Math.abs(snapshot.position.y - feet.y) > own) continue;
      const k = snapshot.height / REFERENCE_ACTOR_HEIGHT;
      const box = registry.hitboxFor(snapshot.form);
      const middle = ((box.bodyBottom + box.bodyTop) / 2) * k;
      ray.x = feet.x;
      ray.y = snapshot.position.y + Math.max(lowest, Math.min(lowest * MAX_STRIKE_LEVEL, middle));
      ray.z = feet.z;
      const pad = BITE_HALF_WIDTH / k;
      const hitbox = { ...box, bodyRadius: box.bodyRadius + pad, headRadius: box.headRadius + pad };
      const hit = findActorHit(ray, direction, reach, [{ id: snapshot.id, position: snapshot.position, alive: true, height: snapshot.height, hitbox }]);
      if (hit === null || (best !== undefined && best.distance <= hit.distance)) continue;
      // Something solid between the head and the bitten point (the ray itself may start in a slope below the head).
      head.x = feet.x;
      head.y = feet.y + lowest;
      head.z = feet.z;
      sight.x = hit.point.x - head.x;
      sight.y = hit.point.y - head.y;
      sight.z = hit.point.z - head.z;
      const length = Math.hypot(sight.x, sight.y, sight.z);
      if (length > 1e-3) {
        sight.x /= length;
        sight.y /= length;
        sight.z /= length;
        if (world.raycast(head, sight, length) !== null) continue;
      }
      best = { id: hit.id, distance: hit.distance };
    }
    return best?.id;
  };

  return {
    step(previous, current): void {
      const direction = sim.biteDirection;
      const bite = registry.spec(sim.form).bite;
      const actors = deps.actors();
      if (direction === undefined || bite === undefined || actors === undefined) return;
      const travelled = Math.hypot(current.position.x - previous.position.x, current.position.z - previous.position.z);
      const target = reached(actors, bite, previous.position, direction, travelled + bite.reach);
      if (target === undefined) return;
      sim.endBite();
      deps.onContact?.(target);
      // No hit marker: that belongs to the rifle. The target's health bar and the venom show the bite.
      const answer = actors.feed(target)?.reportHit({ shooter: selfId, target, part: 'body', damage: bite.damage, distanceMeters: 0, venomPerSecond: bite.venomPerSecond });
      void Promise.resolve(answer).then((result: HitResult | undefined) => {
        if (result?.accepted === true) deps.onBite?.(target);
      });
    },
    preview(feet, yaw): ActorId | undefined {
      const bite = registry.spec(sim.form).bite;
      const actors = deps.actors();
      if (bite === undefined || actors === undefined) return undefined;
      return reached(actors, bite, feet, { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) }, bite.reach + (sim.biteAim ?? lungeLength(registry, sim, bite)));
    },
  };
}

/** About how far the travel carries the head: the form's sprint speed for the plain lunge's time. */
function lungeLength(registry: FormRegistry, sim: FormedPlayerSim, bite: BiteConfig): number {
  return registry.spec(sim.form).ground.sprintSpeed * bite.lungeSeconds;
}
