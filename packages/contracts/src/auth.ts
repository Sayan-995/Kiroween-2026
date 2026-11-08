import type { ActorId, Role, RoomId } from "./ids.js";
import type { ConnectionId } from "./runtime.js";

/** What a connection presents when it asks to join a room. */
export interface AuthRequest {
  readonly roomId: RoomId;
  /** Opaque credential (for example a bearer token); its meaning belongs to the authenticator. */
  readonly credentials?: string;
}

/** The identity an authenticator grants to a connection for one room. */
export interface Identity {
  readonly actor: ActorId;
  readonly role: Role;
}

/** Port: maps connection credentials to an actor and role. Returns undefined to refuse. */
export interface Authenticator {
  authenticate(conn: ConnectionId, request: AuthRequest): Promise<Identity | undefined>;
}
