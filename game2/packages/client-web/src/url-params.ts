import { MATCH_ID_PATTERN } from '@game2/match-app';
import { ROOM_CODE_PATTERN, normalizeRoomCode } from './start/room-code.js';

export interface PageParams {
  /** The room code from `?room=`, in capital letters, or undefined when the address has none. */
  readonly room: string | undefined;
  readonly player: string;
  /** Random per page load. Tells this page from an older one with the same player id. */
  readonly session: string;
  readonly server: string;
  /** `?mode=offline` skips the start screen and starts the practice mode. */
  readonly offline: boolean;
}

export type UrlChoice = { readonly kind: 'ok'; readonly params: PageParams } | { readonly kind: 'invalid'; readonly errors: readonly string[] };

/** The part of `sessionStorage` that is used. Injected so the function is easy to try out. */
export interface TabStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface UrlDeps {
  /** `location.search`, for example `?room=K7QM4P&player=alice`. */
  readonly search: string;
  readonly storage: TabStorage;
  /** Source of random ids, for example `crypto.randomUUID`. */
  readonly newId: () => string;
  /** Used when the URL has no `server` parameter. */
  readonly defaultServer: string;
}

const PLAYER_KEY = 'game2.playerId';
/** A WebSocket address: ws:// or wss://, a host, and an optional path. */
export const SERVER_URL_PATTERN = /^wss?:\/\/[^\s/]+(\/\S*)?$/;

/**
 * Reads `room`, `player`, `server` and `mode` from the URL.
 * Without `player`, each tab gets its own id, kept for page refreshes.
 */
export function readUrlParams(deps: UrlDeps): UrlChoice {
  const query = new URLSearchParams(deps.search);
  const errors: string[] = [];

  const rawRoom = query.get('room');
  const room = rawRoom === null ? undefined : normalizeRoomCode(rawRoom);
  if (room !== undefined && !ROOM_CODE_PATTERN.test(room)) errors.push('"room" must be a 6 character room code.');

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
  if (!SERVER_URL_PATTERN.test(server)) errors.push('"server" must be a ws:// or wss:// address.');

  if (errors.length > 0) return { kind: 'invalid', errors };
  return { kind: 'ok', params: { room, player, session: `s-${deps.newId().slice(0, 12)}`, server, offline: query.get('mode') === 'offline' } };
}
