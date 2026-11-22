import { timingSafeEqual } from "node:crypto";
import type { Authenticator, Identity, RoomId } from "@syncengine/contracts";

/** JSON the browser sends as join `credentials`. The host adds `create` so the server learns the room's keys. */
export interface JoinCredentials {
  readonly name: string;
  readonly key: string;
  readonly create?: { readonly editorKey: string; readonly viewerKey: string };
}

interface RoomKeys {
  readonly host: string;
  readonly editor: string;
  readonly observer: string;
}

const MAX_NAME_LENGTH = 32;
const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const KEY_PATTERN = { host: new RegExp(`^h_${UUID}$`), editor: new RegExp(`^e_${UUID}$`), observer: new RegExp(`^v_${UUID}$`) };
const ANY_KEY = new RegExp(`^[hev]_${UUID}$`);

const refuse = (reason: string): never => {
  throw new Error(reason);
};

function parse(credentials: string | undefined): { name: string; key: string; create?: RoomKeys } {
  let raw: unknown;
  try {
    raw = JSON.parse(credentials ?? "");
  } catch {
    return refuse("invalid credentials");
  }
  if (typeof raw !== "object" || raw === null) return refuse("invalid credentials");
  const { name, key, create } = raw as Record<string, unknown>;
  if (typeof name !== "string" || typeof key !== "string" || !ANY_KEY.test(key)) return refuse("invalid credentials");
  const trimmed = name.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) return refuse("invalid credentials");
  if (create === undefined) return { name: trimmed, key };
  const { editorKey, viewerKey } = (create ?? {}) as Record<string, unknown>;
  if (
    !KEY_PATTERN.host.test(key) ||
    typeof editorKey !== "string" || !KEY_PATTERN.editor.test(editorKey) ||
    typeof viewerKey !== "string" || !KEY_PATTERN.observer.test(viewerKey)
  ) {
    return refuse("invalid credentials");
  }
  return { name: trimmed, key, create: { host: key, editor: editorKey, observer: viewerKey } };
}

const sameKey = (a: string, b: string): boolean =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Maps a canvas key to a role: the creator's host key, or the editor/viewer keys the host shares.
 * Refusals throw, so the gateway sends the reason in the join `reject`. Keys never reach the identity.
 * shortcut: keys live in this instance's memory and vanish on restart (as does the in-memory log); persist them with the log.
 */
export function createRoomAuthenticator(): Authenticator {
  const rooms = new Map<RoomId, RoomKeys>();
  return {
    async authenticate(_conn, request): Promise<Identity> {
      const { name, key, create } = parse(request.credentials);
      if (create && !rooms.has(request.roomId)) rooms.set(request.roomId, create);
      const keys = rooms.get(request.roomId) ?? refuse("canvas not found");
      for (const role of ["host", "editor", "observer"] as const) {
        if (sameKey(key, keys[role])) return { actor: name, role };
      }
      return refuse("invalid invite link");
    },
  };
}
