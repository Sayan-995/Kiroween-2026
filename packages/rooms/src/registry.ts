import type { Clock, LogicalTime, RoomId } from "@syncengine/contracts";
import type { Room } from "./room.js";

/** The slice of a room factory the registry needs. */
export interface RoomOpener<S, A> {
  open(id: RoomId): Promise<Room<S, A>>;
}

export interface RoomRegistryOptions<S, A> {
  readonly factory: RoomOpener<S, A>;
  readonly clock: Clock;
  /** A room untouched for at least this many clock units is evictable. */
  readonly idleTimeout: LogicalTime;
  /** Soft cap on resident rooms; least recently used idle rooms are evicted past it. */
  readonly maxRooms?: number;
}

interface Slot<S, A> {
  readonly opening: Promise<Room<S, A>>;
  room?: Room<S, A>;
  lastUsed: LogicalTime;
}

/**
 * Holds the open rooms of one process. State lives in the log, so an evicted room is
 * simply opened again (replayed) on the next `get`.
 */
export class RoomRegistry<S, A> {
  /** Insertion order doubles as recency order: touched slots are re-inserted last. */
  private readonly slots = new Map<RoomId, Slot<S, A>>();
  private closing: Promise<void> = Promise.resolve();

  constructor(private readonly o: RoomRegistryOptions<S, A>) {}

  get size(): number {
    return this.slots.size;
  }

  has(id: RoomId): boolean {
    return this.slots.has(id);
  }

  /** Returns the open room for `id`, opening it once however many callers ask. */
  async get(id: RoomId): Promise<Room<S, A>> {
    let slot = this.slots.get(id);
    if (slot) {
      this.slots.delete(id);
      slot.lastUsed = this.o.clock.now();
    } else {
      const created: Slot<S, A> = {
        lastUsed: this.o.clock.now(),
        opening: this.o.factory.open(id).then(
          (room) => {
            created.room = room;
            return room;
          },
          (err: unknown) => {
            if (this.slots.get(id) === created) this.slots.delete(id);
            throw err;
          },
        ),
      };
      slot = created;
    }
    this.slots.set(id, slot);
    const room = await slot.opening;
    await this.enforceLimit(id);
    return room;
  }

  /** Closes and drops every room that has been idle for the timeout. Returns evicted IDs. */
  async evictIdle(): Promise<RoomId[]> {
    const now = this.o.clock.now();
    const evicted: RoomId[] = [];
    for (const [id, slot] of [...this.slots]) {
      if (slot.room && now - slot.lastUsed >= this.o.idleTimeout && (await this.tryEvict(id, slot))) {
        evicted.push(id);
      }
    }
    return evicted;
  }

  /** Closes every room, draining queued work, and empties the registry. */
  async closeAll(): Promise<void> {
    const slots = [...this.slots.values()];
    this.slots.clear();
    const rooms = await Promise.allSettled(slots.map((s) => s.opening));
    await Promise.all(rooms.map((r) => (r.status === "fulfilled" ? r.value.close() : undefined)));
    await this.closing;
  }

  /** Evicts least recently used idle rooms while over the cap, never the one just requested. */
  private async enforceLimit(keep: RoomId): Promise<void> {
    const max = this.o.maxRooms;
    if (max === undefined) return;
    for (const [id, slot] of [...this.slots]) {
      if (this.slots.size <= max) return;
      if (id !== keep && slot.room) await this.tryEvict(id, slot);
    }
  }

  /** Evicts only if the room drained and nobody touched it while we waited. */
  private async tryEvict(id: RoomId, slot: Slot<S, A>): Promise<boolean> {
    const room = slot.room as Room<S, A>;
    const seen = slot.lastUsed;
    if (!(await room.markIdle())) return false;
    if (this.slots.get(id) !== slot || slot.lastUsed !== seen || room.status !== "idle") return false;
    this.slots.delete(id);
    const closed = room.close();
    this.closing = Promise.all([this.closing, closed]).then(() => undefined);
    await closed;
    return true;
  }
}
