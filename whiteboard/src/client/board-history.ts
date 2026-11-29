import type { ActorId, LogEntry, LogicalTime, Seq } from "@syncengine/contracts";
import { BlameIndex } from "@syncengine/blame";
import type { Shape, ShapeKind, WhiteboardAction, WhiteboardState } from "../domain/types.js";

export type WhiteboardActionType = WhiteboardAction["type"];

/** One logged step, as the history views show it. */
export interface BoardStep {
  readonly seq: Seq;
  readonly actor: ActorId;
  readonly type: WhiteboardActionType;
  readonly time: LogicalTime;
  /** Kind of the shape the step acted on, when it acted on one. */
  readonly shapeKind?: ShapeKind;
}

/** Drag claims only hold a shape while it moves; they are not edits. */
const NOT_EDITS: ReadonlySet<WhiteboardActionType> = new Set(["claim_element", "release_element"]);

const VERBS: Readonly<Record<WhiteboardActionType, string>> = {
  create_shape: "created",
  move_shape: "moved",
  resize_shape: "resized",
  label_shape: "edited the text of",
  style_shape: "restyled",
  delete_shape: "deleted",
  restore_shape: "restored",
  claim_element: "picked up",
  release_element: "let go of",
  restore_board: "restored the board",
};

const KIND_NAMES: Readonly<Record<ShapeKind, string>> = {
  rectangle: "a rectangle",
  ellipse: "an ellipse",
  sticky_note: "a sticky note",
  text: "a text",
  freedraw: "a drawing",
  connector: "an arrow",
};

/** Short name of what a step did to a shape, for a shape's own history ("moved", "edited text"). */
export function changeName(type: WhiteboardActionType): string {
  return type === "label_shape" ? "edited text" : VERBS[type];
}

/** One-line description of a step for the history bar, such as "Bob moved a rectangle". */
export function describeStep(step: BoardStep): string {
  const verb = VERBS[step.type];
  if (step.type === "restore_board" || step.shapeKind === undefined) return `${step.actor} ${verb}`;
  return `${step.actor} ${verb} ${KIND_NAMES[step.shapeKind]}`;
}

const pointer = (segment: string) => `/${segment.replace(/~/g, "~0").replace(/\//g, "~1")}`;

/** Id of the shape an action targets, if any. */
function targetId(action: WhiteboardAction): string | undefined {
  if (action.type === "create_shape") return action.payload.shape.id;
  if (action.type === "restore_board") return undefined;
  return action.payload.id;
}

/**
 * Who changed what on the board, derived from the log: a blame index over state paths plus a summary of each step.
 * Fed every applied entry in order, with the state before and after it.
 * shortcut: holds one small summary per log entry in memory; move it server-side if logs grow to many thousands.
 */
export class BoardHistory {
  private readonly blame = new BlameIndex();
  private readonly steps = new Map<Seq, BoardStep>();

  record(entry: LogEntry, before: WhiteboardState, after: WhiteboardState): void {
    const action = entry.signedAction.action as unknown as WhiteboardAction;
    const id = targetId(action);
    const shapeKind = id === undefined ? undefined : (after.shapes[id] ?? before.shapes[id])?.kind;
    this.steps.set(entry.seq, {
      seq: entry.seq,
      actor: entry.signedAction.action.actor,
      type: action.type,
      time: entry.time,
      ...(shapeKind !== undefined ? { shapeKind } : {}),
    });
    this.blame.onApplied(entry, before, after);
  }

  /** The step at `seq`, if it has been applied. */
  step(seq: Seq): BoardStep | undefined {
    return this.steps.get(seq);
  }

  /**
   * Edits to `shape`, newest first, up to step `at` (default: latest). Covers the shape itself (created, deleted,
   * restored) and each of its fields; drag claims are left out.
   */
  shapeHistory(shape: Shape, at?: Seq): BoardStep[] {
    const base = `/shapes${pointer(shape.id)}`;
    const paths = [base, ...Object.keys(shape).map((key) => base + pointer(key))];
    const seqs = new Set<Seq>();
    for (const path of paths) for (const change of this.blame.history(path, at)) seqs.add(change.seq);
    return [...seqs]
      .sort((a, b) => b - a)
      .flatMap((seq) => {
        const step = this.steps.get(seq);
        return step && !NOT_EDITS.has(step.type) ? [step] : [];
      });
  }
}
