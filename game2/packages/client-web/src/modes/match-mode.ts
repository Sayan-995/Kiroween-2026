import type { ConnectionStatus, MatchPlayerView, MatchSession, MatchView, PlayerState, Vec3 } from '@game2/contracts';
import type { NetOptions, UiOptions } from '@game2/match-app';
import { resolveSpawn } from '@game2/sim';
import { createRemoteActor } from '../actors/remote-actor.js';
import type { RemoteActor } from '../actors/remote-actor.js';
import { createDamageFlash } from '../hud/damage-flash.js';
import type { DamageFlash } from '../hud/damage-flash.js';
import { createDeathOverlay } from '../hud/death-overlay.js';
import type { DeathOverlay } from '../hud/death-overlay.js';
import { createPlayerPanel } from '../hud/player-panel.js';
import type { PlayerPanel } from '../hud/player-panel.js';
import type { LobbyScreen } from '../hud/lobby-screen.js';
import { createRoomChip } from '../hud/room-chip.js';
import type { RoomChip } from '../hud/room-chip.js';
import { renderWeaponIcon } from '../weapons/weapon-icon.js';
import type { WeaponRegistry } from '../weapons/weapon-registry.js';
import type { GameMode, LocalShot, ModeContext, ModeStep } from './game-mode.js';
import { phaseOf } from './match-phase.js';

export interface MatchModeDeps {
  readonly session: MatchSession;
  readonly net: NetOptions;
  readonly ui: UiOptions;
  readonly weapons: WeaponRegistry;
  /** The waiting room, shown until the match starts. Undefined when the page opened after the start. */
  readonly lobby?: LobbyScreen | undefined;
}

/** The firing pose is held this long after a shot (14 fixed steps at 60 per second, the same as the NPC). */
const FIRING_HOLD_MS = 230;
/** A refused respawn request is made again this often. */
const RESPAWN_RETRY_MS = 250;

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

  let appliedSpawn: string | undefined;
  /** Set on the first fixed step after the lobby has ended. */
  let started = false;
  let deathObservedAt: number | undefined;
  let nextRespawnAt = 0;
  let lastShotAt = -Infinity;

  const refreshChip = (): void => {
    chip?.update({ room: session.roomId, players: session.view().players.length, status: statusText(session.status()) });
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
      const actor = createRemoteActor({
        id: player.id,
        session,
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

  const showHealth = (self: MatchPlayerView | undefined): void => {
    panel?.setHealth(self?.health ?? session.rules.maxHealth, self?.maxHealth ?? session.rules.maxHealth);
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
    formsEnabled: false,

    attach(context) {
      ctx = context;
      const { doc, win, hudRoot, hud } = context;
      if (context.registry === undefined) hud.addWarning('Other players cannot be drawn: the character models did not load.');

      panel = createPlayerPanel(doc, hudRoot);
      chip = createRoomChip(doc, hudRoot);
      overlay = createDeathOverlay(doc, hudRoot);
      damage = createDamageFlash(doc, hudRoot);
      hud.setStatsOffset(panel.bottomPx + 8);
      hud.setKeyHint('LMB fire  RMB aim  R reload  Shift sprint');
      showHealth(undefined);

      // The weapon picture: drawn once from the model, or taken from a file.
      const weapon = deps.weapons.current();
      let icon: string | undefined;
      if (weapon.icon.kind === 'file') icon = weapon.icon.url;
      else if (weapon.model === 'm16' && context.rifle !== undefined) icon = renderWeaponIcon(doc, context.rifle.instantiate().root, weapon.icon);
      panel.setWeapon(weapon.name, icon);

      cleanups.push(
        session.onStatus((status) => {
          refreshChip();
          if (status === 'refused') hud.fatal(session.refusal() ?? 'The server refused this player.');
        }),
        session.onView((view, previous) => {
          syncRemotes(view);
          showHealth(view.self);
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

      const spawnKey = `${self.respawns}:${self.spawnIndex}`;
      if (phaseOf(session.view(), session.serverNow()) === 'lobby') {
        // Waiting behind the lobby screen: already on the start point, but no moving, shooting or poses.
        if (spawnKey !== appliedSpawn) {
          appliedSpawn = spawnKey;
          applySpawn(context, self);
        }
        return { controls: 'locked' };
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

      if (!self.alive) {
        if (deathObservedAt === undefined) {
          deathObservedAt = now;
          overlay?.show(self.killer);
        }
        // The countdown runs on this browser's own clock from the moment it saw the death, so no two clocks are compared.
        const left = (session.rules.respawnDelayMs - (now - deathObservedAt)) / 1000;
        overlay?.setCountdown(left);
        if (left <= 0 && now >= nextRespawnAt) {
          nextRespawnAt = now + RESPAWN_RETRY_MS;
          void session.requestRespawn();
        }
        return { controls: 'locked' };
      }
      if (deathObservedAt !== undefined) {
        deathObservedAt = undefined;
        overlay?.hide();
      }

      session.sendPose({
        seq: 0,
        sentAtMs: now,
        position: player.position,
        velocity: player.velocity,
        yaw: context.rig.yaw,
        pitch: context.rig.pitch,
        grounded: player.grounded,
        firing: now - lastShotAt < FIRING_HOLD_MS,
        reloading: context.weapon.state.phase === 'reloading',
        respawns: self.respawns,
        form: context.sim.form,
        motion: context.sim.motion,
      });
      return { controls: 'enabled' };
    },

    onTransformResult() {},

    keyHint(spec) {
      return spec.keyHint;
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
      // Shown in the debug panel (F3): where the other players are drawn.
      const lines = (ctx?.registry?.snapshots() ?? []).map(
        (s) => `other ${s.id}: ${s.position.x.toFixed(2)}, ${s.position.y.toFixed(2)}, ${s.position.z.toFixed(2)}  yaw ${s.yaw.toFixed(2)}  ${s.alive ? 'alive' : 'dead'}`,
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
      panel?.dispose();
      chip?.dispose();
      overlay?.dispose();
      damage?.dispose();
    },
  };
}
