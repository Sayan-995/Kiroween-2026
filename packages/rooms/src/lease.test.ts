import type { Clock, RoomId } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { InProcessRoomLease } from "./lease.js";

const r = (s: string) => s as RoomId;

function setup() {
  let t = 100;
  const clock: Clock = { now: () => t };
  return { leases: new InProcessRoomLease(clock), advance: (n: number) => (t += n) };
}

describe("InProcessRoomLease", () => {
  it("grants one owner per room and blocks others until expiry", async () => {
    const { leases, advance } = setup();
    const a = await leases.acquire(r("x"), "A", 10);
    expect(a).toEqual({ room: "x", owner: "A", expiresAt: 110 });
    expect(await leases.acquire(r("x"), "B", 10)).toBeUndefined();
    advance(9);
    expect(await leases.acquire(r("x"), "B", 10)).toBeUndefined();
    advance(1);
    const b = await leases.acquire(r("x"), "B", 10);
    expect(b?.owner).toBe("B");
  });

  it("isolates rooms and instances", async () => {
    const { leases } = setup();
    expect(await leases.acquire(r("x"), "A", 5)).toBeDefined();
    expect(await leases.acquire(r("y"), "B", 5)).toBeDefined();
    const other = setup().leases;
    expect(await other.acquire(r("x"), "B", 5)).toBeDefined();
  });

  it("renews only for the current unexpired holder", async () => {
    const { leases, advance } = setup();
    const a = (await leases.acquire(r("x"), "A", 10))!;
    advance(5);
    const a2 = await leases.renew(a, 10);
    expect(a2?.expiresAt).toBe(115);
    advance(9);
    expect(await leases.acquire(r("x"), "B", 10)).toBeUndefined();
    advance(1);
    expect(await leases.renew(a2!, 10)).toBeUndefined();
    const b = (await leases.acquire(r("x"), "B", 10))!;
    expect(await leases.renew(a, 10)).toBeUndefined();
    expect(await leases.renew(b, 10)).toBeDefined();
  });

  it("releases only by the holder; stale release is a no-op", async () => {
    const { leases, advance } = setup();
    const a = (await leases.acquire(r("x"), "A", 10))!;
    await leases.release({ ...a, owner: "B" });
    expect(await leases.acquire(r("x"), "B", 10)).toBeUndefined();
    await leases.release(a);
    const b = (await leases.acquire(r("x"), "B", 10))!;
    advance(20);
    const c = (await leases.acquire(r("x"), "C", 10))!;
    await leases.release(b);
    expect(await leases.acquire(r("x"), "D", 10)).toBeUndefined();
    expect(c.owner).toBe("C");
  });

  it("rejects invalid ttl", async () => {
    const { leases } = setup();
    await expect(leases.acquire(r("x"), "A", 0)).rejects.toThrow(RangeError);
  });
});
