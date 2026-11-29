import { describe, expect, it } from "vitest";
import type { LogEntry } from "@syncengine/contracts";
import { whiteboardApp } from "../src/domain/app.js";
import type { Shape, WhiteboardAction, WhiteboardState } from "../src/domain/types.js";
import { BoardHistory, changeName, describeStep } from "../src/client/board-history.js";
import { timeAgo } from "../src/ui/components/ShapeInfoCard.js";

const rect: Shape = {
  id: "rect-1",
  kind: "rectangle",
  x: 10,
  y: 10,
  width: 100,
  height: 60,
  color: "#ffffff",
  createdAt: 0,
  createdBy: "alice",
};

/** Applies `actions` in order the way the client mirror does, feeding each step to a BoardHistory. */
function run(actions: ReadonlyArray<[actor: string, action: WhiteboardAction]>) {
  const history = new BoardHistory();
  let state: WhiteboardState = whiteboardApp.initialState({ rng: { nextInt: () => 0 }, time: 0 });
  actions.forEach(([actor, action], i) => {
    const seq = i + 1;
    const entry: LogEntry = {
      seq,
      signedAction: { action: { ...action, actionId: `a${seq}`, baseSeq: seq - 1, actor } },
      prevHash: `h${seq - 1}`,
      hash: `h${seq}`,
      time: seq * 60_000,
    } as unknown as LogEntry;
    const before = state;
    state = whiteboardApp.apply(before, action, { actor, role: "host", seq, time: entry.time, rng: { nextInt: () => 0 } });
    history.record(entry, before, state);
  });
  return { history, state };
}

describe("BoardHistory", () => {
  const actions: ReadonlyArray<[string, WhiteboardAction]> = [
    ["alice", { type: "create_shape", payload: { shape: rect } }],
    ["bob", { type: "claim_element", payload: { id: "rect-1" } }],
    ["bob", { type: "move_shape", payload: { id: "rect-1", dx: 5, dy: 0 } }],
    ["bob", { type: "release_element", payload: { id: "rect-1" } }],
    ["alice", { type: "label_shape", payload: { id: "rect-1", label: "Hello" } }],
    ["carol", { type: "style_shape", payload: { id: "rect-1", strokeColor: "#000000" } }],
  ];

  it("lists a shape's edits newest first, with who made them, leaving out drag claims", () => {
    const { history, state } = run(actions);
    const steps = history.shapeHistory(state.shapes["rect-1"]!);
    expect(steps.map((s) => [s.seq, s.actor, s.type])).toEqual([
      [6, "carol", "style_shape"],
      [5, "alice", "label_shape"],
      [3, "bob", "move_shape"],
      [1, "alice", "create_shape"],
    ]);
  });

  it("answers as of an earlier step", () => {
    const { history, state } = run(actions);
    const steps = history.shapeHistory(state.shapes["rect-1"]!, 4);
    expect(steps.map((s) => s.seq)).toEqual([3, 1]);
  });

  it("describes steps for the history bar and the shape card", () => {
    const { history } = run(actions);
    expect(describeStep(history.step(1)!)).toBe("alice created a rectangle");
    expect(describeStep(history.step(3)!)).toBe("bob moved a rectangle");
    expect(describeStep(history.step(5)!)).toBe("alice edited the text of a rectangle");
    expect(changeName("label_shape")).toBe("edited text");
    expect(history.step(3)!.time).toBe(180_000);
    expect(history.step(7)).toBeUndefined();
  });

  it("keeps the history of a shape deleted and restored", () => {
    const { history, state } = run([
      ...actions.slice(0, 1),
      ["bob", { type: "delete_shape", payload: { id: "rect-1" } }],
      ["alice", { type: "restore_shape", payload: { id: "rect-1" } }],
    ]);
    expect(history.shapeHistory(state.shapes["rect-1"]!).map((s) => s.type)).toEqual([
      "restore_shape",
      "delete_shape",
      "create_shape",
    ]);
  });
});

describe("timeAgo", () => {
  it("rounds to the largest sensible unit", () => {
    const now = 10_000_000;
    expect(timeAgo(now - 10_000, now)).toBe("just now");
    expect(timeAgo(now - 3 * 60_000, now)).toBe("3 min ago");
    expect(timeAgo(now - 2 * 3_600_000, now)).toBe("2 h ago");
    expect(timeAgo(now - 4 * 86_400_000, now)).toBe("4 d ago");
    expect(timeAgo(now + 5_000, now)).toBe("just now"); // server clock slightly ahead
  });
});
