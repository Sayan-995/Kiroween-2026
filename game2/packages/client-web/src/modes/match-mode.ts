import type { ConnectionStatus, FormId, MatchPlayerView, MatchSession, MatchView, PlayerState, Vec3 } from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';
import type { NetOptions, UiOptions } from '@game2/match-app';
import { resolveSpawn } from '@game2/sim';
import { createRemoteActor } from '../actors/remote-actor.js';
import type { RemoteActor } from '../actors/remote-actor.js';
import { applyAnimalChoice } from '../forms/animal-choice.js';
import { createLocalPlayerFeed } from '../forms/local-player-feed.js';
import type { FormTimerState } from '../hud/form-timer.js';
import { createDamageFlash } from '../hud/damage-flash.js';
import type { DamageFlash } from '../hud/damage-flash.js';
import { createDeathOverlay } from '../hud/death-overlay.js';
import type { DeathOverlay } from '../hud/death-overlay.js';
import type { PlayerPanel } from '../hud/player-panel.js';
import { createLeaderboard, leaders, rankRows } from '../hud/leaderboard.js';
import type { Leaderboard } from '../hud/leaderboard.js';
import { createLiveBoard } from '../hud/live-board.js';
import type { LiveBoard } from '../hud/live-board.js';
import type { LobbyScreen } from '../hud/lobby-screen.js';
import { createMatchOverScreen } from '../hud/match-over.js';
import type { MatchOverScreen } from '../hud/match-over.js';
import { createHealthKitsView } from '../view/health-kits.js';
import type { HealthKitsView, KitPlacement } from '../view/health-kits.js';
import { createRoomChip } from '../hud/room-chip.js';
import type { RoomChip } from '../hud/room-chip.js';
import { showHeldWeapon } from '../weapons/weapon-badge.js';
import type { WeaponRegistry } from '../weapons/weapon-registry.js';
import type { GameMode, LocalShot, ModeContext, ModeStep } from './game-mode.js';
import { formatClock, matchSecondsLeft, phaseOf } from './match-phase.js';

export interface MatchModeDeps {
  readonly session: MatchSession;
  readonly net: NetOptions;
  readonly ui: UiOptions;
  readonly weapons: WeaponRegistry;
  /** The waiting room, shown until the match starts. Undefined when the page opened after the start. */
  readonly lobby?: LobbyScreen | undefined;
  /** The button on the final screen: leave the room and go back to the start screen. */
  readonly onLeave?: () => void;
}

/** The firing pose is held this long after a shot (14 fixed steps at 60 per second, the same as the NPC). */
const FIRING_HOLD_MS = 230;
/** A refused respawn request is made again this often. */
const RESPAWN_RETRY_MS = 250;
/** A kit is picked up within this many metres of it on the ground, and this far above or below it. */
const KIT_REACH = 1.1;
const KIT_HEIGHT_REACH = 2.5;

/** Yaw that looks from `from` toward the middle of the map. Yaw 0 looks along -Z. */
const yawTowardCentre = (from: Vec3): number => Math.atan2(from.x, from.z);

const statusText = (status: ConnectionStatus): string => (status === 'refused' ? 'refused' : status);

/**
 * Several players in one room. The shared facts (who is here, health, deaths, respawns) come from the match session;
 * the body of every other player is drawn from its poses. The local player stays first person, moved only by its own input.
 */
