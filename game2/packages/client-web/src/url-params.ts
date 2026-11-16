import { MATCH_ID_PATTERN } from '@game2/match-app';

/** Room ids: 1 to 32 characters of letters, digits, `_` and `-`, starting with a letter or digit. */
export const ROOM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

export interface MatchParams {
  readonly room: string;
  readonly player: string;
  /** Random per page load. Tells this page from an older one with the same player id. */
  readonly session: string;
  readonly server: string;
}

export type UrlChoice =
  | { readonly kind: 'offline' }
  | { readonly kind: 'match'; readonly params: MatchParams }
  | { readonly kind: 'invalid'; readonly errors: readonly string[] };

/** The part of `sessionStorage` that is used. Injected so the function is easy to try out. */
export interface TabStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface UrlDeps {
  /** `location.search`, for example `?room=arena1&player=alice`. */
  readonly search: string;
  readonly storage: TabStorage;
  /** Source of random ids, for example `crypto.randomUUID`. */
  readonly newId: () => string;
  /** Used when the URL has no `server` parameter. */
  readonly defaultServer: string;
}

const PLAYER_KEY = 'game2.playerId';

/**
 * Reads `room`, `player` and `server` from the URL.
 * No `room` means offline mode. Without `player`, each tab gets its own id, kept for page refreshes.
 */
export function readUrlParams(deps: UrlDeps): UrlChoice {
  const query = new URLSearchParams(deps.search);
  const room = query.get('room');
  if (room === null) return { kind: 'offline' };

  const errors: string[] = [];
  if (!ROOM_ID_PATTERN.test(room)) errors.push('"room" must be 1 to 32 letters, digits, "_" or "-", starting with a letter or digit.');

  let player = query.get('player');
  if (player === null) {
    player = deps.storage.getItem(PLAYER_KEY);
    if (player === null || !MATCH_ID_PATTERN.test(player)) {
      player = `p-${deps.newId().slice(0, 8)}`;
      deps.storage.setItem(PLAYER_KEY, player);
    }
  } else if (!MATCH_ID_PATTERN.test(player)) {
    errors.push('"player" must be 1 to 64 letters, digits, "_" or "-", starting with a letter or digit.');
  }

  const server = query.get('server') ?? deps.defaultServer;
  if (!/^wss?:\/\/[^\s/]+(\/\S*)?$/.test(server)) errors.push('"server" must be a ws:// or wss:// address.');

  if (errors.length > 0) return { kind: 'invalid', errors };
  return { kind: 'match', params: { room, player, session: `s-${deps.newId().slice(0, 12)}`, server } };
}
