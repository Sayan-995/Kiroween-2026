import { describe, expect, it } from "vitest";
import type {
  Clock,
  ConnectionId,
  HashAlgorithm,
  Lease,
  RoomLease,
  Transport,
  TransportHandler,
  TransportMessage,
} from "./index.js";

/** Minimal per-instance implementations prove the ports are implementable. */
describe("runtime ports", () => {
  it("Transport delivers sends to the registered handler and reports close", () => {
    let handler: TransportHandler | undefined;
    const sent: Array<[ConnectionId, TransportMessage]> = [];
    const transport: Transport = {
      listen(h) {
        handler = h;
      },
      send(conn, msg) {
        sent.push([conn, msg]);
      },
      close(conn) {
        handler?.onClose(conn);
      },
    };
    const closed: ConnectionId[] = [];
    transport.listen({ onConnect: () => {}, onMessage: () => {}, onClose: (c) => closed.push(c) });
    transport.send("c1", "hi");
    transport.close("c1");
    expect(sent).toEqual([["c1", "hi"]]);
    expect(closed).toEqual(["c1"]);
  });

  it("Clock is injectable and controllable", () => {
    let t = 5;
    const clock: Clock = { now: () => t };
    t = 6;
    expect(clock.now()).toBe(6);
  });

  it("RoomLease grants one owner per room until released", async () => {
    const clock: Clock = { now: () => 0 };
    const held = new Map<string, Lease>();
    const leases: RoomLease = {
      async acquire(room, owner, ttl) {
        const cur = held.get(room);
        if (cur && cur.expiresAt > clock.now() && cur.owner !== owner) return undefined;
        const lease = { room, owner, expiresAt: clock.now() + ttl };
        held.set(room, lease);
        return lease;
      },
      async renew(lease, ttl) {
        const cur = held.get(lease.room);
        if (!cur || cur.owner !== lease.owner) return undefined;
        const next = { ...cur, expiresAt: clock.now() + ttl };
        held.set(lease.room, next);
        return next;
      },
      async release(lease) {
        if (held.get(lease.room)?.owner === lease.owner) held.delete(lease.room);
      },
    };
    const a = await leases.acquire("r", "nodeA", 10);
    expect(a).toBeDefined();
    expect(await leases.acquire("r", "nodeB", 10)).toBeUndefined();
    expect((await leases.acquire("other", "nodeB", 10))?.owner).toBe("nodeB");
    expect((await leases.renew(a!, 20))?.expiresAt).toBe(20);
    await leases.release(a!);
    expect((await leases.acquire("r", "nodeB", 10))?.owner).toBe("nodeB");
  });

  it("HashAlgorithm exposes a name and a deterministic digest", () => {
    const algo: HashAlgorithm = {
      name: "xor1",
      digest: (bytes) => Uint8Array.of(bytes.reduce((a, b) => a ^ b, 0)),
    };
    expect(algo.name).toBe("xor1");
    expect(algo.digest(Uint8Array.of(1, 2, 3))).toEqual(algo.digest(Uint8Array.of(1, 2, 3)));
  });
});
