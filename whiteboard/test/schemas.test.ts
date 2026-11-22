import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { InitContext } from "@syncengine/contracts";
import { whiteboardApp } from "../src/domain/app.js";
import type { Shape, WhiteboardAction, WhiteboardState } from "../src/domain/types.js";
import {
  createShapeSchema,
  moveShapeSchema,
  resizeShapeSchema,
  labelShapeSchema,
  idOnlySchema,
  styleShapeSchema,
  restoreBoardSchema,
  whiteboardSchemas,
} from "../src/domain/schemas.js";

describe("whiteboard action schemas", () => {
  describe("createShapeSchema", () => {
    it("accepts a valid rectangle shape payload", () => {
      const res = createShapeSchema.safeParse({
        shape: {
          id: "rect-1",
          kind: "rectangle",
          x: 100,
          y: 200,
          width: 150,
          height: 80,
          color: "#4f46e5",
          label: "Architecture Box",
          createdAt: 1,
          createdBy: "user-1",
        },
      });
      expect(res.success).toBe(true);
    });

    it("accepts a valid connector shape payload", () => {
      const res = createShapeSchema.safeParse({
        shape: {
          id: "conn-1",
          kind: "connector",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          color: "#000000",
          fromShapeId: "rect-1",
          toShapeId: "rect-2",
          style: "solid",
          createdAt: 2,
          createdBy: "user-1",
        },
      });
      expect(res.success).toBe(true);
    });

    it("rejects floating-point coordinates (strict determinism requirement)", () => {
      const res = createShapeSchema.safeParse({
        shape: {
          id: "rect-1",
          kind: "rectangle",
          x: 100.5,
          y: 200,
          width: 150,
          height: 80,
          color: "#ffffff",
        },
      });
      expect(res.success).toBe(false);
      if (!res.success) {
        expect(res.message).toContain("safe integer");
      }
    });

    it("rejects non-positive dimensions", () => {
      const resZero = createShapeSchema.safeParse({
        shape: {
          id: "rect-1",
          kind: "rectangle",
          x: 100,
          y: 200,
          width: 0,
          height: 80,
          color: "#ffffff",
        },
      });
      expect(resZero.success).toBe(false);

      const resNeg = createShapeSchema.safeParse({
        shape: {
          id: "rect-1",
          kind: "rectangle",
          x: 100,
          y: 200,
          width: 100,
          height: -50,
          color: "#ffffff",
        },
      });
      expect(resNeg.success).toBe(false);
    });

    it("rejects unknown shape kind", () => {
      const res = createShapeSchema.safeParse({
        shape: {
          id: "x-1",
          kind: "triangle",
          x: 10,
          y: 10,
          width: 50,
          height: 50,
          color: "#000",
        },
      });
      expect(res.success).toBe(false);
    });

    it("rejects connector missing fromShapeId or toShapeId", () => {
      const res = createShapeSchema.safeParse({
        shape: {
          id: "conn-1",
          kind: "connector",
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          color: "#000",
          fromShapeId: "rect-1",
        },
      });
      expect(res.success).toBe(false);
    });
  });

  describe("moveShapeSchema", () => {
    it("accepts valid integer dx and dy deltas", () => {
      const res = moveShapeSchema.safeParse({ id: "shape-1", dx: -15, dy: 30 });
      expect(res.success).toBe(true);
    });

    it("rejects floating-point deltas", () => {
      const res = moveShapeSchema.safeParse({ id: "shape-1", dx: 12.34, dy: 0 });
      expect(res.success).toBe(false);
    });

    it("rejects empty id", () => {
      const res = moveShapeSchema.safeParse({ id: "", dx: 10, dy: 20 });
      expect(res.success).toBe(false);
    });
  });

  describe("resizeShapeSchema", () => {
    it("accepts valid positive integer dimensions", () => {
      const res = resizeShapeSchema.safeParse({ id: "shape-1", width: 200, height: 120 });
      expect(res.success).toBe(true);
    });

    it("rejects non-positive or float dimensions", () => {
      expect(resizeShapeSchema.safeParse({ id: "shape-1", width: 0, height: 100 }).success).toBe(false);
      expect(resizeShapeSchema.safeParse({ id: "shape-1", width: 100.5, height: 100 }).success).toBe(false);
      expect(resizeShapeSchema.safeParse({ id: "shape-1", width: 100, height: 100, x: -5, y: 7 }).success).toBe(true);
      expect(resizeShapeSchema.safeParse({ id: "shape-1", width: 100, height: 100, x: 1.5 }).success).toBe(false);
      expect(resizeShapeSchema.safeParse({ id: "shape-1", width: 100, height: 100, y: "3" }).success).toBe(false);
    });
  });

  describe("labelShapeSchema", () => {
    it("accepts string label", () => {
      const res = labelShapeSchema.safeParse({ id: "shape-1", label: "New Title" });
      expect(res.success).toBe(true);
    });

    it("rejects non-string label", () => {
      const res = labelShapeSchema.safeParse({ id: "shape-1", label: 123 });
      expect(res.success).toBe(false);
    });
  });

  describe("idOnlySchema (claim, release, delete, restore)", () => {
    it("accepts valid id", () => {
      expect(idOnlySchema.safeParse({ id: "shape-1" }).success).toBe(true);
    });

    it("rejects non-object or missing id", () => {
      expect(idOnlySchema.safeParse("shape-1").success).toBe(false);
      expect(idOnlySchema.safeParse({}).success).toBe(false);
      expect(idOnlySchema.safeParse({ id: "" }).success).toBe(false);
    });
  });

  describe("restoreBoardSchema", () => {
    it("accepts valid targetSeq and snapshotState", () => {
      const res = restoreBoardSchema.safeParse({
        targetSeq: 42,
        snapshotState: {
          shapes: {},
          claims: {},
          deletedShapes: {},
        },
      });
      expect(res.success).toBe(true);
    });

    it("rejects negative targetSeq", () => {
      const res = restoreBoardSchema.safeParse({
        targetSeq: -1,
        snapshotState: { shapes: {}, claims: {}, deletedShapes: {} },
      });
      expect(res.success).toBe(false);
    });

    it("rejects missing snapshot fields", () => {
      const res = restoreBoardSchema.safeParse({
        targetSeq: 5,
        snapshotState: { shapes: {} },
      });
      expect(res.success).toBe(false);
    });
  });

  describe("whiteboardSchemas mapping", () => {
    it("defines schemas for all 10 action types", () => {
      const keys = Object.keys(whiteboardSchemas);
      expect(keys).toEqual([
        "create_shape",
        "move_shape",
        "resize_shape",
        "label_shape",
        "style_shape",
        "delete_shape",
        "restore_shape",
        "claim_element",
        "release_element",
        "restore_board",
      ]);
    });
  });

  describe("restoreBoardSchema snapshot shapes", () => {
    const rect = (id: string): Shape => ({ id, kind: "rectangle", x: 0, y: 0, width: 10, height: 10, color: "#fff", createdAt: 0, createdBy: "a" });
    const board = (shapes: Record<string, unknown>, deletedShapes: Record<string, unknown> = {}) => ({
      targetSeq: 1,
      snapshotState: { shapes, claims: {}, deletedShapes },
    });
    const mutations: Record<string, (s: Shape) => unknown> = {
      "unknown kind": (s) => ({ ...s, kind: "blob" }),
      "negative width": (s) => ({ ...s, width: -1 }),
      "fractional width": (s) => ({ ...s, width: 1.5 }),
      "missing id": (s) => ({ ...s, id: undefined }),
      "connector without endpoints": (s) => ({ ...s, kind: "connector" }),
      "key differs from id": (s) => ({ ...s, id: `${s.id}-other` }),
    };

    for (const [name, mutate] of Object.entries(mutations)) {
      it(`rejects a snapshot with a shape that has ${name}`, () => {
        expect(restoreBoardSchema.safeParse(board({ a: mutate(rect("a")) })).success).toBe(false);
        expect(restoreBoardSchema.safeParse(board({}, { a: mutate(rect("a")) })).success).toBe(false);
      });
    }

    it("rejects any snapshot where one shape breaks the create_shape rules", () => {
      fc.assert(
        fc.property(
          fc.uniqueArray(fc.stringMatching(/^[a-z]{1,6}$/), { minLength: 1, maxLength: 6 }),
          fc.nat(),
          fc.constantFrom(...Object.keys(mutations)),
          fc.boolean(),
          (ids, pick, mutation, inDeleted) => {
            const shapes: Record<string, unknown> = Object.fromEntries(ids.map((id) => [id, rect(id)]));
            const victim = ids[pick % ids.length]!;
            shapes[victim] = mutations[mutation]!(rect(victim));
            const payload = inDeleted ? board({}, shapes) : board(shapes);
            expect(restoreBoardSchema.safeParse(payload).success).toBe(false);
          },
        ),
      );
    });

    it("accepts every board reachable through valid actions", () => {
      const init: InitContext = { rng: { next: () => 0 } as unknown as InitContext["rng"], time: 0 };
      const ctx = (seq: number) => ({ actor: "a", role: "editor", seq, time: seq, rng: init.rng });
      const step = fc.oneof(
        fc.record({ op: fc.constant("create" as const), id: fc.constantFrom("a", "b", "c"), x: fc.integer({ min: -500, max: 500 }) }),
        fc.record({ op: fc.constant("move" as const), id: fc.constantFrom("a", "b", "c"), x: fc.integer({ min: -50, max: 50 }) }),
        fc.record({ op: fc.constant("delete" as const), id: fc.constantFrom("a", "b", "c"), x: fc.constant(0) }),
      );
      fc.assert(
        fc.property(fc.array(step, { maxLength: 20 }), (steps) => {
          let state: WhiteboardState = whiteboardApp.initialState(init);
          steps.forEach((st, i) => {
            const action: WhiteboardAction =
              st.op === "create"
                ? { type: "create_shape", payload: { shape: { ...rect(st.id), x: st.x } } }
                : st.op === "move"
                  ? { type: "move_shape", payload: { id: st.id, dx: st.x, dy: 0 } }
                  : { type: "delete_shape", payload: { id: st.id } };
            if (whiteboardApp.validate(state, action, ctx(i + 1)).ok) state = whiteboardApp.apply(state, action, ctx(i + 1));
          });
          expect(restoreBoardSchema.safeParse({ targetSeq: 0, snapshotState: state }).success).toBe(true);
        }),
      );
    });
  });

  describe("text shapes and style_shape", () => {
    const base = { id: "t1", kind: "text", x: 0, y: 0, width: 40, height: 25, color: "transparent", label: "Hi", createdAt: 0, createdBy: "a" };

    it("accepts a text shape and valid style fields on create", () => {
      expect(createShapeSchema.safeParse({ shape: base }).success).toBe(true);
      expect(
        createShapeSchema.safeParse({ shape: { ...base, strokeColor: "#e03131", strokeWidth: 4, strokeStyle: "dashed", opacity: 50 } }).success,
      ).toBe(true);
    });

    it("rejects bad style fields on create", () => {
      for (const bad of [{ strokeColor: "red" }, { strokeWidth: 0 }, { strokeWidth: 2.5 }, { strokeStyle: "wavy" }, { opacity: 101 }, { opacity: 0.5 }]) {
        expect(createShapeSchema.safeParse({ shape: { ...base, ...bad } }).success, JSON.stringify(bad)).toBe(false);
      }
    });

    it("accepts partial style changes and rejects empty or invalid ones", () => {
      expect(styleShapeSchema.safeParse({ id: "s", color: "#a5d8ff" }).success).toBe(true);
      expect(styleShapeSchema.safeParse({ id: "s", color: "transparent", opacity: 30 }).success).toBe(true);
      expect(styleShapeSchema.safeParse({ id: "s" }).success).toBe(false);
      expect(styleShapeSchema.safeParse({ id: "s", color: "javascript:alert(1)" }).success).toBe(false);
      expect(styleShapeSchema.safeParse({ id: "s", strokeStyle: "wavy" }).success).toBe(false);
    });
  });

  describe("connector anchor sides", () => {
    const connector = { id: "c", kind: "connector", fromShapeId: "a", toShapeId: "b", x: 0, y: 0, width: 1, height: 1, color: "#1e1e1e", createdAt: 0, createdBy: "a" };
    it("accepts named sides and connectors without them", () => {
      expect(createShapeSchema.safeParse({ shape: connector }).success).toBe(true);
      expect(createShapeSchema.safeParse({ shape: { ...connector, fromAnchor: "right", toAnchor: "top" } }).success).toBe(true);
    });
    it("rejects unknown sides", () => {
      expect(createShapeSchema.safeParse({ shape: { ...connector, fromAnchor: "middle" } }).success).toBe(false);
      expect(createShapeSchema.safeParse({ shape: { ...connector, toAnchor: 3 } }).success).toBe(false);
    });
  });
});
