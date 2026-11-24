import type { AppDefinition, Context, HashAlgorithm, Result } from '@syncengine/contracts';
import { MATCH_ACTIONS } from './actions.js';
import { hitDamage } from './damage.js';
import { REFUSALS, formNotReady } from './refusals.js';
import { MATCH_ID_PATTERN, SOLDIER, START_DELAY_MS, VENOM_FORM, VENOM_TICK_MS, rulesFingerprint } from './rules.js';
import type { MatchRules } from './rules.js';
import { formAt, getPlayer, getPresentPlayer, hasEnded, hasStarted, playerCount, reopenerOf, settleVenom, venomDeathAt, venomHealthAt } from './state.js';
import type { MatchAction, MatchPlayer, MatchRoom, MatchState } from './state.js';

/**
 * Bump when `validate` or `apply` change their meaning, so an old log is never read with new rules unnoticed.
 * 2: rooms are created once, have a lobby that ends at `startsAt`, and players start on distinct spawn points.
 *    A player who leaves during the match goes absent and may rejoin.
 * 3: the `transform` action; animal forms last `maxFormMs` and need `formCooldownMs` between them.
 * 4: a hit carries `distanceCm`; its damage falls off with distance and is capped at `maxHitDamage`.
 * 5: the match ends `matchDurationMs` after the start; then hits, respawns and transformations are refused.
 * 6: health kits: placed on random spawn points at room creation; `pickup` heals and moves the kit.
 * 7: the `start` action: the host ends the lobby early, and the match (and the kits) start `START_DELAY_MS` later.
 * 8: the snake's `bite` and its venom (health lost every second until a kit, a respawn or death), and `succumb`,
 *    which records a death by venom.
 * 9: the `reopen` action: after the end the host opens the room for a new game (a new lobby, fresh scores). New
 *    players are refused from the host's start press on, and after the end until the reopen.
 * 10: ammo packs: placed like the kits on spawn points no kit holds; `ammo` hands over a pack (the player's own game
 *     adds its rounds) and moves it, back after `ammoPackRespawnMs`.
 * 11: kits and packs belong to each player (`kitsReadyAt`, `ammoReadyAt`); the room keeps only when each is back, and
 *     the player's own page places them. The room-wide `kits` and `ammoPacks` are gone.
 * 12: animal forms may attack: the eagle's dive and Kong's landing slam send a hit like a shot (versions 3 to 11
 *     refused every hit from a transformed player). A hit's damage depends on the zone it struck (part: head, body,
 *     arm or leg).
 * 13: changing back to the soldier early shortens the cooldown to the share of the form that was used (half the form,
 *     half the cooldown); a form that ran to its limit still waits the whole cooldown.
 */
