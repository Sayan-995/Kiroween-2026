import { decodeMessage, encodeMessage } from '@syncengine/transport';
import type { ConnectionId, Transport, TransportHandler } from '@syncengine/contracts';
import type { ConnectionRecord, ConnectionRegistry } from './connections.js';

export interface EdgeHooks {
  /** A connection closed and a `leave` was handed to the gateway for it. */
  readonly onLeave: (record: ConnectionRecord) => void;
}

/**
 * A wrapper around the raw transport, placed in front of the gateway. It does two jobs:
 *
 * 1. Every inbound ephemeral message gets the authenticated player id in `payload.p`, replacing whatever the sender
 *    wrote. SyncEngine names the sender of an ephemeral message by connection id only, so without this a player could
 *    send poses in another player's name.
 * 2. When a connection closes, the wrapper first hands the gateway a `leave` action for that connection, then passes
 *    the close on. The gateway still knows the identity at that moment, so the action takes the normal path and is
 *    sent to the other members. (Submitting to the server directly would log it but not send it to anyone.)
 */
export function withMatchEdges(inner: Transport, connections: ConnectionRegistry, hooks: EdgeHooks): Transport {
  return {
    listen(handler: TransportHandler) {
      inner.listen({
        onConnect: (conn: ConnectionId) => handler.onConnect(conn),
        onMessage(conn, msg) {
          const decoded = decodeMessage(msg);
          if (decoded.ok && decoded.message.type === 'ephemeral-send') {
            const who = connections.get(conn);
            const payload = decoded.message.payload;
            // Not joined, or not an object: nothing to relay.
            if (who === undefined || typeof payload !== 'object' || payload === null || Array.isArray(payload)) return;
            handler.onMessage(conn, encodeMessage({ ...decoded.message, payload: { ...payload, p: who.player } }));
            return;
          }
          handler.onMessage(conn, msg);
        },
        onClose(conn) {
          const who = connections.take(conn);
          if (who !== undefined) {
            hooks.onLeave(who);
            handler.onMessage(
              conn,
              encodeMessage({
                type: 'action',
                roomId: who.room,
                signedAction: { action: { type: 'leave', payload: { session: who.session }, actionId: `leave-${who.session}-${conn}`, baseSeq: 0, actor: who.player } },
              }),
            );
          }
          handler.onClose(conn);
        },
      });
    },
    send: (conn, msg) => inner.send(conn, msg),
    close: (conn) => inner.close(conn),
  };
}
