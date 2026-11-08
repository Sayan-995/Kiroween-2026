import { diffPaths } from "@syncengine/blame";
import type { LogEntry, Seq } from "@syncengine/contracts";
import { AssertionFailure } from "./log-assertions.js";

/** One change as the blame index reports it. */
export interface BlameChangeView {
  readonly seq: Seq;
  readonly actionId: string;
  readonly actor: string;
}

/** The read side of a blame index; any implementation of it can be checked. */
export interface BlameReader {
  lastChange(path: string, at?: Seq): BlameChangeView | undefined;
  history(path: string, at?: Seq): readonly BlameChangeView[];
  changedSince(
    paths: Iterable<string>,
    since: Seq,
    at?: Seq,
  ): readonly { readonly path: string; readonly change: BlameChangeView }[];
}

/** A logged entry together with the state just before and just after it was applied. */
export interface BlameStep {
  readonly entry: LogEntry;
  readonly before: unknown;
  readonly after: unknown;
}

const fmt = (change: BlameChangeView | undefined): string =>
  change === undefined ? "none" : `entry ${change.seq} (${change.actionId} by ${change.actor})`;

const same = (a: BlameChangeView | undefined, b: BlameChangeView | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.seq === b.seq && a.actionId === b.actionId && a.actor === b.actor);

/**
 * Asserts that a blame index answers lastChange, history and changedSince exactly as a
 * plain scan of the steps would. `steps` must be in log order. By default every path that
 * ever changed is queried, at the head and at every entry, for every `since` boundary.
 */
export function assertBlameEqualsBruteForce(input: {
  readonly index: BlameReader;
  readonly steps: readonly BlameStep[];
  /** Extra paths to query, for example ones that never changed. */
  readonly extraPaths?: readonly string[];
}): void {
  const scanned = input.steps.map((step) => {
    const { action } = step.entry.signedAction;
    return {
      change: { seq: step.entry.seq, actionId: action.actionId, actor: String(action.actor) },
      paths: new Set(diffPaths(step.before, step.after)),
    };
  });
  const universe = new Set<string>(input.extraPaths ?? []);
  for (const s of scanned) for (const p of s.paths) universe.add(p);
  const paths = [...universe].sort();

  const expectedHistory = (path: string, at: Seq | undefined): BlameChangeView[] =>
    scanned.filter((s) => s.paths.has(path) && (at === undefined || s.change.seq <= at)).map((s) => s.change);

  const ats: (Seq | undefined)[] = [undefined, ...scanned.map((s) => s.change.seq)];
  for (const path of paths) {
    for (const at of ats) {
      const where = at === undefined ? "at head" : `at entry ${at}`;
      const want = expectedHistory(path, at);
      const got = input.index.history(path, at);
      if (got.length !== want.length || want.some((w, i) => !same(w, got[i]))) {
        throw new AssertionFailure(
          `blame history of "${path}" ${where} differs\n  expected: [${want.map(fmt).join(", ")}]\n  actual:   [${got.map(fmt).join(", ")}]`,
        );
      }
      const wantLast = want[want.length - 1];
      const gotLast = input.index.lastChange(path, at);
      if (!same(wantLast, gotLast)) {
        throw new AssertionFailure(
          `blame lastChange of "${path}" ${where} differs\n  expected: ${fmt(wantLast)}\n  actual:   ${fmt(gotLast)}`,
        );
      }
    }
  }

  const sinces: Seq[] = [-1, ...scanned.map((s) => s.change.seq)];
  for (const since of sinces) {
    for (const at of ats) {
      const want = paths.flatMap((path) => {
        const change = expectedHistory(path, at)
          .filter((c) => c.seq > since)
          .pop();
        return change === undefined ? [] : [{ path, change }];
      });
      const got = input.index.changedSince(paths, since, at);
      const render = (rows: readonly { path: string; change: BlameChangeView }[]): string =>
        rows.map((r) => `${r.path} -> ${fmt(r.change)}`).join("; ");
      if (got.length !== want.length || want.some((w, i) => w.path !== got[i]?.path || !same(w.change, got[i]?.change))) {
        throw new AssertionFailure(
          `blame changedSince(${since}${at === undefined ? "" : `, ${at}`}) differs\n  expected: ${render(want)}\n  actual:   ${render(got)}`,
        );
      }
    }
  }
}

/** The part of a conflict error the assertion reads, so the check needs no conflict package. */
interface ConflictErrorLike {
  readonly name: string;
  readonly winningSeq: Seq;
  readonly rejection?: { readonly details?: Readonly<Record<string, unknown>> };
}

/**
 * Asserts that `attempt` throws a ConflictError naming `winningSeq` as the winning entry.
 * Pass `paths` to also require the conflicting paths in the rejection details.
 * Nothing may be logged for a rejection; check that separately against the log.
 */
export function assertConflictRejected(
  attempt: () => unknown,
  expected: { readonly winningSeq: Seq; readonly paths?: string },
): void {
  let outcome: unknown;
  try {
    attempt();
  } catch (error) {
    outcome = error;
  }
  if (outcome === undefined) {
    throw new AssertionFailure(`expected a conflict rejection naming entry ${expected.winningSeq}, but the action was accepted`);
  }
  const err = outcome as Partial<ConflictErrorLike>;
  if (err.name !== "ConflictError") {
    throw new AssertionFailure(`expected a ConflictError, but got ${String(err.name ?? outcome)}`);
  }
  if (err.winningSeq !== expected.winningSeq) {
    throw new AssertionFailure(`expected the winning entry to be ${expected.winningSeq}, but it was ${String(err.winningSeq)}`);
  }
  if (expected.paths !== undefined) {
    const actual = err.rejection?.details?.["paths"];
    if (actual !== expected.paths) {
      throw new AssertionFailure(`expected conflicting paths "${expected.paths}", but got "${String(actual)}"`);
    }
  }
}

/** The shape of a resolver decision that these assertions inspect. */
export interface DecisionView {
  readonly kind: string;
  readonly record?: { readonly policy: string; readonly appliedBaseSeq: Seq };
}

/** Asserts that a decision rebased the action onto the state at `appliedBaseSeq`, normally the head. */
export function assertRebasedOnto(decision: DecisionView, appliedBaseSeq: Seq): void {
  if (decision.kind !== "rebase" || decision.record === undefined) {
    throw new AssertionFailure(`expected a rebase decision, but got "${decision.kind}"`);
  }
  if (decision.record.appliedBaseSeq !== appliedBaseSeq) {
    throw new AssertionFailure(
      `expected the action to be applied on entry ${appliedBaseSeq}, but it was applied on entry ${decision.record.appliedBaseSeq}`,
    );
  }
}
