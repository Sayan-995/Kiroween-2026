/** One player in the shared match state. Every number is a safe integer. */
export interface MatchPlayer {
  readonly health: number;
  readonly alive: boolean;
  readonly heightMm: number;
  readonly kills: number;
  readonly deaths: number;
  /** Id of the page that joined last. A late `leave` from an older page does not match it. */
  readonly session: string;
  /** Index into the spawn point list. */
  readonly spawnIndex: number;
  /** Logical time of the join or the last respawn. */
  readonly spawnedAt: number;
  /** Logical time of death, or null while alive. */
  readonly diedAt: number | null;
  readonly killer: string | null;
  readonly respawns: number;
}

export interface MatchState {
  readonly players: Readonly<Record<string, MatchPlayer>>;
}

export type MatchAction =
  | { readonly type: 'join'; readonly payload: { readonly session: string; readonly fingerprint: string } }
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
