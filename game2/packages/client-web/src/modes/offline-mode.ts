import type { ActorEvent, FormId, Vec3 } from '@game2/contracts';
import type { FormSpec, NpcActor, NpcTarget, TransformResult } from '@game2/sim';
import { createNpc, loadNpcConfig } from '../actors/npc-factory.js';
import { applyAnimalChoice } from '../forms/animal-choice.js';
import { createLocalPlayerFeed } from '../forms/local-player-feed.js';
import { createNpcPanel } from '../hud/npc-panel.js';
import type { NpcPanel } from '../hud/npc-panel.js';
import type { GameMode, ModeContext } from './game-mode.js';

export interface OfflineModeOptions {
  /** The animal that T turns the player into, picked on the start screen. Undefined: the first one that loaded. */
  readonly animal?: FormId | undefined;
}

/** One player against one NPC. No network. This is how the game worked before multiplayer. */
export function createOfflineMode(options: OfflineModeOptions = {}): GameMode {
  let ctx: ModeContext | undefined;
  let npc: NpcActor | undefined;
  let panel: NpcPanel | undefined;
  let hitsTaken = 0;
  let onKey: ((event: KeyboardEvent) => void) | undefined;

  return {
    name: 'offline',
    selfId: 'player',
    showHealthBars: true,
    formsEnabled: true,
    transformsBy: 'local',
    formAttacks: true,

    attach(context) {
      ctx = context;
      const chosen = applyAnimalChoice(context.sim, options.animal);
      if (options.animal !== undefined && chosen !== options.animal && context.sim.enabledForms.length > 1) {
        context.hud.addWarning(`The ${options.animal} is not available${chosen === undefined ? '' : `, T turns you into the ${chosen}`}.`);
      }
      const registry = context.registry;
      if (registry === undefined) {
        context.hud.addWarning('The NPC needs the character models, which did not load.');
      } else {
        // The local player is drawn like every other character: in a first-person form it asks not to be drawn.
        registry.add(createLocalPlayerFeed({ id: 'player', sim: context.sim, registry: context.forms }));
        const config = loadNpcConfig();
        const created = config.ok
          ? createNpc({ world: context.world, bounds: context.bounds, playerSpawn: context.spawnPoint, target: (): NpcTarget => playerTarget(context), config: config.value })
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

    onTransformKey() {},

    onTransformResult(result: TransformResult) {
      if (!result.ok && result.reason === 'no-room') ctx?.hud.showNotice('No room to change back here', 2);
    },

    keyHint(spec: FormSpec) {
      const target = ctx?.sim.nextForm;
      const next = target === undefined || target === spec.id ? '' : `  T ${target}`;
      return `${spec.keyHint}${next}  N respawn NPC`;
    },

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

/** The body that the NPC aims at: the local player in whatever form it has now. */
function playerTarget(context: ModeContext): NpcTarget {
  const spec = context.forms.spec(context.sim.form);
  return { position: context.player().position, aimHeight: spec.aimHeightRatio * spec.heightMeters, height: spec.heightMeters, hitbox: spec.hitbox };
}
