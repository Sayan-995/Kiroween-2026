import type { ConnectionId, Transport } from "@syncengine/contracts";
import { decodeMessage, encodeMessage } from "./codec.js";
import type { ProtocolMessage } from "./messages.js";

/** Typed callbacks; applications and sessions never see raw frames or sockets. */
export interface MessageHandler {
  onConnect(conn: ConnectionId): void;
  onMessage(conn: ConnectionId, msg: ProtocolMessage): void;
  /** A frame arrived that is not a valid protocol message. */
  onInvalid(conn: ConnectionId, reason: string): void;
  onClose(conn: ConnectionId): void;
}

/** Message-level view over a byte/text `Transport`. Holds no state of its own. */
export interface MessageTransport {
  listen(handler: MessageHandler): void;
  send(conn: ConnectionId, msg: ProtocolMessage): void;
  close(conn: ConnectionId): void;
}

/** Wraps any `Transport` port so callers exchange typed envelopes instead of raw frames. */
export function createMessageTransport(transport: Transport): MessageTransport {
  return {
    listen(handler) {
      transport.listen({
        onConnect: (conn) => handler.onConnect(conn),
        onMessage: (conn, raw) => {
          const decoded = decodeMessage(raw);
          if (decoded.ok) handler.onMessage(conn, decoded.message);
          else handler.onInvalid(conn, decoded.reason);
        },
        onClose: (conn) => handler.onClose(conn),
      });
    },
    send: (conn, msg) => transport.send(conn, encodeMessage(msg)),
    close: (conn) => transport.close(conn),
  };
}
