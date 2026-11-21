import type { ActionOutcome, ConnectionStatus, MatchPlayerView, MatchRulesView, MatchSession, MatchView, PoseSample, ShotNotice } from '@game2/contracts';
import type { ActorId, HitReport } from '@game2/contracts';
import { SOLDIER, createMatchApp, getPlayer, rulesFingerprint } from '@game2/match-app';
import type { JoinMode, MatchAction, MatchRules, MatchState, NetOptions } from '@game2/match-app';
import { rngForEntry } from '@syncengine/canonical';
import { createSyncClient } from '@syncengine/client';
import type { ConnectionState, Scheduler, SyncClient } from '@syncengine/client';
import { ErrorCodes } from '@syncengine/contracts';
import type { HashAlgorithm, Transport, TransportHandler } from '@syncengine/contracts';
import { createWsClientTransport, decodeMessage } from '@syncengine/transport';
import type { ClientSocket } from '@syncengine/transport';
import { decodeEphemeral, poseMessage, shotMessage } from './wire.js';

export interface NetClientDeps {
  readonly roomId: string;
  readonly playerId: string;
  /** Random per page load. It tells this page from an older one with the same player id. */
  readonly sessionId: string;
  readonly serverUrl: string;
  /** Whether the first join creates the room or joins one that exists. Later joins (reconnects) always join. */
  readonly intent: JoinMode;
  /** Display name sent with the join. */
  readonly name: string;
  readonly rules: MatchRules;
  readonly net: NetOptions;
  readonly hash: HashAlgorithm;
  readonly scheduler: Scheduler;
  /** Milliseconds on a local clock that never jumps. Spaces outgoing poses and carries the server clock estimate. */
  readonly now: () => number;
  readonly newActionId: () => string;
  /** Test seam. Defaults to the platform `WebSocket`. */
  readonly createSocket?: (url: string) => ClientSocket;
}

const EMPTY_VIEW: MatchView = Object.freeze({ seq: 0, players: Object.freeze([]), kits: Object.freeze([]), self: undefined, room: undefined });
/** An outgoing pose may come this much earlier than the interval, so that 60 steps per second give exactly 20 poses. */
const POSE_JITTER_MS = 5;
/** Wait before submitting `join` again after a refusal that may pass (for example a rate limit). */
const JOIN_RETRY_MS = 500;
const RESTART_MESSAGE = 'The server was restarted. Reload the page.';

/** A join is taken to reach the server and be applied at most this long after it was sent. */
export const MAX_JOIN_UPLINK_MS = 250;

/**
 * When, on this page's clock, the server applied this page's join: some time between sending it (`sentAt`) and seeing
 * its entry come back (`seenAt`). Midway between the two when the page saw the entry promptly. A page that is busy (for
 * example loading the island while it joins) sees the entry seconds late, which would put its clock, and so its lobby
 * countdown, seconds behind everyone else's; so the join is taken to have been applied no later than
 * `MAX_JOIN_UPLINK_MS` after it was sent. Without a known send time the moment it was seen is used.
 */
export function joinAppliedAt(sentAt: number | undefined, seenAt: number): number {
  if (sentAt === undefined || sentAt > seenAt) return seenAt;
  return Math.min((sentAt + seenAt) / 2, sentAt + MAX_JOIN_UPLINK_MS);
}

/** Rejections that mean "you may not be in this match" (as opposed to "try again"). */
const refusesPlayer = (code: string): boolean => code === ErrorCodes.INVALID || code === ErrorCodes.INVALID_SHAPE || code === ErrorCodes.FORBIDDEN;

/**
 * `SyncClient` says `joined` as soon as its join message is sent, and never reports that the server refused it.
 * The refusal is a `reject` message with the action id `join`, so the transport handed to the client is watched here.
 */
function watchJoinRefusals(inner: Transport, onRefused: (message: string) => void): Transport {
  return {
    listen(handler: TransportHandler) {
      inner.listen({
        ...handler,
        onMessage(conn, msg) {
          const decoded = decodeMessage(msg);
          if (decoded.ok && decoded.message.type === 'reject' && decoded.message.actionId === 'join') {
            const text = decoded.message.rejection.message;
            onRefused(text.includes('beyond head') ? RESTART_MESSAGE : text);
          }
          handler.onMessage(conn, msg);
        },
      });
    },
    send: (conn, msg) => inner.send(conn, msg),
    close: (conn) => inner.close(conn),
  };
}