export const MATCH_APP_VERSION = 13;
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
  /** The venom stops working when the match ends, so the final health and scores stay as they were. */
  const venomTime = (state: MatchState, time: number): number => (state.room === null ? time : Math.min(time, state.room.startsAt + rules.matchDurationMs));
  const healthNow = (state: MatchState, player: MatchPlayer, time: number): number =>
    venomHealthAt(player, venomTime(state, time), rules.venomDamagePerSecond, VENOM_TICK_MS);
  /** Alive in the state and not yet killed by venom whose death has not been recorded. */
  const livingAt = (state: MatchState, player: MatchPlayer, time: number): boolean => player.alive && healthNow(state, player, time) > 0;
  const settled = (state: MatchState, player: MatchPlayer, time: number): MatchPlayer =>
    settleVenom(player, venomTime(state, time), rules.venomDamagePerSecond, VENOM_TICK_MS);
  /** A player's own kits and packs, all there: at a join, and again when the room opens for a new game. */
  const freshPickups = (): Pick<MatchPlayer, 'kitsReadyAt' | 'ammoReadyAt'> => ({
    kitsReadyAt: Array.from({ length: rules.healthKitCount }, () => 0),
    ammoReadyAt: Array.from({ length: rules.ammoPackCount }, () => 0),
  });

  /** `target` dies at `time`; the kill goes to `killerId` when that is another player of the room. */
  function kill(state: MatchState, targetId: string, target: MatchPlayer, killerId: string | null, time: number): MatchState {
    // A dead player is the soldier again, and the venom ends. The cooldown keeps running, so dying does not reset it.
    const dead: MatchPlayer = { ...target, health: 0, alive: false, diedAt: time, killer: killerId, deaths: target.deaths + 1, form: SOLDIER, poisonedAt: null, poisonedBy: null };
    const next = withPlayer(state, targetId, dead);
    const killer = killerId === null || killerId === targetId ? undefined : getPlayer(next, killerId);
    return killer === undefined || killerId === null ? next : withPlayer(next, killerId, { ...killer, kills: killer.kills + 1 });
  }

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
        // After the end the room stays closed to new players until the host opens it for a new game.
        if (ended(state, ctx)) return refuse(REFUSALS.inactive);
        if (hasStarted(state, ctx.time) || state.room.startPressed) return refuse(REFUSALS.started);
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
        if (shooter === undefined || !livingAt(state, shooter, ctx.time)) return refuse('The shooter is not alive.');
        if (action.payload.target === ctx.actor) return refuse('A player cannot hit itself.');
        const target = getPresentPlayer(state, action.payload.target);
        if (target === undefined) return refuse('The target is not in the room.');
        if (!livingAt(state, target, ctx.time)) return refuse('The target is already dead.');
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
        if (!livingAt(state, me, ctx.time)) return refuse(REFUSALS.deadTransform);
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
        if (me === undefined || !me.present || !livingAt(state, me, ctx.time)) return refuse('The player is not alive.');
        // The player's own kit: nobody else has it, so two players never race for one.
        const readyAt = me.kitsReadyAt[action.payload.kit];
        if (readyAt === undefined) return refuse(REFUSALS.noKit);
        if (ctx.time < readyAt) return refuse(REFUSALS.kitNotReady);
        // A kit always cures the venom, even when the health is still full.
        if (me.poisonedAt === null && me.health >= rules.maxHealth) return refuse(REFUSALS.healthFull);
        return OK;
      }
      case 'ammo': {
        // Like a kit, the player's own game decides that it reached the pack; the rules check only the state.
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
        if (me === undefined || !me.present || !livingAt(state, me, ctx.time)) return refuse('The player is not alive.');
        const readyAt = me.ammoReadyAt[action.payload.pack];
        if (readyAt === undefined) return refuse(REFUSALS.noAmmoPack);
        if (ctx.time < readyAt) return refuse(REFUSALS.ammoPackNotReady);
        return OK;
      }
      case 'bite': {
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (ended(state, ctx)) return refuse(REFUSALS.ended);
        const biter = getPresentPlayer(state, ctx.actor);
        if (biter === undefined || !livingAt(state, biter, ctx.time)) return refuse('The biter is not alive.');
        if (action.payload.target === ctx.actor) return refuse('A player cannot bite itself.');
        const target = getPresentPlayer(state, action.payload.target);
        if (target === undefined) return refuse('The target is not in the room.');
        if (!livingAt(state, target, ctx.time)) return refuse('The target is already dead.');
        if (formAt(biter, ctx.time, rules.maxFormMs) !== VENOM_FORM) return refuse(REFUSALS.notVenomous);
        if (ctx.time < biter.biteReadyAt) return refuse(REFUSALS.biteNotReady);
        if (ctx.time < target.spawnedAt + rules.spawnProtectionMs) return refuse('The target is protected after its spawn.');
        return OK;
      }
      case 'succumb': {
        // Not refused after the end: the venom stops at the end, so only a death before it can be recorded then.
        if (!hasStarted(state, ctx.time)) return refuse(REFUSALS.notStarted);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        const target = getPlayer(state, action.payload.target);
        if (target === undefined) return refuse('The target is not in the room.');
        if (!target.alive) return refuse('The target is already dead.');
        if (target.poisonedAt === null || healthNow(state, target, ctx.time) > 0) return refuse(REFUSALS.venomNotDone);
        return OK;
      }
      case 'start': {
        if (state.room === null) return refuse(REFUSALS.noRoom);
        if (hasStarted(state, ctx.time)) return refuse(REFUSALS.started);
        if (state.room.host !== ctx.actor) return refuse(REFUSALS.hostOnly);
        return OK;
      }
      case 'reopen': {
        if (state.room === null) return refuse(REFUSALS.noRoom);
        if (!ended(state, ctx)) return refuse(REFUSALS.notOver);
        if (me === undefined || !me.present) return refuse('Not in the room.');
        if (reopenerOf(state) !== ctx.actor) return refuse(REFUSALS.hostOnlyReopen);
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
            ? { createdAt: ctx.time, startsAt: ctx.time + rules.lobbyDurationMs, host: ctx.actor, joins: 1, round: 1, startPressed: false }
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
          poisonedAt: null,
          poisonedBy: null,
          biteReadyAt: 0,
          // Every kit and pack of the player is there from the start (pickups are refused in the lobby anyway).
          ...freshPickups(),
        };
        return withPlayer({ ...state, room }, ctx.actor, fresh);
      }
      case 'leave':
        // In the lobby the place and the spawn point become free. During the match the player only goes absent, so
        // the same player can come back while new players are refused.
        if (me === undefined) return state;
        return hasStarted(state, ctx.time) ? withPlayer(state, ctx.actor, { ...me, present: false }) : withoutPlayer(state, ctx.actor);
      case 'hit': {
        const found = getPlayer(state, action.payload.target);
        if (me === undefined || found === undefined) return state;
        // The venom of the past seconds first, so the hit takes its damage from the health the target has now.
        const target = settled(state, found, ctx.time);
        const health = Math.max(0, target.health - hitDamage(rules, action.payload.part, action.payload.distanceCm));
        if (health > 0) return withPlayer(state, action.payload.target, { ...target, health });
        return kill(state, action.payload.target, target, ctx.actor, ctx.time);
      }
      case 'bite': {
        const found = getPlayer(state, action.payload.target);
        if (me === undefined || found === undefined) return state;
        const bitten = withPlayer(state, ctx.actor, { ...me, biteReadyAt: ctx.time + rules.biteCooldownMs });
        const target = settled(bitten, found, ctx.time);
        const health = Math.max(0, target.health - rules.biteDamage);
        if (health <= 0) return kill(bitten, action.payload.target, target, ctx.actor, ctx.time);
        // A second bite keeps the venom's rhythm; the kill goes to whoever bit last.
        const poisonedAt = rules.venomDamagePerSecond > 0 ? (target.poisonedAt ?? ctx.time) : null;
        return withPlayer(bitten, action.payload.target, { ...target, health, poisonedAt, poisonedBy: poisonedAt === null ? null : ctx.actor });
      }
      case 'succumb': {
        const target = getPlayer(state, action.payload.target);
        if (target === undefined) return state;
        // The death counts from the moment the venom took the last health, so the respawn wait is the same on every screen.
        const diedAt = Math.min(ctx.time, venomDeathAt(target, rules.venomDamagePerSecond, VENOM_TICK_MS) ?? ctx.time);
        return kill(state, action.payload.target, target, target.poisonedBy, diedAt);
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
          poisonedAt: null,
          poisonedBy: null,
        });
      }
      case 'pickup': {
        if (me === undefined) return state;
        // The kit heals and ends the venom.
        const now = settled(state, me, ctx.time);
        const health = Math.min(rules.maxHealth, now.health + kitHealth);
        // The kit is back after the wait; the player's page then puts it in a new place.
        const kitsReadyAt = me.kitsReadyAt.map((at, index) => (index === action.payload.kit ? ctx.time + rules.healthKitRespawnMs : at));
        return withPlayer(state, ctx.actor, { ...now, health, poisonedAt: null, poisonedBy: null, kitsReadyAt });
      }
      case 'ammo': {
        if (me === undefined) return state;
        // The rounds go into the player's own weapon; the room only keeps when the pack is back.
        const ammoReadyAt = me.ammoReadyAt.map((at, index) => (index === action.payload.pack ? ctx.time + rules.ammoPackRespawnMs : at));
        return withPlayer(state, ctx.actor, { ...me, ammoReadyAt });
      }
      case 'transform': {
        if (me === undefined) return state;
        if (action.payload.to === SOLDIER) {
          // The cooldown is the share of the form that was used: leaving early with magic left waits less.
          const used = Math.max(0, Math.min(rules.maxFormMs, ctx.time - me.formSince));
          return withPlayer(state, ctx.actor, { ...me, form: SOLDIER, formReadyAt: ctx.time + Math.floor((rules.formCooldownMs * used) / rules.maxFormMs) });
        }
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
        return { ...state, room: { ...state.room, startsAt, startPressed: true }, players };
      }
      case 'reopen': {
        if (state.room === null) return state;
        const startsAt = ctx.time + rules.lobbyDurationMs;
        // Players whose page left during the game lose their seat; the others start again from nothing, each on its
        // own spawn point. Taken in join order so the choice does not depend on how the record was built.
        const stay = Object.entries(state.players)
          .filter(([, player]) => player.present)
          .sort(([, a], [, b]) => a.order - b.order);
        let next: MatchState = { ...state, players: {} };
        for (const [id, player] of stay) {
          next = withPlayer(next, id, {
            ...player,
            health: rules.maxHealth,
            alive: true,
            kills: 0,
            deaths: 0,
            spawnIndex: freeSpawnIndex(next, spawnCount, ctx),
            spawnedAt: startsAt,
            diedAt: null,
            killer: null,
            // A new count tells every view that the player jumped to a new place.
            respawns: player.respawns + 1,
            form: SOLDIER,
            formSince: 0,
            formReadyAt: 0,
            poisonedAt: null,
            poisonedBy: null,
            biteReadyAt: 0,
            ...freshPickups(),
          });
        }
        const room: MatchRoom = { ...state.room, createdAt: ctx.time, startsAt, host: ctx.actor, round: state.room.round + 1, startPressed: false };
        return { ...next, room };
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
        case 'pickup':
          return `picked up health kit ${action.payload.kit}`;
        case 'ammo':
          return `picked up ammo pack ${action.payload.pack}`;
        case 'start':
          return 'started the match';
        case 'reopen':
          return 'opened the room for a new game';
        case 'bite':
          return `bit ${action.payload.target}`;
        case 'succumb':
          return `recorded that ${action.payload.target} died of venom`;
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
