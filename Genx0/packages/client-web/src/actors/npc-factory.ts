import { err, ok } from '@game2/contracts';
import type { Bounds3, PhysicsWorld, Result } from '@game2/contracts';
import { DEFAULT_ACTOR_HITBOX, createNpcActor, deriveNpcSetup, resolveMovementConfig, resolveNpcConfig, resolveSpawn } from '@game2/sim';
import type { NpcActor, NpcConfig, NpcTarget } from '@game2/sim';
// Edit config/npc.json and reload the page: Vite reads it directly, no asset step.
import npcConfigFile from '../../../../config/npc.json';

const NPC_ID = 'npc-1';

/** Tried in order, as offsets from the player's spawn point. The first one with free ground is used. */
const SPAWN_OFFSETS: readonly { readonly x: number; readonly z: number }[] = Object.freeze([
  { x: 22, z: -22 },
  { x: -22, z: -22 },
  { x: 22, z: 22 },
  { x: -22, z: 22 },
  { x: 0, z: -30 },
]);

/** Reads and validates `config/npc.json`. */
export function loadNpcConfig(): Result<NpcConfig, string> {
  const resolved = resolveNpcConfig(npcConfigFile);
  if (resolved.ok) return ok(resolved.value);
  return err(`Invalid config/npc.json: ${resolved.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);
}

export interface NpcFactoryDeps {
  readonly world: PhysicsWorld;
  readonly bounds: Bounds3;
  /** Where the player spawns. The NPC spawns near it. */
  readonly playerSpawn: { readonly x: number; readonly z: number };
  /** The player's body (feet position, aim point, size and hit volumes), read every step. */
  readonly target: () => NpcTarget | null;
  readonly config: NpcConfig;
}

/** Creates the NPC fighter on free ground near the player. */
export function createNpc(deps: NpcFactoryDeps): Result<NpcActor, string> {
  const setup = deriveNpcSetup(deps.config);
  const movement = resolveMovementConfig(setup.movementOverrides);
  if (!movement.ok) return err(`Invalid NPC movement config: ${movement.error.map((e) => `${e.key}: ${e.message}`).join('; ')}`);

  for (const offset of SPAWN_OFFSETS) {
    const point = { x: deps.playerSpawn.x + offset.x, z: deps.playerSpawn.z + offset.z };
    const spawn = resolveSpawn(deps.world, deps.bounds, point, movement.value);
    if (!spawn.ok) continue;
    // Face the player's spawn point. Forward at yaw 0 is -Z.
    const initialYaw = Math.atan2(-(deps.playerSpawn.x - spawn.value.x), -(deps.playerSpawn.z - spawn.value.z));
    return ok(
      createNpcActor({
        id: NPC_ID,
        world: deps.world,
        movement: movement.value,
        spawn: spawn.value,
        bounds: deps.bounds,
        weapon: setup.weapon,
        brain: setup.brain,
        hitbox: DEFAULT_ACTOR_HITBOX,
        maxHealth: setup.maxHealth,
        height: setup.height,
        initialYaw,
        shotRange: setup.shotRange,
        maxSpread: setup.maxSpread,
        target: deps.target,
      }),
    );
  }
  return err('No free ground for the NPC near the player spawn');
}