function viewOf(state: MatchState, seq: number, selfId: ActorId, rules: MatchRules, code: string): MatchView {
  const { maxHealth, maxFormMs, matchDurationMs } = rules;
  // Players whose page left during the match keep their seat in the state but are not shown until they come back.
  const players: MatchPlayerView[] = Object.entries(state.players)
    .filter(([, p]) => p.present)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([id, p]) => ({
      id,
      name: p.name,
      order: p.order,
      health: p.health,
      maxHealth,
      alive: p.alive,
      heightMm: p.heightMm,
      kills: p.kills,
      deaths: p.deaths,
      spawnIndex: p.spawnIndex,
      respawns: p.respawns,
      diedAt: p.diedAt,
      killer: p.killer,
      form: p.form,
      formEndsAt: p.form === SOLDIER ? null : p.formSince + maxFormMs,
      formReadyAt: p.formReadyAt,
    }));
  const room =
    state.room === null ? undefined : { code, createdAt: state.room.createdAt, startsAt: state.room.startsAt, endsAt: state.room.startsAt + matchDurationMs, host: state.room.host };
  // A kit lies on a spawn point; the list is in centimetres, the view in metres.
  const kits = state.kits.flatMap((kit, id) => {
    const point = rules.spawnPoints[kit.spot];
    return point === undefined ? [] : [{ id, x: point.x / 100, z: point.z / 100, availableAt: kit.availableAt }];
  });
  return { seq, players, kits, self: players.find((p) => p.id === selfId), room };
}

