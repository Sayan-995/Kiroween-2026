import type { AppDefinition, Context, HashAlgorithm, Result } from '@syncengine/contracts';
import { MATCH_ACTIONS } from './actions.js';
import { hitDamage } from './damage.js';
import { REFUSALS, formNotReady } from './refusals.js';
import { MATCH_ID_PATTERN, SOLDIER, START_DELAY_MS, rulesFingerprint } from './rules.js';
import type { MatchRules } from './rules.js';
import { formAt, getPlayer, getPresentPlayer, hasEnded, hasStarted, playerCount } from './state.js';
import type { MatchAction, MatchKit, MatchPlayer, MatchRoom, MatchState } from './state.js';

/**
 * Bump when `validate` or `apply` change their meaning, so an old log is never read with new rules unnoticed.
 * 2: rooms are created once, have a lobby that ends at `startsAt`, and players start on distinct spawn points.
 *    A player who leaves during the match goes absent and may rejoin.
 * 3: the `transform` action; animal forms last `maxFormMs`, need `formCooldownMs` between them, and cannot attack.
 * 4: a hit carries `distanceCm`; its damage falls off with distance and is capped at `maxHitDamage`.
 * 5: the match ends `matchDurationMs` after the start; then hits, respawns and transformations are refused.
 * 6: health kits: placed on random spawn points at room creation; `pickup` heals and moves the kit.
 * 7: the `start` action: the host ends the lobby early, and the match (and the kits) start `START_DELAY_MS` later.
 */
export const MATCH_APP_VERSION = 7;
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
  const ended = (state: MatchState, ctx: Context): boolean => hasEnded(state, ctx.time, rules.matchDurationMs);
  /** Whole health a kit gives: the percent of the maximum, rounded down, at least 1. */
  const kitHealth = Math.max(1, Math.floor((rules.maxHealth * rules.healthKitPercent) / 100));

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
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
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
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (me.alive) return refuse('Still alive.');
        if (me.diedAt !== null && ctx.time < me.diedAt + rules.respawnDelayMs) return refuse('Too early to respawn.');
        return OK;
      case 'transform': {
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (!me.alive) return refuse(REFUSALS.deadTransform);
        const to = action.payload.to;
        if (to !== SOLDIER && !rules.animalForms.includes(to)) return refuse(REFUSALS.unknownForm);
        if (to === formAt(me, ctx.time, rules.maxFormMs)) return refuse(REFUSALS.sameForm);
        if (to !== SOLDIER && ctx.time < me.formReadyAt) return refuse(formNotReady(me.formReadyAt - ctx.time));
        return OK;
      }
      case 'pickup': {
        // Like a hit, the player's own game decides that it reached the kit; the rules check only the state.
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
        if (me === undefined || !me.present || !me.alive) return refuse('The player is not alive.');
        const kit = state.kits[action.payload.kit];
        if (kit === undefined) return refuse(REFUSALS.noKit);
        if (ctx.time < kit.availableAt) return refuse(REFUSALS.kitNotReady);
        if (me.health >= rules.maxHealth) return refuse(REFUSALS.healthFull);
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
        // The kits are laid out once, when the room is created, and can be picked up from the match start.
        const kits = state.room === null ? placeKits(rules.healthKitCount, spawnCount, room.startsAt, ctx) : state.kits;
        return withPlayer({ ...state, room, kits }, ctx.actor, fresh);
      }
      case 'leave':
        // In the lobby the place and the spawn point become free. During the match the player only goes absent, so
        // the same player can come back while new players are refused.
        if (me === undefined) return state;
        return hasStarted(state, ctx.time) ? withPlayer(state, ctx.actor, { ...me, present: false }) : withoutPlayer(state, ctx.actor);
      case 'hit': {
        const target = getPlayer(state, action.payload.target);
        if (me === undefined || target === undefined) return state;
        const health = Math.max(0, target.health - hitDamage(rules, action.payload.part, action.payload.distanceCm));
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
      case 'pickup': {
        const kit = state.kits[action.payload.kit];
        if (me === undefined || kit === undefined) return state;
        const health = Math.min(rules.maxHealth, me.health + kitHealth);
        // The kit moves to a point no other kit holds, and is back after the wait.
        const kits = state.kits.map((k, index) =>
          index === action.payload.kit ? { spot: otherSpot(state.kits, kit.spot, spawnCount, ctx), availableAt: ctx.time + rules.healthKitRespawnMs } : k,
        );
        return withPlayer({ ...state, kits }, ctx.actor, { ...me, health });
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
        // The kits were made available from the planned start; they move with it.
        const plannedStart = state.room.startsAt;
        const kits = state.kits.map((kit) => (kit.availableAt === plannedStart ? { ...kit, availableAt: startsAt } : kit));
        return { ...state, room: { ...state.room, startsAt }, players, kits };
      }
    }
  }

  return {
    id: MATCH_APP_ID,
    version: MATCH_APP_VERSION,
    actions: MATCH_ACTIONS,
    initialState: () => ({ room: null, players: {}, kits: [] }),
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
        case 'pickup':
          return `picked up health kit ${action.payload.kit}`;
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

/** `count` kits on distinct random points (a partial shuffle of the point list with the entry's random numbers). */
function placeKits(count: number, spots: number, availableAt: number, ctx: Context): MatchKit[] {
  const order = Array.from({ length: spots }, (_, i) => i);
  const kits: MatchKit[] = [];
  for (let i = 0; i < Math.min(count, spots); i += 1) {
    const pick = i + ctx.rng.nextInt(spots - i);
    const chosen = order[pick] ?? 0;
    order[pick] = order[i] ?? 0;
    order[i] = chosen;
    kits.push({ spot: chosen, availableAt });
  }
  return kits;
}

/** A random point that no kit holds now (the picked-up kit's own point included). The rules keep one free at least. */
function otherSpot(kits: readonly MatchKit[], current: number, spots: number, ctx: Context): number {
  const held = new Set(kits.map((k) => k.spot));
  const free: number[] = [];
  for (let i = 0; i < spots; i += 1) if (!held.has(i)) free.push(i);
  if (free.length === 0) return current;
  return free[ctx.rng.nextInt(free.length)] ?? current;
}

/** A random spawn point that differs from the previous one whenever the list has more than one. */
function nextSpawnIndex(previous: number, count: number, ctx: Context): number {
  if (count <= 1) return 0;
  const draw = ctx.rng.nextInt(count - 1);
  return draw >= previous ? draw + 1 : draw;
}
