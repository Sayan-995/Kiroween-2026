import type { AppDefinition, Context, HashAlgorithm, Result } from '@syncengine/contracts';
import { MATCH_ACTIONS } from './actions.js';
import { MATCH_ID_PATTERN, rulesFingerprint } from './rules.js';
import type { MatchRules } from './rules.js';
import { getPlayer, playerCount } from './state.js';
import type { MatchAction, MatchPlayer, MatchState } from './state.js';

/** Bump when `validate` or `apply` change their meaning, so an old log is never read with new rules unnoticed. */
export const MATCH_APP_VERSION = 1;
export const MATCH_APP_ID = 'game2-match';

const OK: Result = { ok: true };
const refuse = (message: string): Result => ({ ok: false, message });

export interface MatchAppDeps {
  readonly rules: MatchRules;
  readonly hash: HashAlgorithm;
}

/**
 * The shared rules of a match: who is in the room, health, hits, deaths, respawns.
 * Pure and deterministic: time comes from `ctx.time`, randomness from `ctx.rng`, and nothing else is read.
 * Positions are not part of it; they travel over the unlogged channel.
 */
export function createMatchApp({ rules, hash }: MatchAppDeps): AppDefinition<MatchState, MatchAction> {
  const fingerprint = rulesFingerprint(rules, hash);
  const spawnCount = rules.spawnPoints.length;
  const headDamage = rules.bodyDamage * rules.headMultiplier;

  function validate(state: MatchState, action: MatchAction, ctx: Context): Result {
    const me = getPlayer(state, ctx.actor);
    switch (action.type) {
      case 'join':
        if (!MATCH_ID_PATTERN.test(ctx.actor)) return refuse('Invalid player id.');
        if (action.payload.fingerprint !== fingerprint) return refuse('The rules differ from the server. Restart the server and reload the page.');
        if (me === undefined && playerCount(state) >= rules.maxPlayers) return refuse(`The room is full (${rules.maxPlayers} players).`);
        return OK;
      case 'leave':
        if (me === undefined) return refuse('Not in the room.');
        if (me.session !== action.payload.session) return refuse('Another page of this player has joined.');
        return OK;
      case 'hit': {
        if (me === undefined || !me.alive) return refuse('The shooter is not alive.');
        if (action.payload.target === ctx.actor) return refuse('A player cannot hit itself.');
        const target = getPlayer(state, action.payload.target);
        if (target === undefined) return refuse('The target is not in the room.');
        if (!target.alive) return refuse('The target is already dead.');
        if (ctx.time < target.spawnedAt + rules.spawnProtectionMs) return refuse('The target is protected after its spawn.');
        return OK;
      }
      case 'respawn':
        if (me === undefined) return refuse('Not in the room.');
        if (me.alive) return refuse('Still alive.');
        if (me.diedAt !== null && ctx.time < me.diedAt + rules.respawnDelayMs) return refuse('Too early to respawn.');
        return OK;
    }
  }

  function apply(state: MatchState, action: MatchAction, ctx: Context): MatchState {
    const me = getPlayer(state, ctx.actor);
    switch (action.type) {
      case 'join': {
        if (me !== undefined) return withPlayer(state, ctx.actor, { ...me, session: action.payload.session });
        const fresh: MatchPlayer = {
          health: rules.maxHealth,
          alive: true,
          heightMm: rules.playerHeightMm,
          kills: 0,
          deaths: 0,
          session: action.payload.session,
          spawnIndex: ctx.rng.nextInt(spawnCount),
          spawnedAt: ctx.time,
          diedAt: null,
          killer: null,
          respawns: 0,
        };
        return withPlayer(state, ctx.actor, fresh);
      }
      case 'leave':
        return withoutPlayer(state, ctx.actor);
      case 'hit': {
        const target = getPlayer(state, action.payload.target);
        if (me === undefined || target === undefined) return state;
        const health = Math.max(0, target.health - (action.payload.part === 'head' ? headDamage : rules.bodyDamage));
        if (health > 0) return withPlayer(state, action.payload.target, { ...target, health });
        const dead: MatchPlayer = { ...target, health: 0, alive: false, diedAt: ctx.time, killer: ctx.actor, deaths: target.deaths + 1 };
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
        });
      }
    }
  }

  return {
    id: MATCH_APP_ID,
    version: MATCH_APP_VERSION,
    actions: MATCH_ACTIONS,
    initialState: () => ({ players: {} }),
    validate,
    apply,
    describe(action) {
      switch (action.type) {
        case 'join':
          return 'joined the match';
        case 'leave':
          return 'left the match';
        case 'hit':
          return `hit ${action.payload.target} (${action.payload.part})`;
        case 'respawn':
          return 'respawned';
      }
    },
  };
}

function withPlayer(state: MatchState, id: string, player: MatchPlayer): MatchState {
  return { players: { ...state.players, [id]: player } };
}

function withoutPlayer(state: MatchState, id: string): MatchState {
  const players = { ...state.players };
  delete players[id];
  return { players };
}

/** A random spawn point that differs from the previous one whenever the list has more than one. */
function nextSpawnIndex(previous: number, count: number, ctx: Context): number {
  if (count <= 1) return 0;
  const draw = ctx.rng.nextInt(count - 1);
  return draw >= previous ? draw + 1 : draw;
}