/** The MatchSession adapter on SyncEngine's client. All state is per instance. */
export function createNetClient(deps: NetClientDeps): MatchSession {
  const { rules, playerId, sessionId, roomId } = deps;
  const app = createMatchApp({ rules, hash: deps.hash });
  const fingerprint = rulesFingerprint(rules, deps.hash);
  const rulesView: MatchRulesView = {
    maxHealth: rules.maxHealth,
    maxPlayers: rules.maxPlayers,
    lobbyDurationMs: rules.lobbyDurationMs,
    matchDurationMs: rules.matchDurationMs,
    maxFormMs: rules.maxFormMs,
    formCooldownMs: rules.formCooldownMs,
    animalForms: rules.animalForms,
    respawnDelayMs: rules.respawnDelayMs,
    spawnProtectionMs: rules.spawnProtectionMs,
    spawnPoints: rules.spawnPoints.map((p) => ({ x: p.x / 100, z: p.z / 100 })),
  };

  let status: ConnectionStatus = 'connecting';
  let refusal: string | undefined;
  let view: MatchView = EMPTY_VIEW;
  let joining = false;
  let retryTimer: (() => void) | undefined;
  let poseCounter = 0;
  let lastPoseAt = -Infinity;
  let started = false;
  /** Becomes `join` after the first accepted join, so a reconnect never asks to create the room again. */
  let intent: JoinMode = deps.intent;
  /** Server clock minus `deps.now()`, measured when this page's join was applied. */
  let clockOffset: number | undefined;
  let offsetFromJoinAt: number | undefined;
  /** When the join now on its way was sent, on `deps.now()`. Undefined when that is not known (for example after a drop, when the client resends it by itself). */
  let joinSentAt: number | undefined;

  const statusListeners = new Set<(status: ConnectionStatus) => void>();
  const viewListeners = new Set<(view: MatchView, previous: MatchView) => void>();
  const poseListeners = new Set<(from: ActorId, pose: PoseSample) => void>();
  const shotListeners = new Set<(from: ActorId, shot: ShotNotice) => void>();

  const setStatus = (next: ConnectionStatus): void => {
    if (next === status) return;
    status = next;
    for (const listener of [...statusListeners]) listener(next);
  };

  const refuse = (message: string): void => {
    if (status === 'refused') return;
    refusal = message;
    retryTimer?.();
    retryTimer = undefined;
    setStatus('refused');
    sync.close();
  };

  const sync: SyncClient<MatchState> = createSyncClient<MatchState, MatchAction>({
    roomId,
    actor: playerId,
    credentials: JSON.stringify({ player: playerId, session: sessionId }),
    createTransport: () =>
      watchJoinRefusals(
        createWsClientTransport({ url: deps.serverUrl, ...(deps.createSocket !== undefined ? { createSocket: deps.createSocket } : {}) }),
        refuse,
      ),
    scheduler: deps.scheduler,
    newActionId: deps.newActionId,
    // The client applies the same rules as the server to every entry it receives.
    app,
    rngFor: (seq) => rngForEntry(deps.hash, roomId, seq),
    roleFor: () => 'member',
  });

  /** True when the log has this player present with this page's session. */
  const isJoined = (): boolean => {
    const me = getPlayer(sync.getState(), playerId);
    return me !== undefined && me.present && me.session === sessionId;
  };

  /**
   * Makes sure this page is in the match. A late `leave` of an older connection can remove a player who has already
   * reconnected, so this runs on every state change, not once.
   */
  const ensureJoined = (): void => {
    if (status !== 'connected' || joining || isJoined()) return;
    joining = true;
    joinSentAt = deps.now();
    void sync.submit({ type: 'join', payload: { session: sessionId, fingerprint, mode: intent, name: deps.name } }).then((result) => {
      joining = false;
      if (result.ok) {
        intent = 'join';
        return;
      }
      if (refusesPlayer(result.rejection.code)) {
        refuse(result.rejection.message);
        return;
      }
      retryTimer = deps.scheduler.schedule(JOIN_RETRY_MS, () => {
        retryTimer = undefined;
        ensureJoined();
      });
    });
  };

  /**
   * The join entry of this page carries the server time it was applied at, which gives the offset between the two
   * clocks (see `joinAppliedAt` for when that was on this page's clock). Entries of an older page (another session) are skipped.
   */
  const estimateClock = (state: MatchState): void => {
    const me = getPlayer(state, playerId);
    if (me === undefined || !me.present || me.session !== sessionId || me.lastJoinAt === offsetFromJoinAt) return;
    offsetFromJoinAt = me.lastJoinAt;
    clockOffset = me.lastJoinAt - joinAppliedAt(joinSentAt, deps.now());
    joinSentAt = undefined;
  };

  sync.onChange((state, seq) => {
    const previous = view;
    estimateClock(state);
    view = viewOf(state, seq, playerId, rules, roomId);
    for (const listener of [...viewListeners]) listener(view, previous);
    ensureJoined();
  });

  const mapConnection = (state: ConnectionState): ConnectionStatus => {
    switch (state) {
      case 'joined':
        return 'connected';
      case 'reconnecting':
        return 'reconnecting';
      case 'closed':
        return 'closed';
      default:
        return 'connecting';
    }
  };
  sync.onStateChange((state) => {
    // A join sent before a drop is sent again by the client after the reconnect, at a time this page does not see.
    if (state !== 'joined') joinSentAt = undefined;
    if (status === 'refused') return;
    setStatus(mapConnection(state));
    ensureJoined();
  });

  sync.onEphemeral(({ payload }) => {
    const message = decodeEphemeral(payload);
    if (message === undefined || message.from === playerId) return;
    if (message.kind === 'pose') for (const listener of [...poseListeners]) listener(message.from, message.pose);
    else for (const listener of [...shotListeners]) listener(message.from, message.shot);
  });

  const outcomeOf = async (pending: ReturnType<SyncClient<MatchState>['submit']>): Promise<ActionOutcome> => {
    const result = await pending;
    return result.ok ? { ok: true } : { ok: false, reason: result.rejection.message };
  };

  return {
    roomId,
    selfId: playerId,
    rules: rulesView,
    start() {
      if (started) return;
      started = true;
      sync.start();
    },
    close() {
      retryTimer?.();
      retryTimer = undefined;
      sync.close();
      if (status !== 'refused') setStatus('closed');
    },
    status: () => status,
    refusal: () => refusal,
    onStatus(listener) {
      statusListeners.add(listener);
      return () => void statusListeners.delete(listener);
    },
    view: () => view,
    serverNow: () => (clockOffset === undefined ? undefined : deps.now() + clockOffset),
    onView(listener) {
      viewListeners.add(listener);
      return () => void viewListeners.delete(listener);
    },
    sendPose(pose) {
      if (status !== 'connected') return;
      const now = deps.now();
      if (now - lastPoseAt < 1000 / deps.net.poseHz - POSE_JITTER_MS) return;
      lastPoseAt = now;
      poseCounter += 1;
      sync.sendEphemeral(poseMessage({ ...pose, seq: poseCounter }));
    },
    sendShot(shot) {
      if (status === 'connected') sync.sendEphemeral(shotMessage(shot));
    },
    onPose(listener) {
      poseListeners.add(listener);
      return () => void poseListeners.delete(listener);
    },
    onShot(listener) {
      shotListeners.add(listener);
      return () => void shotListeners.delete(listener);
    },
    reportHit(hit: HitReport) {
      // The rules use whole centimetres. A distance that is not a finite number counts as point-blank.
      const distanceCm = Number.isFinite(hit.distanceMeters) ? Math.min(1_000_000, Math.max(0, Math.round(hit.distanceMeters * 100))) : 0;
      return outcomeOf(sync.submit({ type: 'hit', payload: { target: hit.target, part: hit.part, distanceCm } }));
    },
    requestRespawn() {
      return outcomeOf(sync.submit({ type: 'respawn', payload: {} }));
    },
    requestTransform(to) {
      return outcomeOf(sync.submit({ type: 'transform', payload: { to } }));
    },
    requestPickup(kit) {
      return outcomeOf(sync.submit({ type: 'pickup', payload: { kit } }));
    },
    requestStart() {
      return outcomeOf(sync.submit({ type: 'start', payload: {} }));
    },
  };
}
