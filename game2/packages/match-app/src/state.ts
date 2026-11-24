/** One player in the shared match state. Every number is a safe integer. */
export interface MatchPlayer {
  /** Display name given at the first join. */
  readonly name: string;
  /** 0 for the player who created the room, then 1, 2, ... in the order of first joins. */
  readonly order: number;
  readonly health: number;
  readonly alive: boolean;
  readonly heightMm: number;
  readonly kills: number;
  readonly deaths: number;
  /** Id of the page that joined last. A late `leave` from an older page does not match it. */
  readonly session: string;
  /**
   * False after the player's page left during the match. The player keeps its place, health and score, so a page
   * refresh or a dropped connection can come back after the start, when new players are refused.
   */
  readonly present: boolean;
  /** Logical time of this player's latest join, a rejoin included. Lets that page estimate the server clock. */
  readonly lastJoinAt: number;
  /** Index into the spawn point list. */
  readonly spawnIndex: number;
  /** Logical time of the match start or the last respawn. */
  readonly spawnedAt: number;
  /** Logical time of death, or null while alive. */
  readonly diedAt: number | null;
  readonly killer: string | null;
  readonly respawns: number;
  /** The form logged last: `soldier` or an animal form. See `formAt` for the form the rules use at a time. */
  readonly form: string;
  /** Logical time the animal form was taken. */
  readonly formSince: number;
  /** Logical time from which the next transformation into an animal is allowed. */
  readonly formReadyAt: number;
  /**
   * Null unless a venomous bite is working on the player. Otherwise the logical time from which `health` loses
   * `venomDamagePerSecond` every whole second (see `venomHealthAt`). A health kit, a respawn or death ends it.
   */
  readonly poisonedAt: number | null;
  /** Who bit the player last: the kill goes to that player when the venom kills. */
  readonly poisonedBy: string | null;
  /** Logical time from which this player may bite again. */
  readonly biteReadyAt: number;
}

/** The room itself: when it was created, when the lobby ends, and who created it. */
export interface MatchRoom {
  readonly createdAt: number;
  /** End of the lobby. From this logical time on no new player can join, and hits and respawns are allowed. */
  readonly startsAt: number;
  readonly host: string;
  /** Counts first joins; gives each new player its `order`. */
  readonly joins: number;
}

/** A health kit lying on the island. Picking it up moves it to another random spot, where it appears again later. */
export interface MatchKit {
  /** Index into the spawn point list: the kits lie on those points, which are known to be open ground. */
  readonly spot: number;
  /** Logical time from which the kit can be picked up (and is drawn). */
  readonly availableAt: number;
}

export interface MatchState {
  /** Null until a player creates the room. */
  readonly room: MatchRoom | null;
  readonly players: Readonly<Record<string, MatchPlayer>>;
  /** The health kits, placed when the room is created. Their index is their id. */
  readonly kits: readonly MatchKit[];
}

export type JoinMode = 'create' | 'join';

export type MatchAction =
  | {
      readonly type: 'join';
      readonly payload: { readonly session: string; readonly fingerprint: string; readonly mode: JoinMode; readonly name: string };
    }
  | { readonly type: 'leave'; readonly payload: { readonly session: string } }
  | { readonly type: 'hit'; readonly payload: { readonly target: string; readonly part: 'head' | 'body' | 'arm' | 'leg'; readonly distanceCm: number } }
  | { readonly type: 'respawn'; readonly payload: Record<string, never> }
  | { readonly type: 'transform'; readonly payload: { readonly to: string } }
  | { readonly type: 'pickup'; readonly payload: { readonly kit: number } }
  | { readonly type: 'start'; readonly payload: Record<string, never> }
  /** A venomous bite: some health at once, then the venom (see `MatchPlayer.poisonedAt`). */
  | { readonly type: 'bite'; readonly payload: { readonly target: string } }
  /** Records the death of `target`, whose venom has taken its last health. Any player in the room may send it. */
  | { readonly type: 'succumb'; readonly payload: { readonly target: string } };

/** What the venom functions need of a player. */
export type VenomHolder = Pick<MatchPlayer, 'health' | 'poisonedAt'>;

/**
 * The player's health at logical time `time` with the venom counted: `health` minus `perSecond` for every whole
 * `VENOM_TICK_MS` since `poisonedAt`, never below 0. Like the end of an animal form, the venom needs no timer.
 */
export function venomHealthAt(player: VenomHolder, time: number, perSecond: number, tickMs: number): number {
  if (player.poisonedAt === null || time <= player.poisonedAt) return player.health;
  const ticks = Math.floor((time - player.poisonedAt) / tickMs);
  return Math.max(0, player.health - ticks * perSecond);
}

/** Logical time at which the venom takes the last health, or null when it never will (no venom, or none that hurts). */
export function venomDeathAt(player: VenomHolder, perSecond: number, tickMs: number): number | null {
  if (player.poisonedAt === null || perSecond <= 0) return null;
  return player.poisonedAt + Math.ceil(player.health / perSecond) * tickMs;
}

/**
 * The player with the venom of the past written into `health`, as of `time`: the whole seconds that have passed are
 * taken off and `poisonedAt` moves on by as many, so the next second still comes at the same moment.
 */
export function settleVenom<T extends VenomHolder>(player: T, time: number, perSecond: number, tickMs: number): T {
  if (player.poisonedAt === null || time <= player.poisonedAt) return player;
  const ticks = Math.floor((time - player.poisonedAt) / tickMs);
  if (ticks === 0) return player;
  return { ...player, health: Math.max(0, player.health - ticks * perSecond), poisonedAt: player.poisonedAt + ticks * tickMs };
}

/**
 * The form the rules use at logical time `time`: the logged animal form until it reaches `maxFormMs`, then the
 * soldier. No action is needed when the time runs out, so the server needs no timer.
 */
export function formAt(player: Pick<MatchPlayer, 'form' | 'formSince'>, time: number, maxFormMs: number): string {
  return player.form !== 'soldier' && time < player.formSince + maxFormMs ? player.form : 'soldier';
}

/** Own properties only, so ids such as `constructor` never find an inherited member. */
export function getPlayer(state: MatchState, id: string): MatchPlayer | undefined {
  return Object.hasOwn(state.players, id) ? state.players[id] : undefined;
}

/** Seats taken, absent players included: they keep their place until the match ends. */
export function playerCount(state: MatchState): number {
  return Object.keys(state.players).length;
}

/** A player whose page is in the room now. */
export function getPresentPlayer(state: MatchState, id: string): MatchPlayer | undefined {
  const player = getPlayer(state, id);
  return player?.present === true ? player : undefined;
}

/** True when the lobby of the room has ended at logical time `time`. */
export function hasStarted(state: MatchState, time: number): boolean {
  return state.room !== null && time >= state.room.startsAt;
}

/**
 * True when the match has run its length at logical time `time`. Like the end of an animal form, it needs no action:
 * every entry from then on is judged as after the end.
 */
export function hasEnded(state: MatchState, time: number, matchDurationMs: number): boolean {
  return state.room !== null && time >= state.room.startsAt + matchDurationMs;
}
