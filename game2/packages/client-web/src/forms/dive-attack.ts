import type { ActorId, PlayerState, Vec3 } from '@game2/contracts';
import { DEFAULT_RULE_NUMBERS } from '@game2/match-app';
import { findActorHit } from '@game2/sim';
import type { FormedPlayerSim, FormRegistry } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';

export interface DiveAttackDeps {
  readonly sim: FormedPlayerSim;
  readonly registry: FormRegistry;
  readonly actors: () => ActorRegistry | undefined;
  readonly selfId: ActorId;
}

export interface DiveAttack {
  /** Tests the path that the player took in the last fixed step. Does nothing unless a dive is running. */
  step(previous: PlayerState, current: PlayerState): void;
}

/** Share of the body height at which the dive's path is tested: the middle of the body. */
const BODY_CENTRE = 0.4;

/**
 * The dive hurts the first living character on its path. The attacker's client decides, as it does for a rifle shot:
 * it reports the hit to the target's feed, which answers at once (an NPC) or after the room has decided (a remote player).
 */
export function createDiveAttack(deps: DiveAttackDeps): DiveAttack {
  const { sim, registry, selfId } = deps;
  // The step on which a dive ends (it pulls out near the ground, or runs out of time) is tested too:
  // that last stretch is often the one that reaches the target.
  let lastDirection: Vec3 | undefined;
  return {
    step(previous, current): void {
      const direction = sim.diveDirection ?? lastDirection;
      lastDirection = sim.diveDirection;
      const dive = registry.dive();
      const actors = deps.actors();
      if (direction === undefined || dive === undefined || actors === undefined) return;

      const height = registry.spec(sim.form).heightMeters;
      const origin = { x: previous.position.x, y: previous.position.y + BODY_CENTRE * height, z: previous.position.z };
      const travelled = Math.hypot(current.position.x - previous.position.x, current.position.y - previous.position.y, current.position.z - previous.position.z);
      const targets = actors
        .snapshots()
        .filter((snapshot) => snapshot.id !== selfId)
        .map((snapshot) => ({ id: snapshot.id, position: snapshot.position, alive: snapshot.alive, height: snapshot.height, hitbox: registry.hitboxFor(snapshot.form) }));
      const hit = findActorHit(origin, direction, travelled + dive.reach, targets);
      if (hit === null) return;
      lastDirection = undefined;

      // No hit marker: that belongs to the rifle. The target's health bar shows the damage.
      // A dive hits at point-blank range; like every hit it takes at most the cap of the rules.
      const damage = Math.min(dive.damage, DEFAULT_RULE_NUMBERS.maxHitDamage);
      void actors.feed(hit.id)?.reportHit({ shooter: selfId, target: hit.id, part: 'body', damage, distanceMeters: 0 });
      sim.endDive();
    },
  };
}
