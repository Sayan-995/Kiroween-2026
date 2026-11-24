import type { ActorId, ActorSnapshot, HitResult, PlayerState, Vec3 } from '@game2/contracts';
import { findActorHit } from '@game2/sim';
import type { BiteConfig, FormedPlayerSim, FormRegistry } from '@game2/sim';
import type { ActorRegistry } from '../actors/actor-registry.js';

export interface BiteAttackDeps {
  readonly sim: FormedPlayerSim;
  readonly registry: FormRegistry;
  readonly actors: () => ActorRegistry | undefined;
  readonly selfId: ActorId;
  /** Told when a bite reached a character and the character (or the room) accepted it. */
  readonly onBite?: (target: ActorId) => void;
}

export interface BiteAttack {
  /** Tests the lunge of the last fixed step. Does nothing unless a bite that can still hit runs. */
  step(previous: PlayerState, current: PlayerState): void;
  /**
   * The character a bite from `feet` toward heading `yaw` would reach now, if any. The aim marker uses it to show
   * whether a bite would land.
   */
  preview(feet: Vec3, yaw: number): ActorId | undefined;
}

/**
 * Heights above the ground at which the bite is tested, as multiples of the form's bite height: the snake rears as it
 * strikes, so it reaches another snake low down and a soldier's legs higher up.
 */
const STRIKE_LEVELS: readonly number[] = [1, 2, 3];

/**
 * The snake's bite hurts the first living character in front of its head and leaves venom in it. As with a rifle shot,
 * the biter's client decides that it reached the target and reports it to the target's feed: the NPC takes it at once,
 * a remote player's feed sends it to the room, whose bite rule decides the damage and starts the venom.
 */
export function createBiteAttack(deps: BiteAttackDeps): BiteAttack {
  const { sim, registry, selfId } = deps;

  const targets = (actors: ActorRegistry): { id: ActorId; position: Vec3; alive: boolean; height: number; hitbox: ReturnType<FormRegistry['hitboxFor']> }[] =>
    actors
      .snapshots()
      .filter((snapshot: ActorSnapshot) => snapshot.id !== selfId)
      .map((snapshot) => ({ id: snapshot.id, position: snapshot.position, alive: snapshot.alive, height: snapshot.height, hitbox: registry.hitboxFor(snapshot.form) }));

  /** The first character within `reach` of `feet` along `direction` at any strike height. */
  const reached = (actors: ActorRegistry, bite: BiteConfig, feet: Vec3, direction: Vec3, reach: number): ActorId | undefined => {
    const height = registry.spec(sim.form).heightMeters * bite.heightRatio;
    const all = targets(actors);
    for (const level of STRIKE_LEVELS) {
      const origin = { x: feet.x, y: feet.y + height * level, z: feet.z };
      const hit = findActorHit(origin, direction, reach, all);
      if (hit !== null) return hit.id;
    }
    return undefined;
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

/** About how far the lunge carries the head: the form's sprint speed for the length of the lunge. */
function lungeLength(registry: FormRegistry, sim: FormedPlayerSim, bite: BiteConfig): number {
  return registry.spec(sim.form).ground.sprintSpeed * bite.lungeSeconds;
}
