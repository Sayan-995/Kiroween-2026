import type { ActorEvent, Vec3 } from '@game2/contracts';
import type { NpcActor } from '@game2/sim';
import { createNpc, loadNpcConfig } from '../actors/npc-factory.js';
import { createNpcPanel } from '../hud/npc-panel.js';
import type { NpcPanel } from '../hud/npc-panel.js';
import type { GameMode, ModeContext } from './game-mode.js';

/** One player against one NPC. No network. This is how the game worked before multiplayer. */
export function createOfflineMode(): GameMode {
  let ctx: ModeContext | undefined;
  let npc: NpcActor | undefined;
  let panel: NpcPanel | undefined;
  let hitsTaken = 0;
  let onKey: ((event: KeyboardEvent) => void) | undefined;

  return {
    name: 'offline',
    selfId: 'player',
    showHealthBars: true,

    attach(context) {
      ctx = context;
      const registry = context.registry;
      if (registry === undefined) {
        context.hud.addWarning('The NPC needs the character models, which did not load.');
      } else {
        const config = loadNpcConfig();
        const created = config.ok
          ? createNpc({ world: context.world, bounds: context.bounds, playerSpawn: context.spawnPoint, target: () => context.player().position, config: config.value })
          : config;
        if (created.ok) {
          npc = created.value;
          registry.add(npc);
        } else {
          context.hud.addWarning(created.error);
        }
      }
      const respawn = (): void => npc?.respawn();
      panel = createNpcPanel(context.doc, context.hudRoot, { onRespawn: respawn });
      onKey = (event) => {
        if (event.code === 'KeyN' && !event.repeat) respawn();
      };
      context.win.addEventListener('keydown', onKey);
    },

    onFixedStep() {
      return { controls: 'enabled' };
    },

    onActorEvents(events: readonly ActorEvent[]) {
      for (const event of events) if (event.kind === 'shot' && event.hitTarget) hitsTaken += 1;
    },

    onLocalShot() {},

    onFrame(feet: Vec3) {
      if (ctx === undefined || panel === undefined) return;
      const snapshot = npc === undefined ? undefined : ctx.registry?.snapshots().find((s) => s.id === npc?.id);
      const distance = snapshot === undefined ? 0 : Math.hypot(snapshot.position.x - feet.x, snapshot.position.z - feet.z);
      panel.update(snapshot, hitsTaken, distance);
    },

    dispose() {
      if (ctx !== undefined && onKey !== undefined) ctx.win.removeEventListener('keydown', onKey);
    },
  };
}
