import { ErrorCodes } from "@syncengine/contracts";
import type {
  ActorId,
  Authenticator,
  ConnectionId,
  EphemeralHub,
  ErrorCode,
  Identity,
  LogStore,
  Outcome,
  Role,
  RoomId,
  SignedAction,
  StateAtPort,
  Transport,
} from "@syncengine/contracts";
import { createMessageTransport, createSession } from "@syncengine/transport";
import type { JoinMessage, ProtocolMessage } from "@syncengine/transport";

export const PACKAGE_NAME = "@syncengine/gateway";

/** What the gateway needs from a server; the rooms `Server` satisfies it structurally. */
export interface GatewayServer {
  /** Registers an authenticated member with the room. */
  join(room: RoomId, actor: ActorId, role: Role): Promise<unknown>;
  submit(room: RoomId, signed: SignedAction): Promise<Outcome>;
  readonly stateAt: StateAtPort;
  readonly ephemeral: EphemeralHub;
}

export interface GatewayOptions {
  /** Raw transport the gateway listens on. */
  readonly transport: Transport;
  readonly server: GatewayServer;
  /** Log store used for catch-up on join. */
  readonly store: LogStore;
  /** Maximum entries per catch-up message. */
  readonly pageSize?: number;
  /** Optional room existence check applied to joins and replays. */
  readonly hasRoom?: (room: RoomId) => boolean | Promise<boolean>;
  /** Maps join credentials to an actor and role; unauthenticated joins are rejected. */
  readonly authenticator: Authenticator;
}

export interface Gateway {
  /** Starts listening on the transport. */
  start(): void;
  /** Stops routing and closes every open connection. */
  stop(): void;
}

export function createGateway(options: GatewayOptions): Gateway {
  const { server, store, authenticator } = options;
  const wire = createMessageTransport(options.transport);
  const session = createSession({
    store,
    transport: wire,
    stateAt: server.stateAt,
    ephemeral: server.ephemeral,
    ...(options.pageSize !== undefined ? { pageSize: options.pageSize } : {}),
    ...(options.hasRoom !== undefined ? { hasRoom: options.hasRoom } : {}),
  });
  const open = new Set<ConnectionId>();
  let running = false;

  const rejectWith = (conn: ConnectionId, roomId: RoomId, actionId: string, message: string, code: ErrorCode = ErrorCodes.INVALID): void => {
    wire.send(conn, { type: "reject", roomId, actionId, rejection: { ok: false, code, message } });
  };

  // Identities granted per connection and room; owned by this gateway instance.
  const identities = new Map<ConnectionId, Map<RoomId, Identity>>();

  const forbid = (conn: ConnectionId, roomId: RoomId, actionId: string, message: string): void =>
    rejectWith(conn, roomId, actionId, message, ErrorCodes.FORBIDDEN);

  const join = async (conn: ConnectionId, msg: JoinMessage): Promise<void> => {
    let identity: Identity | undefined;
    try {
      if (options.hasRoom && !(await options.hasRoom(msg.roomId))) {
        rejectWith(conn, msg.roomId, "join", "unknown room");
        return;
      }
      identity = await authenticator.authenticate(conn, {
        roomId: msg.roomId,
        ...(msg.credentials !== undefined ? { credentials: msg.credentials } : {}),
      });
      if (identity === undefined) {
        forbid(conn, msg.roomId, "join", "unauthenticated");
        return;
      }
      if (!open.has(conn)) return;
      await server.join(msg.roomId, identity.actor, identity.role);
    } catch (err) {
      rejectWith(conn, msg.roomId, "join", err instanceof Error ? err.message : "join refused");
      return;
    }
    if (!open.has(conn)) return;
    let rooms = identities.get(conn);
    if (!rooms) identities.set(conn, (rooms = new Map()));
    rooms.set(msg.roomId, identity);
    await session.join(conn, msg);
  };

  const act = async (conn: ConnectionId, roomId: RoomId, submitted: SignedAction): Promise<void> => {
    const actionId = submitted.action.actionId;
    const identity = identities.get(conn)?.get(roomId);
    if (identity === undefined) {
      forbid(conn, roomId, actionId, "join the room first");
      return;
    }
    // The authenticated actor always wins over whatever the client wrote.
    const signed: SignedAction = { ...submitted, action: { ...submitted.action, actor: identity.actor } };
    let outcome: Outcome;
    try {
      outcome = await server.submit(roomId, signed);
    } catch (err) {
      rejectWith(conn, roomId, actionId, err instanceof Error ? err.message : "submit failed");
      return;
    }
    if (!outcome.ok) {
      wire.send(conn, { type: "reject", roomId, actionId, rejection: outcome });
      return;
    }
    wire.send(conn, { type: "ack", roomId, actionId, seq: outcome.entry.seq });
    session.publish(roomId, outcome.entry);
  };

  const route = (conn: ConnectionId, msg: ProtocolMessage): void => {
    switch (msg.type) {
      case "join":
        void join(conn, msg);
        break;
      case "replay":
        if (identities.get(conn)?.has(msg.roomId)) void session.replay(conn, msg);
        else forbid(conn, msg.roomId, msg.requestId, "join the room first");
        break;
      case "ephemeral-send":
        if (identities.get(conn)?.has(msg.roomId)) session.ephemeral(conn, msg);
        break;
      case "action":
        void act(conn, msg.roomId, msg.signedAction);
        break;
      default:
        break;
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      wire.listen({
        onConnect: (conn) => {
          open.add(conn);
        },
        onInvalid: () => {},
        onClose: (conn) => {
          open.delete(conn);
          identities.delete(conn);
          session.close(conn);
        },
        onMessage: (conn, msg) => {
          if (running) route(conn, msg);
        },
      });
    },
    stop() {
      running = false;
      for (const conn of [...open]) {
        session.close(conn);
        wire.close(conn);
      }
      open.clear();
      identities.clear();
    },
  };
}
