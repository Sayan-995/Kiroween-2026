import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { list, ListError, type ListValue } from "./index.js";

describe("list", () => {
  it("inserts at the start, middle and end", () => {
    let l: ListValue = list.insertAfter(undefined, null, "a", 1, 1);
    l = list.insertAfter(l, "a", "c", 3, 2);
    l = list.insertAfter(l, "a", "b", 2, 3);
    l = list.insertAfter(l, null, "z", 0, 4);
    expect(list.ids(l)).toEqual(["z", "a", "b", "c"]);
    expect(list.values(l)).toEqual([0, 1, 2, 3]);
  });

  it("moves an item without changing its ID or value", () => {
    let l: ListValue = list.insertAfter(undefined, null, "a", "A", 1);
    l = list.insertAfter(l, "a", "b", "B", 2);
    l = list.insertAfter(l, "b", "c", "C", 3);
    const moved = list.move(l, "a", "c", 4);
    expect(list.ids(moved)).toEqual(["b", "c", "a"]);
    expect(moved.a?.value).toBe("A");
    expect(list.ids(list.move(moved, "a", null, 5))).toEqual(["a", "b", "c"]);
    expect(list.ids(list.move(l, "b", "b", 6))).toEqual(["a", "b", "c"]);
  });

  it("removes items and treats absent removal as a no-op", () => {
    const l = list.insertAfter(undefined, null, "a", 1, 1);
    expect(list.ids(list.remove(l, "a"))).toEqual([]);
    expect(list.remove(l, "zz")).toEqual(l);
  });

  it("does not mutate its input", () => {
    const l = list.insertAfter(undefined, null, "a", 1, 1);
    const snapshot = JSON.stringify(l);
    list.insertAfter(l, "a", "b", 2, 2);
    list.move(l, "a", null, 3);
    list.remove(l, "a");
    expect(JSON.stringify(l)).toBe(snapshot);
  });

  it("rejects bad IDs, duplicates and unknown anchors", () => {
    const l = list.insertAfter(undefined, null, "a", 1, 1);
    expect(() => list.insertAfter(l, null, "", 1, 2)).toThrow(ListError);
    expect(() => list.insertAfter(l, null, "a", 1, 2)).toThrow(/already exists/);
    expect(() => list.insertAfter(l, "nope", "b", 1, 2)).toThrow(/no list item/);
    expect(() => list.move(l, "nope", null, 2)).toThrow(ListError);
    expect(() => list.move(l, "a", "nope", 2)).toThrow(ListError);
  });

  it("treats prototype-like IDs as data", () => {
    const l = list.insertAfter(undefined, null, "__proto__", 1, 1);
    expect(list.ids(l)).toEqual(["__proto__"]);
  });

  it("matches an array model under random operations", () => {
    const op = fc.oneof(
      fc.record({ kind: fc.constant("insert" as const), at: fc.nat(), val: fc.integer() }),
      fc.record({ kind: fc.constant("move" as const), item: fc.nat(), at: fc.nat() }),
      fc.record({ kind: fc.constant("remove" as const), item: fc.nat() }),
    );
    fc.assert(
      fc.property(fc.array(op, { maxLength: 40 }), (ops) => {
        let l: ListValue = {};
        const model: string[] = [];
        let seq = 0;
        for (const o of ops) {
          seq++;
          if (o.kind === "insert") {
            const slot = o.at % (model.length + 1); // 0 = start
            const id = `i${seq}`;
            l = list.insertAfter(l, slot === 0 ? null : (model[slot - 1] as string), id, o.val, seq);
            model.splice(slot, 0, id);
          } else if (model.length > 0) {
            const idx = o.item % model.length;
            const id = model[idx] as string;
            if (o.kind === "remove") {
              l = list.remove(l, id);
              model.splice(idx, 1);
            } else {
              model.splice(idx, 1);
              const slot = o.at % (model.length + 1);
              l = list.move(l, id, slot === 0 ? null : (model[slot - 1] as string), seq);
              model.splice(slot, 0, id);
            }
          }
          expect(list.ids(l)).toEqual(model);
        }
        expect(list.normalize(l)).toEqual(l);
      }),
    );
  });

  it("gives concurrent inserts into one gap distinct keys and one order", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1000 }), fc.integer({ min: 1, max: 1000 }), fc.boolean(), (sa, sb, gap) => {
        fc.pre(sa !== sb);
        let base: ListValue = list.insertAfter(undefined, null, "x", 0, 1001);
        base = list.insertAfter(base, "x", "y", 0, 1002);
        const anchor = gap ? "x" : null;
        // Both inserts are computed from the same base, as concurrent clients would.
        const a = list.insertAfter(base, anchor, "A", 1, sa);
        const b = list.insertAfter(base, anchor, "B", 2, sb);
        const posA = (a.A as { pos: string }).pos;
        const posB = (b.B as { pos: string }).pos;
        expect(posA).not.toBe(posB);
        // Replaying one log order always rebuilds the same list, with both items present.
        const replay = () => list.insertAfter(list.insertAfter(base, anchor, "A", 1, sa), anchor, "B", 2, sb);
        expect(replay()).toEqual(replay());
        expect(list.ids(replay())).toHaveLength(4);
      }),
    );
  });
});
