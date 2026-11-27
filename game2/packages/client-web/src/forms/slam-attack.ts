import type { ActorId, PlayerState } from '@game2/contracts';
import type { FormedPlayerSim, FormRegistry } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';
export interface SlamAttackDeps {
  readonly sim: Pick<FormedPlayerSim, 'form' | 'motion'>;
  readonly registry: Pick<FormRegistry, 'spec'>;
  readonly actors: () => Pick<ActorRegistry, 'snapshots' | 'feed'> | undefined;
  readonly selfId: ActorId;
  /** Whether the slam may hurt anyone: false where the mode forbids form attacks. The landing is still reported. */
  readonly hurts: boolean;
}
export interface SlamAttack {
  /** Call once per fixed step, after the player has stepped. True on the step a form with a slam lands from a leap. */
  step(current: PlayerState): boolean;
}
/**
 * The landing of an aimed leap hurts every living character within the slam's radius of the feet, once per landing. The
 * walker reports `leapLand` only after a leap, so the plain jump and walking off a ledge do not slam. The attacker's
 * client decides, as for the dive.
 */
export function createSlamAttack(deps: SlamAttackDeps): SlamAttack {
  const { sim, registry, selfId } = deps;
  let wasLanding = false;
  return {
    step(current): boolean {
      const landing = sim.motion === 'leapLand';
      const started = landing && !wasLanding;
      wasLanding = landing;
      const spec = registry.spec(sim.form);
      const slam = spec.slam;
      const actors = deps.actors();
      if (!started || slam === undefined) return false;
      if (!deps.hurts || actors === undefined) return true;
      const feet = current.position;
      for (const target of actors.snapshots()) {
        if (target.id === selfId || !target.alive) continue;
        // A flier passing overhead, or someone on a cliff below, is out of reach.
        if (Math.abs(target.position.y - feet.y) > spec.heightMeters) continue;
        if (Math.hypot(target.position.x - feet.x, target.position.z - feet.z) > slam.radius) continue;
        void actors.feed(target.id)?.reportHit({ shooter: selfId, target: target.id, part: 'body', damage: slam.damage, distanceMeters: 0 });
      }
      return true;
    },
  };
}
