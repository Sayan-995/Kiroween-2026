import { describe, expect, it } from "vitest";
import { Mailbox, MailboxClosedError, MailboxFullError } from "./mailbox.js";

const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

describe("Mailbox", () => {
  it("never runs the handler concurrently and keeps arrival order", async () => {
    let active = 0;
    let maxActive = 0;
    const seen: number[] = [];
    const box = new Mailbox<number, number>(async (n) => {
      active++;
      maxActive = Math.max(maxActive, active);
      await tick();
      seen.push(n);
      active--;
      return n * 2;
    });
    const results = await Promise.all([1, 2, 3, 4, 5].map((n) => box.enqueue(n)));
    expect(results).toEqual([2, 4, 6, 8, 10]);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
    expect(maxActive).toBe(1);
  });

  it("isolates handler failures to the failing message", async () => {
    const box = new Mailbox<number, number>((n) => {
      if (n === 2) throw new Error("boom");
      return n;
    });
    const settled = await Promise.allSettled([1, 2, 3].map((n) => box.enqueue(n)));
    expect(settled.map((s) => s.status)).toEqual(["fulfilled", "rejected", "fulfilled"]);
  });

  it("keeps state separate between mailboxes", async () => {
    const a: string[] = [];
    const b: string[] = [];
    const boxA = new Mailbox<string>((m) => void a.push(m));
    const boxB = new Mailbox<string>((m) => void b.push(m));
    await Promise.all([boxA.enqueue("x"), boxB.enqueue("y")]);
    expect(a).toEqual(["x"]);
    expect(b).toEqual(["y"]);
  });

  it("rejects when over capacity", async () => {
    const box = new Mailbox<number>(async () => tick(), { capacity: 1 });
    const first = box.enqueue(1);
    const second = box.enqueue(2);
    await expect(box.enqueue(3)).rejects.toBeInstanceOf(MailboxFullError);
    await Promise.all([first, second]);
  });

  it("finishes queued work after close and rejects new messages", async () => {
    const done: number[] = [];
    const box = new Mailbox<number>(async (n) => {
      await tick();
      done.push(n);
    });
    const p = [box.enqueue(1), box.enqueue(2)];
    box.close();
    await expect(box.enqueue(3)).rejects.toBeInstanceOf(MailboxClosedError);
    await Promise.all(p);
    await box.idle();
    expect(done).toEqual([1, 2]);
  });
});
