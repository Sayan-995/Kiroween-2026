import type { ConnectionId } from '@syncengine/contracts';

/** Who is behind one WebSocket connection, as the authenticator decided. */
export interface ConnectionRecord {
  readonly room: string;
  readonly player: string;
  readonly session: string;
}

/** Remembers the player of each open connection. One instance per server; nothing is shared between servers. */
export interface ConnectionRegistry {
  set(conn: ConnectionId, record: ConnectionRecord): void;
  get(conn: ConnectionId): ConnectionRecord | undefined;
  /** Returns the record and forgets it. */
  take(conn: ConnectionId): ConnectionRecord | undefined;
  readonly size: number;
}

export function createConnectionRegistry(): ConnectionRegistry {
  const records = new Map<ConnectionId, ConnectionRecord>();
  return {
    set: (conn, record) => void records.set(conn, record),
    get: (conn) => records.get(conn),
    take(conn) {
      const record = records.get(conn);
      records.delete(conn);
      return record;
    },
    get size() {
      return records.size;
    },
  };
}
