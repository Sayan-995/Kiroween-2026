import type { AppDefinition, Context, HashAlgorithm, Result } from '@syncengine/contracts';
import { MATCH_ACTIONS } from './actions.js';
import { REFUSALS, formNotReady } from './refusals.js';
import { MATCH_ID_PATTERN, SOLDIER, START_DELAY_MS, rulesFingerprint } from './rules.js';
import type { MatchRules } from './rules.js';
import { formAt, getPlayer, getPresentPlayer, hasStarted, playerCount } from './state.js';
import type { MatchAction, MatchPlayer, MatchRoom, MatchState } from './state.js';

/**
 * Bump when `validate` or `apply` change their meaning, so an old log is never read with new rules unnoticed.
 * 2: rooms are created once, have a lobby that ends at `startsAt`, and players start on distinct spawn points.
 *    A player who leaves during the match goes absent and may rejoin.
 * 3: the `transform` action; animal forms last `maxFormMs`, need `formCooldownMs` between them, and cannot attack.
 * 4: the `start` action: the host ends the lobby early, and the match starts `START_DELAY_MS` later.
 */
export const MATCH_APP_VERSION = 4;
export const MATCH_APP_ID = 'game2-match';

const OK: Result = { ok: true };
const refuse = (message: string): Result => ({ ok: false, message });

export interface MatchAppDeps {
  readonly rules: MatchRules;
  readonly hash: HashAlgorithm;
}

/**
 * The shared rules of a match: the room and its lobby, who is in it, health, hits, deaths, respawns.
 * Pure and deterministic: time comes from `ctx.time`, randomness from `ctx.rng`, and nothing else is read.
 * The phase is never stored: an entry is in the lobby when its `ctx.time` is before `room.startsAt`.
 * Positions are not part of it; they travel over the unlogged channel.
 */
