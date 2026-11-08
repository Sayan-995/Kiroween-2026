import type { AppDefinition, Context, Rejection, Role, SeededRng, Seq } from "@syncengine/contracts";

export const PACKAGE_NAME = "@syncengine/optimistic-client";

/** Outcome of a submitted action, as reported by the client. */
export type SubmitResult =
  | { readonly ok: true; readonly actionId: string; readonly seq: Seq }
  | { readonly ok: false; readonly actionId: string; readonly rejection: Rejection };

/** The part of a sync client this module needs (structurally satisfied by `SyncClient`). */
export interface OptimisticClientPort<S> {
  /** Confirmed state: only entries that came back from the log. */
  getState(): S;
  onChange(listener: (state: S, seq: Seq) => void): () => void;
  submit(submission: { readonly type: string; readonly payload: unknown }): Promise<SubmitResult>;
}

export interface OptimisticViewOptions<S, A> {
  readonly app: AppDefinition<S, A>;
  readonly client: OptimisticClientPort<S>;
  /** Actor the pending actions are shown for. */
  readonly actor: string;
  /** Seeded source for the entry at `seq`; same function the confirmed mirror uses. */
  readonly rngFor: (seq: number) => SeededRng;
  /** Role used when evaluating pending actions. Default: `"member"`. */
  readonly roleFor?: (actor: string) => Role;
}

export interface OptimisticView<S> {
  /** Confirmed state with the still-pending actions applied on top. */
  getState(): S;
  /** Actions shown locally but not yet confirmed in the log. */
  readonly pendingCount: number;
  /** Shows the action at once, submits it, and drops it on reject or once its entry is confirmed. */
  submit(submission: { readonly type: string; readonly payload: unknown }): Promise<SubmitResult>;
  /** Observes the optimistic view after confirmed or pending changes. */
  onChange(listener: (state: S) => void): () => void;
  /** Stops following the client. */
  dispose(): void;
}

interface PendingAction {
  readonly action: { type: string; payload: unknown; actionId: string; baseSeq: Seq; actor: string };
  /** Set once the server acknowledged it; dropped when the confirmed seq reaches it. */
  ackSeq: Seq | undefined;
}

/** Layers pending actions over the client's confirmed mirror, using the app's own rules. */
export function createOptimisticView<S, A>(options: OptimisticViewOptions<S, A>): OptimisticView<S> {
  const { app, client } = options;
  const pending: PendingAction[] = [];
  const listeners = new Set<(state: S) => void>();
  let confirmedSeq: Seq = 0;
  let counter = 0;

  /** Pending actions replayed over the current confirmed state; ones the rules refuse are not shown. */
  const compute = (): S => {
    let state = client.getState();
    pending.forEach((p, i) => {
      const seq = confirmedSeq + 1 + i;
      const ctx: Context = {
        actor: p.action.actor,
        role: options.roleFor?.(p.action.actor) ?? "member",
        seq,
        time: 0,
        rng: options.rngFor(seq),
      };
      const action = p.action as unknown as A;
      if (app.validate(state, action, ctx).ok) state = app.apply(state, action, ctx);
    });
    return state;
  };

  const notify = (): void => {
    const state = compute();
    for (const l of [...listeners]) l(state);
  };

  const drop = (entry: PendingAction): void => {
    const i = pending.indexOf(entry);
    if (i >= 0) pending.splice(i, 1);
  };

  const unsubscribe = client.onChange((_state, seq) => {
    confirmedSeq = seq;
    for (const p of [...pending]) if (p.ackSeq !== undefined && p.ackSeq <= seq) drop(p);
    notify();
  });

  return {
    getState: compute,
    get pendingCount() {
      return pending.length;
    },
    async submit(submission) {
      const entry: PendingAction = {
        action: {
          type: submission.type,
          payload: submission.payload,
          actionId: `pending-${++counter}`,
          baseSeq: confirmedSeq,
          actor: options.actor,
        },
        ackSeq: undefined,
      };
      pending.push(entry);
      notify();
      const result = await client.submit(submission);
      if (!result.ok) {
        drop(entry);
      } else if (result.seq <= confirmedSeq) {
        drop(entry);
      } else {
        entry.ackSeq = result.seq;
      }
      notify();
      return result;
    },
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose: unsubscribe,
  };
}
