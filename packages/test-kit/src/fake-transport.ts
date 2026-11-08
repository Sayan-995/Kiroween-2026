import type {
  ConnectionId,
  Transport,
  TransportHandler,
  TransportMessage,
} from "@syncengine/contracts";

/** One message the engine sent to a client connection. */
export interface SentMessage {
  readonly conn: ConnectionId;
  readonly msg: TransportMessage;
}

/**
 * In-memory Transport for tests. The engine side uses the `Transport` port;
 * tests play the clients through `connect`, `clientSend`, `drop` and `reconnect`.
 * Delivery is synchronous and ordered, with no timers, network or wall clock.
 * Connection ids are issued from a per-instance counter, so runs are repeatable.
 */
export class FakeTransport implements Transport {
  private handler: TransportHandler | undefined;
  private counter = 0;
  private readonly open = new Set<ConnectionId>();
  private readonly outbox = new Map<ConnectionId, TransportMessage[]>();
  private readonly log: SentMessage[] = [];
  private readonly previous = new Map<ConnectionId, ConnectionId>();

  listen(handler: TransportHandler): void {
    if (this.handler !== undefined) {
      throw new Error("FakeTransport is already listening");
    }
    this.handler = handler;
  }

  /** Engine to client. Messages to a connection that is not open are discarded. */
  send(conn: ConnectionId, msg: TransportMessage): void {
    if (!this.open.has(conn)) return;
    this.outbox.get(conn)?.push(msg);
    this.log.push({ conn, msg });
  }

  /** Engine closes `conn`. Reports `onClose` once. */
  close(conn: ConnectionId): void {
    this.end(conn);
  }

  /** A client opens a connection. Returns its id after `onConnect` ran. */
  connect(): ConnectionId {
    const handler = this.requireHandler();
    this.counter += 1;
    const conn: ConnectionId = `conn-${this.counter}`;
    this.open.add(conn);
    this.outbox.set(conn, []);
    handler.onConnect(conn);
    return conn;
  }

  /** A client sends `msg` to the engine. */
  clientSend(conn: ConnectionId, msg: TransportMessage): void {
    const handler = this.requireHandler();
    if (!this.open.has(conn)) {
      throw new Error(`connection ${conn} is not open`);
    }
    handler.onMessage(conn, msg);
  }

  /** The peer disappears (network loss). Reports `onClose` once. */
  drop(conn: ConnectionId): void {
    this.end(conn);
  }

  /** Drops `conn` if still open, then opens a fresh connection linked to it. */
  reconnect(conn: ConnectionId): ConnectionId {
    this.requireHandler();
    this.end(conn);
    const next = this.connect();
    this.previous.set(next, conn);
    return next;
  }

  /** The connection `conn` replaced via `reconnect`, if any. */
  previousOf(conn: ConnectionId): ConnectionId | undefined {
    return this.previous.get(conn);
  }

  isOpen(conn: ConnectionId): boolean {
    return this.open.has(conn);
  }

  openConnections(): ConnectionId[] {
    return [...this.open];
  }

  /** Messages sent to `conn` that were not yet drained, in send order. */
  sent(conn: ConnectionId): readonly TransportMessage[] {
    return [...(this.outbox.get(conn) ?? [])];
  }

  /** Every message sent across all connections, in global send order. */
  allSent(): readonly SentMessage[] {
    return [...this.log];
  }

  /** Returns and clears the pending messages for `conn`. */
  drain(conn: ConnectionId): TransportMessage[] {
    const queue = this.outbox.get(conn);
    if (queue === undefined) return [];
    return queue.splice(0, queue.length);
  }

  private end(conn: ConnectionId): void {
    if (!this.open.delete(conn)) return;
    this.handler?.onClose(conn);
  }

  private requireHandler(): TransportHandler {
    if (this.handler === undefined) {
      throw new Error("FakeTransport has no handler; call listen first");
    }
    return this.handler;
  }
}
