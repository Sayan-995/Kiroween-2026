// Public entry point of @game2/match-app: the shared, deterministic match rules and the config parsing.
export { MATCH_APP_ID, MATCH_APP_VERSION, createMatchApp } from './app.js';
export type { MatchAppDeps } from './app.js';
export { MATCH_ACTIONS } from './actions.js';
export { falloffPercent, hitDamage } from './damage.js';
export type { DamageRules, HitPartName } from './damage.js';
export { REFUSALS, formNotReady } from './refusals.js';
export { pickupDistance, wantedKits, wantedPickups } from './pickups.js';
export { formAt, getPlayer, getPresentPlayer, hasEnded, hasStarted, playerCount, reopenerOf, settleVenom, venomDeathAt, venomHealthAt } from './state.js';
export type { JoinMode, MatchAction, MatchPlayer, MatchRoom, MatchState, VenomHolder } from './state.js';
export {
  DEFAULT_RULE_NUMBERS,
  DISPLAY_NAME_PATTERN,
  FORM_NAME_PATTERN,
  MATCH_ID_PATTERN,
  MAX_PICKUPS_PER_PLAYER,
  SOLDIER,
  START_DELAY_MS,
  VENOM_FORM,
  VENOM_TICK_MS,
  rulesFingerprint,
  validateMatchRules,
} from './rules.js';
export type { ConfigError, MatchRuleNumbers, MatchRules, SpawnPoint } from './rules.js';
export {
  DEFAULT_NET_OPTIONS,
  DEFAULT_SERVER_OPTIONS,
  DEFAULT_UI_OPTIONS,
  SPAWN_POINTS_FORMAT_VERSION,
  buildRules,
  parseMatchConfig,
  parseSpawnPoints,
} from './config.js';
export type { MatchConfig, NetOptions, ServerOptions, UiOptions } from './config.js';
