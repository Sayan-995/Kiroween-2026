import { SOLDIER_FORM } from '@game2/contracts';
import type { ActorEvent, FormId, Vec3 } from '@game2/contracts';
import { DEFAULT_RULE_NUMBERS } from '@game2/match-app';
import type { FormSpec, NpcActor, NpcTarget, TransformResult } from '@game2/sim';
import { createNpc, loadNpcConfig } from '../actors/npc-factory.js';
import { applyAnimalChoice } from '../forms/animal-choice.js';
import { createFormClock } from '../forms/form-clock.js';
import { LOCAL_HEALTH, createLocalPlayerFeed } from '../forms/local-player-feed.js';
import { createNpcPanel } from '../hud/npc-panel.js';
import type { NpcPanel } from '../hud/npc-panel.js';
import { showHeldWeapon } from '../weapons/weapon-badge.js';
import type { WeaponDef } from '../weapons/weapon-registry.js';
import type { GameMode, ModeContext } from './game-mode.js';

export interface OfflineModeDeps {
  /** The weapon shown in the badge. Undefined when `config/weapons.json` could not be read: its name is shown then. */
  readonly weapon?: WeaponDef | undefined;
}

/**
 * One player against one NPC. No network. Animal forms keep the match timing on this page: a form lasts as long as
 * in a match, then the player changes back, and the next one waits for the same cooldown.
 */
export function createOfflineMode(deps: OfflineModeDeps = {}): GameMode {
  let ctx: ModeContext | undefined;
  let npc: NpcActor | undefined;
  let panel: NpcPanel | undefined;
  let hitsTaken = 0;
  let onKey: ((event: KeyboardEvent) => void) | undefined;
  const formClock = createFormClock({ maxFormMs: DEFAULT_RULE_NUMBERS.maxFormMs, formCooldownMs: DEFAULT_RULE_NUMBERS.formCooldownMs });
  /** The animal T turns the player into, or undefined when none loaded. */
  let animal: FormId | undefined;
  /** The form the player asked for; the body follows it on the next step that can change. */
  let wanted: FormId = SOLDIER_FORM;
  let noRoomShown = false;
  let attached = false;

  return {
    name: 'offline',
    selfId: 'player',
    showHealthBars: true,
    formsEnabled: true,
    transformsBy: 'mode',
    formAttacks: true,

    attach(context) {
      ctx = context;
      attached = true;
      // The first animal that loaded is the one T turns the player into, until the wheel picks another.
      animal = applyAnimalChoice(context.sim, undefined);
      // The local player takes no damage here, so the health bar stays full.
      context.playerPanel.setHealth(LOCAL_HEALTH, LOCAL_HEALTH);
      if (deps.weapon === undefined) context.playerPanel.setWeapon('Rifle', undefined);
      else showHeldWeapon(context.doc, context.playerPanel, deps.weapon, context.rifle, () => attached);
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
      const context = ctx;
      if (context === undefined) return { controls: 'enabled' };
      const { sim } = context;
      const now = context.clock.nowMs();
      formClock.observe(sim.form, now);
      if (formClock.expired(now)) wanted = SOLDIER_FORM;
      // A change refused for lack of room is asked for again on the next step.
      const transform = !sim.transforming && sim.form !== wanted && (wanted === SOLDIER_FORM || wanted === sim.animal);
      return { controls: 'enabled', transform };
    },

    onActorEvents(events: readonly ActorEvent[]) {
      for (const event of events) if (event.kind === 'shot' && event.hitTarget) hitsTaken += 1;
    },

    onLocalShot() {},

    onTransformKey() {
      const context = ctx;
      if (context === undefined || context.sim.transforming) return;
      if (context.sim.form !== SOLDIER_FORM) {
        wanted = SOLDIER_FORM;
        return;
      }
      if (animal === undefined) return;
      const wait = formClock.waitMs(context.clock.nowMs());
      if (wait > 0) {
        context.hud.showNotice(`Animal form ready in ${Math.ceil(wait / 1000)} s`, 1.5);
        return;
      }
      wanted = animal;
    },

    selectAnimal(id: FormId) {
      if (ctx === undefined || !ctx.sim.chooseAnimal(id)) return false;
      animal = id;
      return true;
    },

    onTransformResult(result: TransformResult) {
      if (result.ok) {
        noRoomShown = false;
        return;
      }
      // The change is asked for again on every step until there is room; say so once.
      if (result.reason === 'no-room' && !noRoomShown) {
        noRoomShown = true;
        ctx?.hud.showNotice('No room to change back here: move into the open', 3);
      }
    },

    keyHint(spec: FormSpec) {
      const next = spec.id === SOLDIER_FORM ? '  Hold T animals' : '  T soldier';
      return `${spec.keyHint}${next}  N respawn NPC`;
    },

    onFrame(feet: Vec3) {
      if (ctx === undefined || panel === undefined) return;
      ctx.playerPanel.setFormMeter(formClock.state(ctx.clock.nowMs(), animal));
      const snapshot = npc === undefined ? undefined : ctx.registry?.snapshots().find((s) => s.id === npc?.id);
      const distance = snapshot === undefined ? 0 : Math.hypot(snapshot.position.x - feet.x, snapshot.position.z - feet.z);
      panel.update(snapshot, hitsTaken, distance);
    },

    dispose() {
      attached = false;
      if (ctx !== undefined && onKey !== undefined) ctx.win.removeEventListener('keydown', onKey);
    },
  };
}

/** The body that the NPC aims at: the local player in whatever form it has now. */
function playerTarget(context: ModeContext): NpcTarget {
  const spec = context.forms.spec(context.sim.form);
  return { position: context.player().position, aimHeight: spec.aimHeightRatio * spec.heightMeters, height: spec.heightMeters, hitbox: spec.hitbox };
}