export function createMatchMode(deps: MatchModeDeps): GameMode {
  const { session } = deps;
  const remotes = new Map<string, RemoteActor>();
  const cleanups: Array<() => void> = [];

  let ctx: ModeContext | undefined;
  let panel: PlayerPanel | undefined;
  let chip: RoomChip | undefined;
  let overlay: DeathOverlay | undefined;
  let damage: DamageFlash | undefined;
  let board: Leaderboard | undefined;
  let liveBoard: LiveBoard | undefined;
  let overScreen: MatchOverScreen | undefined;
  let kitsView: HealthKitsView | undefined;
  /** Ground height under each kit point ("x,z" in metres), found once with the physics. */
  const kitGround = new Map<string, number>();
  /** Kits whose pickup is on its way to the room. */
  const pickups = new Set<number>();
  /** The kit whose "health is full" notice was shown last, so standing on it does not repeat it. */
  let fullNoticeKit: number | undefined;
  /** True while Tab is held: the leaderboard is open. */
  let tabHeld = false;
  /** A transform request is on its way to the room; further T presses wait for its answer. */
  let transformRequested = false;
  let noRoomShown = false;

  let appliedSpawn: string | undefined;
  /** Set on the first fixed step after the lobby has ended. */
  let started = false;
  let deathObservedAt: number | undefined;
  let nextRespawnAt = 0;
  let lastShotAt = -Infinity;

  const refreshChip = (): void => {
    const view = session.view();
    const now = session.serverNow();
    const left = phaseOf(view, now) === 'lobby' ? undefined : matchSecondsLeft(view, now);
    chip?.update({ players: view.players.length, status: statusText(session.status()), clock: left === undefined ? undefined : formatClock(left) });
  };

  /** The kits of the room with the ground height under each, and whether each is there now. */
  const placedKits = (context: ModeContext): KitPlacement[] => {
    const view = session.view();
    const now = session.serverNow();
    const inMatch = phaseOf(view, now) === 'match';
    return view.kits.map((kit) => {
      const key = `${kit.x},${kit.z}`;
      let y = kitGround.get(key);
      if (y === undefined) {
        const ground = resolveSpawn(context.world, context.bounds, { x: kit.x, z: kit.z }, context.movementConfig);
        y = ground.ok ? ground.value.y : 0;
        kitGround.set(key, y);
      }
      return { id: kit.id, x: kit.x, y, z: kit.z, shown: inMatch && now !== undefined && now >= kit.availableAt };
    });
  };

  /** Picks up a kit the living player stands at. The room checks that the kit is there and the health is not full. */
  const tryPickups = (context: ModeContext, player: PlayerState, self: MatchPlayerView): void => {
    for (const kit of placedKits(context)) {
      if (!kit.shown || pickups.has(kit.id)) continue;
      const near = Math.hypot(player.position.x - kit.x, player.position.z - kit.z) <= KIT_REACH && Math.abs(player.position.y - kit.y) <= KIT_HEIGHT_REACH;
      if (!near) {
        if (fullNoticeKit === kit.id) fullNoticeKit = undefined;
        continue;
      }
      // A kit always cures the venom, even at full health.
      if (self.health >= self.maxHealth && !self.poisoned) {
        if (fullNoticeKit !== kit.id) context.hud.showNotice('Health is full', 1.5);
        fullNoticeKit = kit.id;
        continue;
      }
      pickups.add(kit.id);
      const before = self.health;
      void session.requestPickup(kit.id).then((outcome) => {
        pickups.delete(kit.id);
        const after = session.view().self?.health ?? before;
        if (outcome.ok) ctx?.hud.showNotice(`Health kit: ${after > before ? `+${after - before} health` : 'health'}${self.poisoned ? ', venom cured' : ''}`, 2);
      });
    }
  };

  /** The display name of a player id, or the id when the player is not in the view (it left). */
  const nameOf = (id: string): string => session.view().players.find((p) => p.id === id)?.name ?? id;

  /** The board where it belongs now: the final screen after the end, under "eliminated" while dead, or while Tab is held. */
  const placeBoard = (): void => {
    if (board === undefined) return;
    const view = session.view();
    const phase = phaseOf(view, session.serverNow());
    const rows = rankRows(view.players);
    // The small always-on board is for play: the full board takes over when dead, held open, or at the end.
    const playing = phase === 'match' && view.self?.alive === true && !tabHeld;
    liveBoard?.setVisible(playing);
    if (playing) liveBoard?.update(rows, session.selfId);
    if (phase === 'ended') {
      const top = leaders(rows);
      overScreen?.show(top.length === 0 ? '' : top.length === 1 ? `${top[0]?.name ?? ''} wins with ${top[0]?.kills ?? 0} ${top[0]?.kills === 1 ? 'kill' : 'kills'}` : `Draw: ${top.map((r) => r.name).join(', ')}`);
      board.show('final', rows, session.selfId);
    } else if (phase === 'match' && view.self !== undefined && !view.self.alive) {
      board.show('death', rows, session.selfId);
    } else if (phase !== 'lobby' && tabHeld) {
      board.show('tab', rows, session.selfId);
    } else {
      board.hide();
    }
  };

  /** Keeps one Remote_Actor per other player in the room. */
  const syncRemotes = (view: MatchView): void => {
    const registry = ctx?.registry;
    if (registry === undefined) return;
    const present = new Set<string>();
    for (const player of view.players) {
      if (player.id === session.selfId) continue;
      present.add(player.id);
      if (remotes.has(player.id)) continue;
      const forms = ctx?.forms;
      const actor = createRemoteActor({
        id: player.id,
        session,
        knownForm: (form) => form === SOLDIER_FORM || (session.rules.animalForms.includes(form) && forms?.ids().includes(form) === true),
        formHeight: (form) => forms?.spec(form).heightMeters ?? 1,
        now: () => performance.now(),
        net: { interpolationDelayMs: deps.net.interpolationDelayMs, poseTimeoutMs: deps.net.poseTimeoutMs },
      });
      remotes.set(player.id, actor);
      registry.add(actor);
    }
    for (const id of [...remotes.keys()]) {
      if (present.has(id)) continue;
      registry.remove(id);
      remotes.delete(id);
    }
  };

  /** The animal this player asks the room for: the one picked in the T wheel, at first the first one the rules allow. */
  let animal: FormId | undefined;

  /** True when the local body must change form to match the room. Never while a change is still running. */
  const followForm = (context: ModeContext, self: MatchPlayerView): boolean => {
    if (context.sim.transforming) return false;
    const wanted = effectiveForm(self, session.serverNow());
    if (wanted === context.sim.form) return false;
    // The room may hold another animal than the one picked on this page (it was picked again before a refresh): follow the room.
    if (wanted !== SOLDIER_FORM && wanted !== context.sim.animal && !context.sim.chooseAnimal(wanted)) return false;
    return true;
  };

  const formTimerState = (): FormTimerState => {
    const view = session.view();
    const self = view.self;
    const now = session.serverNow();
    if (self === undefined || now === undefined || animal === undefined || !self.alive || phaseOf(view, now) === 'lobby') return { kind: 'hidden' };
    const form = effectiveForm(self, now);
    if (form !== SOLDIER_FORM && self.formEndsAt !== null) {
      return { kind: 'active', form, secondsLeft: (self.formEndsAt - now) / 1000, totalSeconds: session.rules.maxFormMs / 1000 };
    }
    if (now < self.formReadyAt) return { kind: 'cooldown', secondsLeft: (self.formReadyAt - now) / 1000, totalSeconds: session.rules.formCooldownMs / 1000 };
    return { kind: 'ready', form: animal };
  };

  const showHealth = (self: MatchPlayerView | undefined): void => {
    panel?.setHealth(self?.health ?? session.rules.maxHealth, self?.maxHealth ?? session.rules.maxHealth, self?.poisoned === true);
  };

  /** Says so when a bite poisons the local player, and when a kit cures it. */
  const noticeVenom = (self: MatchPlayerView | undefined, before: MatchPlayerView | undefined): void => {
    if (self === undefined || before === undefined) return;
    if (self.poisoned && !before.poisoned) {
      ctx?.hud.showNotice(`Venom! You lose ${session.rules.venomDamagePerSecond} health every second until you touch a health kit`, 3.5);
    } else if (!self.poisoned && before.poisoned && self.alive) {
      ctx?.hud.showNotice('Venom cured', 2);
    }
  };

  /** Puts the local player on the spawn point the shared state chose, or on the next free one in the list. */
  const applySpawn = (context: ModeContext, self: MatchPlayerView): void => {
    const points = session.rules.spawnPoints;
    for (let k = 0; k < points.length; k += 1) {
      const point = points[(self.spawnIndex + k) % points.length];
      if (point === undefined) continue;
      const ground = resolveSpawn(context.world, context.bounds, point, context.movementConfig);
      if (!ground.ok) continue;
      context.sim.respawnAt(ground.value);
      context.weapon.reset();
      context.rig.setYaw(yawTowardCentre(ground.value));
      context.rig.setPitch(0);
      return;
    }
  };

  return {
    name: 'match',
    selfId: session.selfId,
    showHealthBars: deps.ui.enemyHealthBars,
    formsEnabled: true,
    transformsBy: 'mode',
    formAttacks: true,
    allowedAnimals: session.rules.animalForms,

    attach(context) {
      ctx = context;
      const { doc, win, hudRoot, hud } = context;
      if (context.registry === undefined) hud.addWarning('Other players cannot be drawn: the character models did not load.');
      // The local player is drawn like the others, so an animal is seen from behind. As the soldier it is not drawn.
      context.registry?.add(createLocalPlayerFeed({ id: session.selfId, sim: context.sim, registry: context.forms }));
      animal = applyAnimalChoice(context.sim, undefined, session.rules.animalForms);

      panel = context.playerPanel;
      chip = createRoomChip(doc, hudRoot);
      overlay = createDeathOverlay(doc, hudRoot);
      damage = createDamageFlash(doc, hudRoot);
      board = createLeaderboard(doc, hudRoot);
      liveBoard = createLiveBoard(doc, hudRoot);
      liveBoard.setVisible(false);
      kitsView = createHealthKitsView();
      context.scene.add(kitsView.root);
      overScreen = createMatchOverScreen(doc, hudRoot, board, () => {
        session.close();
        deps.onLeave?.();
      });
      // Tab holds the leaderboard open. The browser would move the focus with it, so it is kept for the game.
      const onKeyDown = (event: KeyboardEvent): void => {
        if (event.code === 'KeyL' && !event.repeat) {
          liveBoard?.toggle();
          return;
        }
        if (event.code !== 'Tab') return;
        event.preventDefault();
        tabHeld = true;
      };
      const onKeyUp = (event: KeyboardEvent): void => {
        if (event.code === 'Tab') tabHeld = false;
      };
      const onBlur = (): void => {
        tabHeld = false;
      };
      win.addEventListener('keydown', onKeyDown);
      win.addEventListener('keyup', onKeyUp);
      win.addEventListener('blur', onBlur);
      cleanups.push(() => {
        win.removeEventListener('keydown', onKeyDown);
        win.removeEventListener('keyup', onKeyUp);
        win.removeEventListener('blur', onBlur);
      });
      hud.setKeyHint('LMB fire  RMB aim  R reload  Shift sprint');
      showHealth(undefined);

      showHeldWeapon(doc, panel, deps.weapons.current(), context.rifle, () => panel !== undefined);

      cleanups.push(
        session.onStatus((status) => {
          refreshChip();
          if (status === 'refused') hud.fatal(session.refusal() ?? 'The server refused this player.');
        }),
        session.onView((view, previous) => {
          syncRemotes(view);
          showHealth(view.self);
          noticeVenom(view.self, previous.self);
          if (view.self !== undefined && previous.self !== undefined && view.self.health < previous.self.health) damage?.flash();
          refreshChip();
        }),
      );
      const onPageHide = (): void => session.close();
      win.addEventListener('pagehide', onPageHide);
      cleanups.push(() => win.removeEventListener('pagehide', onPageHide));

      // The session was started and joined before the island loaded, so the room may hold every player already and no
      // further change may come. Build the other players from the view as it is now.
      syncRemotes(session.view());
      showHealth(session.view().self);
      refreshChip();
      session.start();
      deps.lobby?.setLoaded();
    },

    onFixedStep(player: PlayerState): ModeStep {
      const context = ctx;
      if (context === undefined) return { controls: 'locked' };
      const now = context.clock.nowMs();
      const self = session.view().self;
      // Not in the match yet (connecting, or rejoining after a drop): no moving around as a ghost.
      if (self === undefined) return { controls: 'locked' };

      // The room decides the form; the local body follows it. A change refused for lack of room is tried again next step.
      const transform = followForm(context, self);

      const spawnKey = `${self.respawns}:${self.spawnIndex}`;
      if (phaseOf(session.view(), session.serverNow()) === 'lobby') {
        // Waiting behind the lobby screen: already on the start point, but no moving, shooting or poses.
        if (spawnKey !== appliedSpawn) {
          appliedSpawn = spawnKey;
          applySpawn(context, self);
        }
        return { controls: 'locked', transform };
      }
      if (!started) {
        // Every player appears now. Put this one back on its start point in case it drifted while locked.
        started = true;
        deps.lobby?.hide();
        appliedSpawn = spawnKey;
        applySpawn(context, self);
      }
      if (spawnKey !== appliedSpawn) {
        appliedSpawn = spawnKey;
        applySpawn(context, self);
      }

      if (phaseOf(session.view(), session.serverNow()) === 'ended') {
        // The time is up: everyone stands still behind the final scores, which `onFrame` shows.
        overlay?.hide();
        return { controls: 'locked' };
      }

      if (!self.alive) {
        if (deathObservedAt === undefined) {
          deathObservedAt = now;
          overlay?.show(self.killer === null ? null : nameOf(self.killer));
        }
        // The countdown runs on this browser's own clock from the moment it saw the death, so no two clocks are compared.
        const left = (session.rules.respawnDelayMs - (now - deathObservedAt)) / 1000;
        overlay?.setCountdown(left);
        if (left <= 0 && now >= nextRespawnAt) {
          nextRespawnAt = now + RESPAWN_RETRY_MS;
          void session.requestRespawn();
        }
        return { controls: 'locked', transform };
      }
      if (deathObservedAt !== undefined) {
        deathObservedAt = undefined;
        overlay?.hide();
      }
      tryPickups(context, player, self);

      // The soldier faces where the camera looks; an animal faces where its body heads.
      const asAnimal = context.sim.form !== SOLDIER_FORM;
      session.sendPose({
        seq: 0,
        sentAtMs: now,
        position: player.position,
        velocity: player.velocity,
        yaw: asAnimal ? context.sim.facing.yaw : context.rig.yaw,
        pitch: asAnimal ? context.sim.facing.pitch : context.rig.pitch,
        grounded: player.grounded,
        firing: now - lastShotAt < FIRING_HOLD_MS,
        reloading: context.weapon.state.phase === 'reloading',
        respawns: self.respawns,
        form: context.sim.form,
        motion: context.sim.motion,
      });
      return { controls: 'enabled', transform };
    },

    transformReady() {
      const view = session.view();
      const self = view.self;
      const now = session.serverNow();
      if (self === undefined || now === undefined || animal === undefined || !self.alive) return false;
      const phase = phaseOf(view, now);
      return phase !== 'lobby' && phase !== 'ended' && now >= self.formReadyAt;
    },

    selectAnimal(id) {
      if (ctx === undefined || !session.rules.animalForms.includes(id) || !ctx.sim.chooseAnimal(id)) return false;
      animal = id;
      return true;
    },

    onTransformKey() {
      const context = ctx;
      if (context === undefined) return;
      const view = session.view();
      const self = view.self;
      const now = session.serverNow();
      if (self === undefined || phaseOf(view, now) === 'lobby') {
        context.hud.showNotice('You can transform once the match starts', 2);
        return;
      }
      if (phaseOf(view, now) === 'ended') return;
      if (!self.alive || transformRequested) return;
      const to = effectiveForm(self, now) === SOLDIER_FORM ? animal : SOLDIER_FORM;
      if (to === undefined) {
        context.hud.showNotice('No animal form in this match', 2);
        return;
      }
      transformRequested = true;
      void session.requestTransform(to).then((outcome) => {
        transformRequested = false;
        if (!outcome.ok) ctx?.hud.showNotice(outcome.reason ?? 'You cannot transform now', 2);
      });
    },

    onTransformResult(result) {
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

    keyHint(spec) {
      if (spec.id !== SOLDIER_FORM) return `${spec.keyHint}  T soldier  Tab scores  L board`;
      return `${spec.keyHint}  Hold T animals  Tab scores  L board`;
    },

    onActorEvents() {
      // Hits on the local player arrive as health changes in the shared state, not as events here.
    },

    onLocalShot(shot: LocalShot) {
      if (ctx === undefined) return;
      lastShotAt = ctx.clock.nowMs();
      session.sendShot({ origin: shot.origin, end: shot.end, surfaceNormal: shot.surfaceNormal });
    },

    onFrame() {
      refreshChip();
      placeBoard();
      if (ctx !== undefined && kitsView !== undefined) {
        const kits = placedKits(ctx);
        kitsView.set(kits);
        kitsView.update(ctx.clock.nowMs() / 1000);
        ctx.setMapMarkers(kits.filter((k) => k.shown).map((k) => ({ x: k.x, z: k.z, color: '#ff4d4d' })));
      }
      if (ctx !== undefined) panel?.setFormMeter(formTimerState());
      // Shown in the debug panel (F3): where the other players are drawn.
      const lines = (ctx?.registry?.snapshots() ?? []).filter((s) => s.id !== session.selfId).map(
        (s) => `other ${s.id}: ${s.position.x.toFixed(2)}, ${s.position.y.toFixed(2)}, ${s.position.z.toFixed(2)}  yaw ${s.yaw.toFixed(2)}  ${s.alive ? 'alive' : 'dead'}  ${s.form}`,
      );
      ctx?.hud.setDebugLines(lines);
    },

    dispose() {
      for (const cleanup of cleanups.splice(0)) cleanup();
      for (const id of [...remotes.keys()]) {
        ctx?.registry?.remove(id);
        remotes.delete(id);
      }
      session.close();
      deps.lobby?.dispose();
      // The panel belongs to the game, which removes it.
      panel = undefined;
      chip?.dispose();
      overlay?.dispose();
      damage?.dispose();
      board?.dispose();
      liveBoard?.dispose();
      overScreen?.dispose();
      kitsView?.dispose();
    },
  };
}

/** The form that counts now: the logged animal form until it runs out on the server clock, otherwise the soldier. */
function effectiveForm(self: MatchPlayerView, serverNow: number | undefined): FormId {
  if (self.formEndsAt === null || serverNow === undefined || serverNow >= self.formEndsAt) return SOLDIER_FORM;
  return self.form;
}
