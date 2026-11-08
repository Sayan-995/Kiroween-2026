import { ErrorCodes } from "@syncengine/contracts";
import type { ConnectionId, LogEntry, LogStore, RoomId, Seq, StateAtPort } from "@syncengine/contracts";
import type { JoinMessage, ReplayRequestMessage } from "./messages.js";
import type { MessageTransport } from "./typed-transport.js";

export const DEFAULT_CATCH_UP_PAGE_SIZE = 100;

export interface SessionOptions {
  readonly store: LogStore;
  readonly transport: MessageTransport;
  /** Maximum entries per `catch-up` message. */
  readonly pageSize?: number;
  /** Optional room existence check; rooms it rejects get an error reply. */
  readonly hasRoom?: (room: RoomId) => boolean | Promise<boolean>;
  /** State-at-sequence port (replay package). Without it, replay requests are rejected. */
  readonly stateAt?: StateAtPort;
}

/** Reconnect handshake and live fan-out, with per-connection state only. */
export interface Session {
  /** Handles a `join`: streams entries after `lastSeq`, then live entries. */
  join(conn: ConnectionId, msg: JoinMessage): Promise<void>;
  /** Answers a `replay` request with the room state at the requested sequence. */
  replay(conn: ConnectionId, msg: ReplayRequestMessage): Promise<void>;
  /** Offers a newly appended entry to every connection joined to its room. */
  publish(room: RoomId, entry: LogEntry): void;
  /** Drops the connection's state. */
  close(conn: ConnectionId): void;
}

interface ConnState {
  readonly room: RoomId;
  /** Highest seq delivered to the client. */
  sent: Seq;
  /** Live entries received while not yet caught up, keyed by seq (dedupes). */
  readonly pending: Map<Seq, LogEntry>;
  /** True while a drain loop owns delivery for this connection. */
  draining: boolean;
}

export function createSession(options: SessionOptions): Session {
  const { store, transport } = options;
  const pageSize = Math.max(1, options.pageSize ?? DEFAULT_CATCH_UP_PAGE_SIZE);
  const conns = new Map<ConnectionId, ConnState>();

  const reject = (conn: ConnectionId, room: RoomId, message: string, actionId = "join"): void => {
    transport.send(conn, {
      type: "reject",
      roomId: room,
      actionId,
      rejection: { ok: false, code: ErrorCodes.INVALID, message },
    });
  };

  const isCurrent = (conn: ConnectionId, st: ConnState): boolean => conns.get(conn) === st;

  /** Streams `from..to` as catch-up pages; the last page carries `done` when asked. */
  async function streamRange(
    conn: ConnectionId,
    st: ConnState,
    from: Seq,
    to: Seq,
    finish: boolean,
  ): Promise<boolean> {
    let page: LogEntry[] = [];
    const flush = (done: boolean): void => {
      transport.send(conn, { type: "catch-up", roomId: st.room, entries: page, done });
      page = [];
    };
    if (from <= to) {
      for await (const entry of store.read(st.room, from, to)) {
        if (!isCurrent(conn, st)) return false;
        if (entry.seq !== st.sent + 1) throw new Error(`log gap at seq ${st.sent + 1}`);
        page.push(entry);
        st.sent = entry.seq;
        if (page.length >= pageSize) flush(false);
      }
    }
    if (!isCurrent(conn, st)) return false;
    if (page.length > 0 || finish) flush(finish);
    return true;
  }

  /** Delivers buffered live entries in order, filling any gap from the store. */
  async function drain(conn: ConnectionId, st: ConnState): Promise<void> {
    if (st.draining) return;
    st.draining = true;
    try {
      while (isCurrent(conn, st) && st.pending.size > 0) {
        const next = Math.min(...st.pending.keys());
        const entry = st.pending.get(next)!;
        st.pending.delete(next);
        if (next <= st.sent) continue;
        if (next > st.sent + 1) {
          if (!(await streamRange(conn, st, st.sent + 1, next - 1, false))) return;
        }
        if (!isCurrent(conn, st)) return;
        transport.send(conn, { type: "entry", roomId: st.room, entry });
        st.sent = next;
      }
    } finally {
      st.draining = false;
    }
  }

  return {
    async join(conn, msg) {
      const room = msg.roomId;
      conns.delete(conn);
      try {
        if (options.hasRoom && !(await options.hasRoom(room))) {
          reject(conn, room, `unknown room ${room}`);
          return;
        }
        // Register before reading the head so live entries during catch-up are buffered.
        const st: ConnState = { room, sent: msg.lastSeq, pending: new Map(), draining: true };
        conns.set(conn, st);
        const head = await store.head(room);
        if (msg.lastSeq > head.seq) {
          if (isCurrent(conn, st)) conns.delete(conn);
          reject(conn, room, `lastSeq ${msg.lastSeq} is beyond head ${head.seq}`);
          return;
        }
        if (!(await streamRange(conn, st, msg.lastSeq + 1, head.seq, true))) return;
        st.draining = false;
        await drain(conn, st);
      } catch (err) {
        conns.delete(conn);
        reject(conn, room, err instanceof Error ? err.message : "catch-up failed");
      }
    },

    async replay(conn, msg) {
      const room = msg.roomId;
      const fail = (message: string): void => reject(conn, room, message, msg.requestId);
      if (options.stateAt === undefined) return fail("replay is not supported");
      try {
        if (options.hasRoom && !(await options.hasRoom(room))) return fail(`unknown room ${room}`);
        const result = await options.stateAt.at(room, msg.seq);
        transport.send(conn, {
          type: "replay-result",
          roomId: room,
          requestId: msg.requestId,
          seq: result.seq,
          state: result.state,
        });
      } catch (err) {
        fail(err instanceof Error ? err.message : "replay failed");
      }
    },
    publish(room, entry) {
      for (const [conn, st] of conns) {
        if (st.room !== room || entry.seq <= st.sent) continue;
        st.pending.set(entry.seq, entry);
        if (!st.draining) {
          void drain(conn, st).catch(() => {
            conns.delete(conn);
            reject(conn, room, "live delivery failed");
          });
        }
      }
    },

    close(conn) {
      conns.delete(conn);
    },
  };
}
