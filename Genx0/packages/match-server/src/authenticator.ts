import { MATCH_ID_PATTERN } from '@game2/match-app';
import type { Authenticator } from '@syncengine/contracts';
import type { ConnectionRecord, ConnectionRegistry } from './connections.js';

/** Room ids: 1 to 32 characters of letters, digits, `_` and `-`, starting with a letter or digit. */
export const ROOM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,31}$/;

export interface AuthenticatorHooks {
  /** A connection was accepted for the first time. */
  readonly onAccepted: (record: ConnectionRecord) => void;
  /** A join was refused, with the reason (for the server log). */
  readonly onRefused: (reason: string) => void;
}

/**
 * Credentials are a JSON string `{ "player": "...", "session": "..." }`. The player id becomes the actor id of every
 * action of the connection (the gateway enforces that). Every member gets the role `member`.
 */
export function createMatchAuthenticator(connections: ConnectionRegistry, hooks: AuthenticatorHooks): Authenticator {
  return {
    async authenticate(conn, request) {
      if (!ROOM_ID_PATTERN.test(request.roomId)) {
        hooks.onRefused('invalid room id');
        return undefined;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(request.credentials ?? '');
      } catch {
        hooks.onRefused(`room ${request.roomId}: credentials are not JSON`);
        return undefined;
      }
      const { player, session } = (typeof parsed === 'object' && parsed !== null ? parsed : {}) as { player?: unknown; session?: unknown };
      if (typeof player !== 'string' || typeof session !== 'string' || !MATCH_ID_PATTERN.test(player) || !MATCH_ID_PATTERN.test(session)) {
        hooks.onRefused(`room ${request.roomId}: invalid player or session id`);
        return undefined;
      }
      const record: ConnectionRecord = { room: request.roomId, player, session };
      const known = connections.get(conn);
      connections.set(conn, record);
      if (known === undefined) hooks.onAccepted(record);
      return { actor: player, role: 'member' };
    },
  };
}
