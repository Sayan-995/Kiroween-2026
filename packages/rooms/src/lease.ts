import type { Clock, Lease, LogicalTime, RoomId, RoomLease } from "@syncengine/contracts";

function checkTtl(ttl: LogicalTime): void {
  if (!Number.isSafeInteger(ttl) || ttl <= 0) {
    throw new RangeError("lease ttl must be a positive safe integer");
  }
}

/**
 * Default single-process RoomLease. Expiry is judged only against the injected
 * Clock, and no timers run: a lapsed lease is simply taken over by the next acquire.
 * State lives on the instance, so separate instances never share leases.
 */
export class InProcessRoomLease implements RoomLease {
  private readonly held = new Map<RoomId, Lease>();

  constructor(private readonly clock: Clock) {}

  async acquire(room: RoomId, owner: string, ttl: LogicalTime): Promise<Lease | undefined> {
    checkTtl(ttl);
    const cur = this.live(room);
    if (cur !== undefined && cur.owner !== owner) return undefined;
    return this.grant(room, owner, ttl);
  }

  async renew(lease: Lease, ttl: LogicalTime): Promise<Lease | undefined> {
    checkTtl(ttl);
    const cur = this.live(lease.room);
    if (cur === undefined || cur.owner !== lease.owner) return undefined;
    return this.grant(lease.room, lease.owner, ttl);
  }

  async release(lease: Lease): Promise<void> {
    const cur = this.live(lease.room);
    if (cur !== undefined && cur.owner === lease.owner) this.held.delete(lease.room);
  }

  /** The unexpired lease for `room`, dropping a lapsed record. */
  private live(room: RoomId): Lease | undefined {
    const cur = this.held.get(room);
    if (cur === undefined) return undefined;
    if (cur.expiresAt <= this.clock.now()) {
      this.held.delete(room);
      return undefined;
    }
    return cur;
  }

  private grant(room: RoomId, owner: string, ttl: LogicalTime): Lease {
    const lease: Lease = { room, owner, expiresAt: this.clock.now() + ttl };
    this.held.set(room, lease);
    return lease;
  }
}
