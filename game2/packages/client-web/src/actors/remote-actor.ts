import type { ActorEvent, ActorFeed, ActorId, ActorSnapshot, ActorUpdate, FormId, HitReport, HitResult, MatchPlayerView, MatchSession, RayHit, ShotNotice } from '@game2/contracts';
import { SOLDIER_FORM } from '@game2/contracts';
import { createPoseBuffer } from './pose-buffer.js';

export interface RemoteActorDeps {
  readonly id: ActorId;
  readonly session: MatchSession;
  /** Milliseconds on the local clock. */
  readonly now: () => number;
  readonly net: { readonly interpolationDelayMs: number; readonly poseTimeoutMs: number };
  /** Whether this game can draw a form named in a pose. Unknown forms are drawn as the soldier. */
  readonly knownForm: (form: FormId) => boolean;
  /** Standing height of an animal form in metres (the soldier's comes from the match state). */
  readonly formHeight: (form: FormId) => number;
}

export interface RemoteActor extends ActorFeed {
  dispose(): void;
}

/** More queued shot notices than this are dropped (a player cannot fire faster than that between two steps). */
const MAX_QUEUED_SHOTS = 16;

function shotEvent(actor: ActorId, shot: ShotNotice): ActorEvent {
  const dx = shot.end.x - shot.origin.x;
  const dy = shot.end.y - shot.origin.y;
  const dz = shot.end.z - shot.origin.z;
  const length = Math.hypot(dx, dy, dz);
  const direction = length < 1e-9 ? { x: 0, y: 0, z: -1 } : { x: dx / length, y: dy / length, z: dz / length };
  const worldHit: RayHit | null = shot.surfaceNormal === null ? null : { distance: length, point: shot.end, normal: shot.surfaceNormal };
  // Only the shooter's own client knows whether a character was hit.
  return { kind: 'shot', actor, origin: shot.origin, direction, end: shot.end, worldHit, hitTarget: false };
}

/**
 * Another player, as an ActorFeed. The character view, rifle, animations and shot streaks treat it like the NPC.
 * The body comes from poses (interpolated a little in the past); health and life come from the shared match state.
 */
export function createRemoteActor(deps: RemoteActorDeps): RemoteActor {
  const { id, session, now, net } = deps;
  const buffer = createPoseBuffer();
  const shots: ShotNotice[] = [];
  let tick = 0;
  let previous: MatchPlayerView | undefined;
  let last: ActorSnapshot | undefined;

  const offPose = session.onPose((from, pose) => {
    if (from === id) buffer.push(pose, now());
  });
  const offShot = session.onShot((from, shot) => {
    if (from !== id) return;
    shots.push(shot);
    if (shots.length > MAX_QUEUED_SHOTS) shots.shift();
  });

  function step(): ActorUpdate {
    const player = session.view().players.find((p) => p.id === id);
    const at = now();
    const events: ActorEvent[] = [];
    for (const shot of shots.splice(0)) events.push(shotEvent(id, shot));

    if (player === undefined) {
      // The player left the match. The owner of this feed removes it; until then keep showing the last picture.
      const fallback = last;
      if (fallback === undefined) throw new Error(`Remote actor ${id} has no state`);
      return { snapshot: fallback, events, hidden: true };
    }

    if (previous !== undefined) {
      if (player.health < previous.health) events.push({ kind: 'damaged', actor: id, amount: previous.health - player.health, health: player.health });
      if (previous.alive && !player.alive) events.push({ kind: 'died', actor: id });
      if (player.respawns > previous.respawns) events.push({ kind: 'respawned', actor: id });
    }
    previous = player;

    const body = buffer.sample(at - net.interpolationDelayMs);
    // The pose stream restarts at the new place after a respawn. Until its first pose arrives, the body keeps lying
    // where it died, so it does not stand up at the old place.
    const poseCaughtUp = body !== undefined && body.respawns >= player.respawns;
    const alive = player.alive && poseCaughtUp;
    const silent = at - buffer.lastArrivalMs > net.poseTimeoutMs;
    const hidden = body === undefined || (alive && silent);

    // The body is drawn as the pose says, so its place, its form and its hit volumes change together. A dead player
    // falls as the soldier (the rules have made it the soldier, and only the soldier has a death clip).
    const posed = body?.form ?? SOLDIER_FORM;
    const form = alive && deps.knownForm(posed) ? posed : SOLDIER_FORM;
    const snapshot: ActorSnapshot = {
      id,
      tick: (tick += 1),
      position: body?.position ?? last?.position ?? { x: 0, y: 0, z: 0 },
      velocity: alive ? (body?.velocity ?? { x: 0, y: 0, z: 0 }) : { x: 0, y: 0, z: 0 },
      height: form === SOLDIER_FORM ? player.heightMm / 1000 : deps.formHeight(form),
      yaw: body?.yaw ?? last?.yaw ?? 0,
      pitch: body?.pitch ?? last?.pitch ?? 0,
      grounded: body?.grounded ?? true,
      health: alive ? player.health : 0,
      maxHealth: player.maxHealth,
      alive,
      firing: alive && (body?.firing ?? false),
      reloading: alive && (body?.reloading ?? false),
      respawns: body?.respawns ?? player.respawns,
      form,
      motion: form === SOLDIER_FORM ? '' : (body?.motion ?? ''),
    };
    last = snapshot;
    return { snapshot, events, hidden };
  }

  return {
    id,
    step,
    label: () => previous?.name ?? '',
    reportHit(hit: HitReport): Promise<HitResult> {
      // A bite is its own action: the room's bite rule decides its damage and venom.
      const outcome = hit.venomPerSecond === undefined ? session.reportHit(hit) : session.reportBite(hit.target);
      return outcome.then((result) => ({ accepted: result.ok }));
    },
    dispose() {
      offPose();
      offShot();
      buffer.clear();
    },
  };
}
