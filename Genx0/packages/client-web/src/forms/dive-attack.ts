import type { ActorId, PlayerState, Vec3 } from '@game2/contracts';
import { DEFAULT_RULE_NUMBERS } from '@game2/match-app';
import type { FormedPlayerSim, FormRegistry } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';
export interface DiveAttackDeps {
  readonly sim: Pick<FormedPlayerSim, 'form' | 'diveActive'>;
  readonly registry: Pick<FormRegistry, 'spec'>;
  readonly actors: () => Pick<ActorRegistry, 'snapshots' | 'feed'> | undefined;
  readonly selfId: ActorId;
}
export interface DiveAttack {
  /** Call once per fixed step, after the player has stepped. Returns where a dive ended on this step, else undefined. */
  step(current: PlayerState): Vec3 | undefined;
}
/** Metres above or below the end of the dive that a target may stand and still be hit (a slope, a body's height). */
const VERTICAL_REACH = 3;
/**
 * An aimed dive hurts every living character within its radius of where it ends, once per dive. The attacker's client
 * decides, as it does for a rifle shot: it reports each hit to the target's feed, which answers at once (an NPC) or after
 * the room has decided (a remote player).
 */
export function createDiveAttack(deps: DiveAttackDeps): DiveAttack {
  const { sim, registry, selfId } = deps;
  let wasDiving = false;
  return {
    step(current): Vec3 | undefined {
      const ended = wasDiving && !sim.diveActive;
      wasDiving = sim.diveActive;
      // A dive cut short by a change of form ends as another form, which has no dive: nothing is hurt.
      const dive = registry.spec(sim.form).dive;
      if (!ended || dive === undefined) return undefined;
      const impact = current.position;
      const actors = deps.actors();
      if (actors === undefined) return impact;
      // Like every hit it takes at most the cap of the rules. No hit marker: that belongs to the rifle.
      const damage = Math.min(dive.damage, DEFAULT_RULE_NUMBERS.maxHitDamage);
      for (const target of actors.snapshots()) {
        if (target.id === selfId || !target.alive) continue;
        if (Math.abs(target.position.y - impact.y) > VERTICAL_REACH) continue;
        if (Math.hypot(target.position.x - impact.x, target.position.z - impact.z) > dive.radius) continue;
        void actors.feed(target.id)?.reportHit({ shooter: selfId, target: target.id, part: 'body', damage, distanceMeters: 0 });
      }
      return impact;
    },
  };
}
