import { describe, expect, it } from "vitest";
import type { Context, InitContext } from "@syncengine/contracts";
import { CLAIM_TTL, isClaimActive, whiteboardApp } from "../src/domain/app.js";
import type { Shape, WhiteboardAction, WhiteboardState } from "../src/domain/types.js";

function makeContext(overrides?: Partial<Context>): Context {
  return {
    actor: "alice",
    role: "editor",
    seq: 1,
    time: 100,
    rng: {
      nextInt: () => 0,
    },
    ...overrides,
  };
}

const initContext: InitContext = {
  time: 0,
  rng: {
    nextInt: () => 0,
  },
};

const sampleRect: Shape = {
  id: "rect-1",
  kind: "rectangle",
  x: 50,
  y: 60,
  width: 120,
  height: 80,
  color: "#3b82f6",
  label: "Box A",
  createdAt: 0,
  createdBy: "alice",
};

describe("whiteboardApp", () => {
  it("initialState returns empty canvas", () => {
    const state = whiteboardApp.initialState(initContext);
    expect(state).toEqual({
      shapes: {},
      claims: {},
      deletedShapes: {},
    });
  });

  describe("shape creation", () => {
    it("creates a shape and stamps time and actor", () => {
      let state = whiteboardApp.initialState(initContext);
      const action: WhiteboardAction = {
        type: "create_shape",
        payload: { shape: sampleRect },
      };

      const ctx = makeContext({ actor: "alice", time: 42 });
      const verdict = whiteboardApp.validate(state, action, ctx);
      expect(verdict.ok).toBe(true);

      state = whiteboardApp.apply(state, action, ctx);
      expect(state.shapes["rect-1"]).toBeDefined();
      expect(state.shapes["rect-1"]?.createdAt).toBe(42);
      expect(state.shapes["rect-1"]?.createdBy).toBe("alice");
    });

    it("rejects duplicate shape id", () => {
      const ctx = makeContext();
      const state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );

      const verdict = whiteboardApp.validate(
        state,
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) {
        expect(verdict.message).toContain("already exists");
      }
    });

    it("validates connector endpoints exist", () => {
      let state = whiteboardApp.initialState(initContext);
      const ctx = makeContext();
      const connector: Shape = {
        id: "conn-1",
        kind: "connector",
        x: 0,
        y: 0,
        width: 10,
        height: 10,
        color: "#000",
        fromShapeId: "rect-1",
        toShapeId: "rect-2",
        createdAt: 0,
        createdBy: "alice",
      };

      // Both shapes missing
      expect(whiteboardApp.validate(state, { type: "create_shape", payload: { shape: connector } }, ctx).ok).toBe(false);

      // Add rect-1
      state = whiteboardApp.apply(state, { type: "create_shape", payload: { shape: sampleRect } }, ctx);
      expect(whiteboardApp.validate(state, { type: "create_shape", payload: { shape: connector } }, ctx).ok).toBe(false);

      // Add rect-2
      const rect2: Shape = { ...sampleRect, id: "rect-2", x: 200 };
      state = whiteboardApp.apply(state, { type: "create_shape", payload: { shape: rect2 } }, ctx);
      expect(whiteboardApp.validate(state, { type: "create_shape", payload: { shape: connector } }, ctx).ok).toBe(true);
    });
  });

  describe("movement, resizing, and labeling", () => {
    it("moves shape by integer deltas", () => {
      const ctx = makeContext();
      let state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );

      const moveAction: WhiteboardAction = {
        type: "move_shape",
        payload: { id: "rect-1", dx: 30, dy: -20 },
      };
      expect(whiteboardApp.validate(state, moveAction, ctx).ok).toBe(true);

      state = whiteboardApp.apply(state, moveAction, ctx);
      expect(state.shapes["rect-1"]?.x).toBe(80);
      expect(state.shapes["rect-1"]?.y).toBe(40);
    });

    it("resizes and labels shape", () => {
      const ctx = makeContext();
      let state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );

      state = whiteboardApp.apply(
        state,
        { type: "resize_shape", payload: { id: "rect-1", width: 300, height: 200 } },
        ctx,
      );
      expect(state.shapes["rect-1"]?.width).toBe(300);
      expect(state.shapes["rect-1"]?.height).toBe(200);
      const { x, y } = state.shapes["rect-1"]!;
      // A resize from the top-left also moves the corner, in the same action.
      state = whiteboardApp.apply(
        state,
        { type: "resize_shape", payload: { id: "rect-1", width: 320, height: 210, x: x - 20, y: y - 10 } },
        ctx,
      );
      expect(state.shapes["rect-1"]).toMatchObject({ x: x - 20, y: y - 10, width: 320, height: 210 });

      state = whiteboardApp.apply(
        state,
        { type: "label_shape", payload: { id: "rect-1", label: "Updated Title" } },
        ctx,
      );
      expect(state.shapes["rect-1"]?.label).toBe("Updated Title");
    });
  });

  describe("claims and cooperative locking", () => {
    it("prevents other users from editing a claimed shape", () => {
      const aliceCtx = makeContext({ actor: "alice", role: "editor" });
      const bobCtx = makeContext({ actor: "bob", role: "editor" });

      let state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        aliceCtx,
      );

      // Alice claims rect-1
      state = whiteboardApp.apply(
        state,
        { type: "claim_element", payload: { id: "rect-1" } },
        aliceCtx,
      );
      expect(state.claims["rect-1"]?.actor).toBe("alice");

      // Bob attempts to move rect-1 -> Rejected!
      const bobMove: WhiteboardAction = {
        type: "move_shape",
        payload: { id: "rect-1", dx: 10, dy: 10 },
      };
      const verdict = whiteboardApp.validate(state, bobMove, bobCtx);
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) {
        expect(verdict.message).toContain("claimed by alice");
      }

      // Alice can move rect-1 freely
      expect(whiteboardApp.validate(state, bobMove, aliceCtx).ok).toBe(true);

      // Host can override Alice's claim
      const hostCtx = makeContext({ actor: "charlie", role: "host" });
      expect(whiteboardApp.validate(state, bobMove, hostCtx).ok).toBe(true);

      // Alice releases claim
      state = whiteboardApp.apply(
        state,
        { type: "release_element", payload: { id: "rect-1" } },
        aliceCtx,
      );
      expect(state.claims["rect-1"]).toBeUndefined();

      // Bob can now move rect-1
      expect(whiteboardApp.validate(state, bobMove, bobCtx).ok).toBe(true);
    });

    it("allows another user to take over a claim after TTL expires (60s)", () => {
      const aliceCtx = makeContext({ actor: "alice", role: "editor", time: 1_000 });
      let state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        aliceCtx,
      );

      // Alice claims at t=1,000
      state = whiteboardApp.apply(
        state,
        { type: "claim_element", payload: { id: "rect-1" } },
        aliceCtx,
      );

      // At t=30,000 (within 60s), Bob is still blocked
      const bobEarlyCtx = makeContext({ actor: "bob", role: "editor", time: 30_000 });
      expect(whiteboardApp.validate(state, { type: "move_shape", payload: { id: "rect-1", dx: 10, dy: 10 } }, bobEarlyCtx).ok).toBe(false);

      // At t=62,000 (>60s later), Alice's claim has expired; Bob can move or claim
      const bobLateCtx = makeContext({ actor: "bob", role: "editor", time: 62_000 });
      expect(whiteboardApp.validate(state, { type: "move_shape", payload: { id: "rect-1", dx: 10, dy: 10 } }, bobLateCtx).ok).toBe(true);
      expect(whiteboardApp.validate(state, { type: "claim_element", payload: { id: "rect-1" } }, bobLateCtx).ok).toBe(true);
    });
  });

  describe("delete and restore shape", () => {
    it("deletes shape to deleted pool and cleans claims, then restores it", () => {
      const ctx = makeContext();
      let state = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );
      state = whiteboardApp.apply(
        state,
        { type: "claim_element", payload: { id: "rect-1" } },
        ctx,
      );

      // Delete
      state = whiteboardApp.apply(
        state,
        { type: "delete_shape", payload: { id: "rect-1" } },
        ctx,
      );
      expect(state.shapes["rect-1"]).toBeUndefined();
      expect(state.claims["rect-1"]).toBeUndefined();
      expect(state.deletedShapes["rect-1"]).toBeDefined();

      // Restore
      const restoreAction: WhiteboardAction = {
        type: "restore_shape",
        payload: { id: "rect-1" },
      };
      expect(whiteboardApp.validate(state, restoreAction, ctx).ok).toBe(true);

      state = whiteboardApp.apply(state, restoreAction, ctx);
      expect(state.shapes["rect-1"]).toBeDefined();
      expect(state.deletedShapes["rect-1"]).toBeUndefined();
    });
  });

  describe("restore_board", () => {
    it("allows host to restore board and clears claims", () => {
      const editorCtx = makeContext({ actor: "alice", role: "editor" });
      const hostCtx = makeContext({ actor: "admin", role: "host" });

      const snapshot: WhiteboardState = {
        shapes: { "rect-1": sampleRect },
        claims: { "rect-1": { actor: "someone", seq: 5, time: 50 } },
        deletedShapes: {},
      };

      const restoreBoardAction: WhiteboardAction = {
        type: "restore_board",
        payload: { targetSeq: 5, snapshotState: snapshot },
      };

      // Editor cannot restore board
      expect(whiteboardApp.validate(whiteboardApp.initialState(initContext), restoreBoardAction, editorCtx).ok).toBe(false);

      // Host can restore board
      expect(whiteboardApp.validate(whiteboardApp.initialState(initContext), restoreBoardAction, hostCtx).ok).toBe(true);

      const nextState = whiteboardApp.apply(whiteboardApp.initialState(initContext), restoreBoardAction, hostCtx);
      expect(nextState.shapes["rect-1"]).toBeDefined();
      expect(nextState.claims).toEqual({});
    });
  });

  describe("determinism and immutability", () => {
    it("never mutates input state", () => {
      const ctx = makeContext();
      const state1 = whiteboardApp.apply(
        whiteboardApp.initialState(initContext),
        { type: "create_shape", payload: { shape: sampleRect } },
        ctx,
      );
      Object.freeze(state1);
      Object.freeze(state1.shapes);
      Object.freeze(state1.claims);

      // Applying a move should return a new object without mutating state1
      const state2 = whiteboardApp.apply(
        state1,
        { type: "move_shape", payload: { id: "rect-1", dx: 10, dy: 10 } },
        ctx,
      );
      expect(state2).not.toBe(state1);
      expect(state1.shapes["rect-1"]?.x).toBe(50);
      expect(state2.shapes["rect-1"]?.x).toBe(60);
    });

    it("replaying identical actions produces identical state bit-for-bit", () => {
      const actions: WhiteboardAction[] = [
        { type: "create_shape", payload: { shape: sampleRect } },
        { type: "move_shape", payload: { id: "rect-1", dx: 25, dy: 35 } },
        { type: "resize_shape", payload: { id: "rect-1", width: 200, height: 100 } },
        { type: "label_shape", payload: { id: "rect-1", label: "Finished Diagram" } },
      ];

      const runReplay = () => {
        let s = whiteboardApp.initialState(initContext);
        for (let i = 0; i < actions.length; i++) {
          s = whiteboardApp.apply(s, actions[i]!, makeContext({ seq: i + 1, time: (i + 1) * 10 }));
        }
        return s;
      };

      const result1 = runReplay();
      const result2 = runReplay();
      expect(JSON.stringify(result1)).toBe(JSON.stringify(result2));
    });
  });

  it("treats a claim as active up to CLAIM_TTL, with a full context or just a time", () => {
    const claim = { actor: "alice", seq: 1, time: 1_000 };
    expect(isClaimActive(claim, makeContext({ actor: "bob", time: 1_000 + CLAIM_TTL }))).toBe(true);
    expect(isClaimActive(claim, makeContext({ actor: "bob", time: 1_000 + CLAIM_TTL + 1 }))).toBe(false);
    expect(isClaimActive(claim, { time: 1_000 + CLAIM_TTL })).toBe(true);
    expect(isClaimActive(claim, { time: 1_000 + CLAIM_TTL + 1 })).toBe(false);
    expect(isClaimActive(undefined, { time: 0 })).toBe(false);
  });

  it("changes only the style fields a style_shape carries", () => {
    const ctx = makeContext();
    let state = whiteboardApp.apply(whiteboardApp.initialState(initContext), { type: "create_shape", payload: { shape: sampleRect } }, ctx);
    const before = state.shapes["rect-1"]!;
    const action: WhiteboardAction = { type: "style_shape", payload: { id: "rect-1", strokeColor: "#e03131", opacity: 40 } };
    expect(whiteboardApp.validate(state, action, ctx).ok).toBe(true);
    state = whiteboardApp.apply(state, action, ctx);
    expect(state.shapes["rect-1"]).toEqual({ ...before, strokeColor: "#e03131", opacity: 40 });
    expect(whiteboardApp.describe?.(action)).toContain("strokeColor=#e03131");
    expect(whiteboardApp.validate(state, { type: "style_shape", payload: { id: "missing", color: "#ffffff" } }, ctx).ok).toBe(false);
  });
});
