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

export interface MatchState {
  /** Null until a player creates the room. */
  readonly room: MatchRoom | null;
  readonly players: Readonly<Record<string, MatchPlayer>>;
}

export type JoinMode = 'create' | 'join';

export type MatchAction =
  | {
      readonly type: 'join';
      readonly payload: { readonly session: string; readonly fingerprint: string; readonly mode: JoinMode; readonly name: string };
    }
  | { readonly type: 'leave'; readonly payload: { readonly session: string } }
  | { readonly type: 'hit'; readonly payload: { readonly target: string; readonly part: 'head' | 'body' } }
  | { readonly type: 'respawn'; readonly payload: Record<string, never> };

/** Own properties only, so ids such as `constructor` never find an inherited member. */
export function getPlayer(state: MatchState, id: string): MatchPlayer | undefined {
  return Object.hasOwn(state.players, id) ? state.players[id] : undefined;
}

export function playerCount(state: MatchState): number {
  return Object.keys(state.players).length;
}

/** True when the lobby of the room has ended at logical time `time`. */
export function hasStarted(state: MatchState, time: number): boolean {
  return state.room !== null && time >= state.room.startsAt;
}
