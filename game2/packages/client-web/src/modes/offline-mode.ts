import { SOLDIER_FORM } from '@game2/contracts';
import type { ActorEvent, FormId, PlayerState, Vec3 } from '@game2/contracts';
import { DEFAULT_RULE_NUMBERS } from '@game2/match-app';
import { resolveSpawn } from '@game2/sim';
import type { FormSpec, NpcActor, NpcTarget, TransformResult } from '@game2/sim';
import { createAmmoPacksView } from '../view/ammo-packs.js';
import type { AmmoPacksView } from '../view/ammo-packs.js';
import { createNpc, loadNpcConfig } from '../actors/npc-factory.js';
import { applyAnimalChoice } from '../forms/animal-choice.js';
import { LOCAL_HEALTH, createLocalPlayerFeed } from '../forms/local-player-feed.js';
import { createNpcPanel } from '../hud/npc-panel.js';
import type { NpcPanel } from '../hud/npc-panel.js';
import { showHeldWeapon } from '../weapons/weapon-badge.js';
import type { WeaponDef } from '../weapons/weapon-registry.js';
import type { GameMode, ModeContext } from './game-mode.js';

/** Where the practice ammo packs lie, as offsets in metres from the player's start. A spot without ground is skipped. */
const PACK_OFFSETS: readonly { readonly x: number; readonly z: number }[] = [
  { x: 6, z: -4 },
  { x: -7, z: 3 },
  { x: 2, z: 10 },
];
/** The same numbers as in a match. */
const PACK_ROUNDS = DEFAULT_RULE_NUMBERS.ammoPackRounds;
const PACK_RESPAWN_MS = DEFAULT_RULE_NUMBERS.ammoPackRespawnMs;
/** A pack is picked up within this many metres of it on the ground, and this far above or below it (as a kit in a match). */
const PACK_REACH = 1.1;
const PACK_HEIGHT_REACH = 2.5;

export interface OfflineModeDeps {
  /** The weapon shown in the badge. Undefined when `config/weapons.json` could not be read: its name is shown then. */
  readonly weapon?: WeaponDef | undefined;
}

/** One player against one NPC. No network. Animal forms have no time limit and no cooldown here, so the animal bar stays full. */
export function createOfflineMode(deps: OfflineModeDeps = {}): GameMode {
  let ctx: ModeContext | undefined;
  let npc: NpcActor | undefined;
  let panel: NpcPanel | undefined;
  let hitsTaken = 0;
  let onKey: ((event: KeyboardEvent) => void) | undefined;
  /** The animal T turns the player into, or undefined when none loaded. */
  let animal: FormId | undefined;
  let attached = false;
  /** The practice ammo packs: where each lies and from when (on the local clock) it can be picked up. */
  const packs: { readonly x: number; readonly y: number; readonly z: number; availableAt: number }[] = [];
  let ammoView: AmmoPacksView | undefined;

  return {
    name: 'offline',
    selfId: 'player',
    showHealthBars: true,
    formsEnabled: true,
    transformsBy: 'local',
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
      // Ammo packs on open ground around the start, since practice has no room to lay them out.
      for (const offset of PACK_OFFSETS) {
        const ground = resolveSpawn(context.world, context.bounds, { x: context.spawnPoint.x + offset.x, z: context.spawnPoint.z + offset.z }, context.movementConfig);
        if (ground.ok) packs.push({ x: ground.value.x, y: ground.value.y, z: ground.value.z, availableAt: 0 });
      }
      ammoView = createAmmoPacksView();
      context.scene.add(ammoView.root);
      const respawn = (): void => npc?.respawn();
      panel = createNpcPanel(context.doc, context.hudRoot, { onRespawn: respawn });
      onKey = (event) => {
        if (event.code === 'KeyN' && !event.repeat) respawn();
      };
      context.win.addEventListener('keydown', onKey);
    },

    onFixedStep(player: PlayerState) {
      // Practice ammo: the soldier picks up a pack it stands at; the pack comes back after a while.
      const context = ctx;
      if (context !== undefined && context.sim.form === SOLDIER_FORM) {
        const now = context.clock.nowMs();
        for (const pack of packs) {
          if (now < pack.availableAt) continue;
          const near = Math.hypot(player.position.x - pack.x, player.position.z - pack.z) <= PACK_REACH && Math.abs(player.position.y - pack.y) <= PACK_HEIGHT_REACH;
          if (!near) continue;
          pack.availableAt = now + PACK_RESPAWN_MS;
          context.weapon.addReserve(PACK_ROUNDS);
          context.hud.showNotice(`Ammo pack: +${PACK_ROUNDS} rounds`, 2);
        }
      }
      return { controls: 'enabled' };
    },

    onActorEvents(events: readonly ActorEvent[]) {
      for (const event of events) if (event.kind === 'shot' && event.hitTarget) hitsTaken += 1;
    },

    onLocalShot() {},

    onTransformKey() {},

    selectAnimal(id: FormId) {
      if (ctx === undefined || !ctx.sim.chooseAnimal(id)) return false;
      animal = id;
      return true;
    },

    onTransformResult(result: TransformResult) {
      if (!result.ok && result.reason === 'no-room') ctx?.hud.showNotice('No room to change back here: move into the open', 2);
    },

    keyHint(spec: FormSpec) {
      const next = spec.id === SOLDIER_FORM ? '  T animals (1 eagle, 2 snake, 3 Kong)' : '  T soldier';
      return `${spec.keyHint}${next}  N respawn NPC`;
    },

    onFrame(feet: Vec3) {
      if (ctx === undefined || panel === undefined) return;
      // No limit and no cooldown: the bar is full and ready whenever there is an animal to turn into.
      ctx.playerPanel.setFormMeter(animal === undefined ? { kind: 'hidden' } : { kind: 'ready', form: animal });
      const now = ctx.clock.nowMs();
      const placed = packs.map((pack, id) => ({ id, x: pack.x, y: pack.y, z: pack.z, shown: now >= pack.availableAt }));
      ammoView?.set(placed);
      ammoView?.update(now / 1000);
      ctx.setMapMarkers(placed.filter((p) => p.shown).map((p) => ({ x: p.x, z: p.z, color: '#f2c230' })));
      const snapshot = npc === undefined ? undefined : ctx.registry?.snapshots().find((s) => s.id === npc?.id);
      const distance = snapshot === undefined ? 0 : Math.hypot(snapshot.position.x - feet.x, snapshot.position.z - feet.z);
      panel.update(snapshot, hitsTaken, distance);
    },

    dispose() {
      attached = false;
      if (ctx !== undefined && onKey !== undefined) ctx.win.removeEventListener('keydown', onKey);
      ammoView?.dispose();
    },
  };
}

/** The body that the NPC aims at: the local player in whatever form it has now. */
function playerTarget(context: ModeContext): NpcTarget {
  const spec = context.forms.spec(context.sim.form);
  return { position: context.player().position, aimHeight: spec.aimHeightRatio * spec.heightMeters, height: spec.heightMeters, hitbox: spec.hitbox };
}