export function createMatchApp({ rules, hash }: MatchAppDeps): AppDefinition<MatchState, MatchAction> {
  const fingerprint = rulesFingerprint(rules, hash);
  const spawnCount = rules.spawnPoints.length;
  const headDamage = rules.bodyDamage * rules.headMultiplier;

  function validate(state: MatchState, action: MatchAction, ctx: Context): Result {
    const me = getPlayer(state, ctx.actor);
    switch (action.type) {
      case 'join': {
        if (!MATCH_ID_PATTERN.test(ctx.actor)) return refuse(REFUSALS.badId);
        if (action.payload.fingerprint !== fingerprint) return refuse(REFUSALS.rules);
        // A player who is already in, or who left during the match (a page refresh or a dropped connection), may
        // always come back.
        if (me !== undefined) return OK;
        if (action.payload.mode === 'create') return state.room === null ? OK : refuse(REFUSALS.codeInUse);
        if (state.room === null) return refuse(REFUSALS.noRoom);
        if (hasStarted(state, ctx.time)) return refuse(REFUSALS.started);
        if (playerCount(state) >= rules.maxPlayers) return refuse(REFUSALS.full);
        return OK;
      }
      case 'leave':
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (me.session !== action.payload.session) return refuse('Another page of this player has joined.');
        return OK;
      case 'hit': {
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        const shooter = getPresentPlayer(state, ctx.actor);
        if (shooter === undefined || !shooter.alive) return refuse('The shooter is not alive.');
        if (action.payload.target === ctx.actor) return refuse('A player cannot hit itself.');
        const target = getPresentPlayer(state, action.payload.target);
        if (target === undefined) return refuse('The target is not in the room.');
        if (!target.alive) return refuse('The target is already dead.');
        // Checked after the target, so a shot at nobody keeps its old answer; an eagle never fires, so this is rare.
        if (formAt(shooter, ctx.time, rules.maxFormMs) !== SOLDIER) return refuse(REFUSALS.transformedAttack);
        if (ctx.time < target.spawnedAt + rules.spawnProtectionMs) return refuse('The target is protected after its spawn.');
        return OK;
      }
      case 'respawn':
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (me.alive) return refuse('Still alive.');
        if (me.diedAt !== null && ctx.time < me.diedAt + rules.respawnDelayMs) return refuse('Too early to respawn.');
        return OK;
      case 'transform': {
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (!me.alive) return refuse(REFUSALS.deadTransform);
        const to = action.payload.to;
        if (to !== SOLDIER && !rules.animalForms.includes(to)) return refuse(REFUSALS.unknownForm);
        if (to === formAt(me, ctx.time, rules.maxFormMs)) return refuse(REFUSALS.sameForm);
        if (to !== SOLDIER && ctx.time < me.formReadyAt) return refuse(formNotReady(me.formReadyAt - ctx.time));
        return OK;
      }
      case 'start': {
        if (state.room === null) return refuse(REFUSALS.noRoom);
        if (hasStarted(state, ctx.time)) return refuse(REFUSALS.started);
        if (state.room.host !== ctx.actor) return refuse(REFUSALS.hostOnly);
        return OK;
      }
    }
  }

  function apply(state: MatchState, action: MatchAction, ctx: Context): MatchState {
    const me = getPlayer(state, ctx.actor);
    switch (action.type) {
      case 'join': {
        if (me !== undefined) return withPlayer(state, ctx.actor, { ...me, session: action.payload.session, present: true, lastJoinAt: ctx.time });
        const room: MatchRoom =
          state.room === null
            ? { createdAt: ctx.time, startsAt: ctx.time + rules.lobbyDurationMs, host: ctx.actor, joins: 1 }
            : { ...state.room, joins: state.room.joins + 1 };
        const fresh: MatchPlayer = {
          name: action.payload.name,
          order: room.joins - 1,
          health: rules.maxHealth,
          alive: true,
          heightMm: rules.playerHeightMm,
          kills: 0,
          deaths: 0,
          session: action.payload.session,
          present: true,
          lastJoinAt: ctx.time,
          spawnIndex: freeSpawnIndex(state, spawnCount, ctx),
          // Spawn protection counts from the match start, the moment every player appears.
          spawnedAt: room.startsAt,
          diedAt: null,
          killer: null,
          respawns: 0,
          form: SOLDIER,
          formSince: 0,
          formReadyAt: 0,
        };
        return withPlayer({ ...state, room }, ctx.actor, fresh);
      }
      case 'leave':
        // In the lobby the place and the spawn point become free. During the match the player only goes absent, so
        // the same player can come back while new players are refused.
        if (me === undefined) return state;
        return hasStarted(state, ctx.time) ? withPlayer(state, ctx.actor, { ...me, present: false }) : withoutPlayer(state, ctx.actor);
      case 'hit': {
        const target = getPlayer(state, action.payload.target);
        if (me === undefined || target === undefined) return state;
        const health = Math.max(0, target.health - (action.payload.part === 'head' ? headDamage : rules.bodyDamage));
        if (health > 0) return withPlayer(state, action.payload.target, { ...target, health });
        // A dead player is the soldier again. The cooldown keeps running, so dying does not reset it.
        const dead: MatchPlayer = { ...target, health: 0, alive: false, diedAt: ctx.time, killer: ctx.actor, deaths: target.deaths + 1, form: SOLDIER };
        return withPlayer(withPlayer(state, action.payload.target, dead), ctx.actor, { ...me, kills: me.kills + 1 });
      }
      case 'respawn': {
        if (me === undefined) return state;
        return withPlayer(state, ctx.actor, {
          ...me,
          health: rules.maxHealth,
          alive: true,
          diedAt: null,
          killer: null,
          spawnedAt: ctx.time,
          spawnIndex: nextSpawnIndex(me.spawnIndex, spawnCount, ctx),
          respawns: me.respawns + 1,
          form: SOLDIER,
        });
      }
      case 'transform': {
        if (me === undefined) return state;
        if (action.payload.to === SOLDIER) return withPlayer(state, ctx.actor, { ...me, form: SOLDIER, formReadyAt: ctx.time + rules.formCooldownMs });
        return withPlayer(state, ctx.actor, {
          ...me,
          form: action.payload.to,
          formSince: ctx.time,
          // When the form runs to its limit, the cooldown starts at the limit.
          formReadyAt: ctx.time + rules.maxFormMs + rules.formCooldownMs,
        });
      }
      case 'start': {
        if (state.room === null) return state;
        // Never later than the planned start, so a second press cannot push the start back.
        const startsAt = Math.min(state.room.startsAt, ctx.time + START_DELAY_MS);
        // Spawn protection counts from the match start, so every player moves with it.
        const players = Object.fromEntries(Object.entries(state.players).map(([id, player]) => [id, { ...player, spawnedAt: startsAt }]));
        return { room: { ...state.room, startsAt }, players };
      }
    }
  }

  return {
    id: MATCH_APP_ID,
    version: MATCH_APP_VERSION,
    actions: MATCH_ACTIONS,
    initialState: () => ({ room: null, players: {} }),
    validate,
    apply,
    describe(action) {
      switch (action.type) {
        case 'join':
          return action.payload.mode === 'create' ? 'created the room' : 'joined the match';
        case 'leave':
          return 'left the match';
        case 'hit':
          return `hit ${action.payload.target} (${action.payload.part})`;
        case 'respawn':
          return 'respawned';
        case 'transform':
          return `turned into the ${action.payload.to}`;
        case 'start':
          return 'started the match';
      }
    },
  };
}

function withPlayer(state: MatchState, id: string, player: MatchPlayer): MatchState {
  return { ...state, players: { ...state.players, [id]: player } };
}

function withoutPlayer(state: MatchState, id: string): MatchState {
  const players = { ...state.players };
  delete players[id];
  return { ...state, players };
}

/**
 * A random spawn point that no player in the room holds. The rules config guarantees at least `maxPlayers` points that
 * are all far enough apart, so while the room is not full the list of free points is never empty.
 */
function freeSpawnIndex(state: MatchState, count: number, ctx: Context): number {
  const held = new Set(Object.values(state.players).map((p) => p.spawnIndex));
  const free: number[] = [];
  for (let i = 0; i < count; i += 1) if (!held.has(i)) free.push(i);
  if (free.length === 0) return ctx.rng.nextInt(count);
  return free[ctx.rng.nextInt(free.length)] ?? 0;
}

/** A random spawn point that differs from the previous one whenever the list has more than one. */
function nextSpawnIndex(previous: number, count: number, ctx: Context): number {
  if (count <= 1) return 0;
  const draw = ctx.rng.nextInt(count - 1);
  return draw >= previous ? draw + 1 : draw;
}
