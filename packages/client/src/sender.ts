import type { Action, Rejection, Seq, SignedAction } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import type { SyncConnection } from "./connection.js";

/** Outcome of a submitted action: appended at `seq`, or rejected with a structured rejection. */
export type ActionResult =
  | { readonly ok: true; readonly actionId: string; readonly seq: Seq }
  | { readonly ok: false; readonly actionId: string; readonly rejection: Rejection };

export interface ActionSenderOptions {
  readonly roomId: string;
  readonly actor: string;
  readonly connection: Pick<SyncConnection, "send" | "onStateChange">;
  /** Highest sequence applied locally; read at submit time to fix the action's base sequence. */
  readonly lastSeq: () => Seq;
  /** Injected action ID source (composition root supplies a library generator). */
  readonly newActionId: () => string;
  /** Optional signing step (signing module). Default: unsigned. */
  readonly sign?: (action: Action) => SignedAction;
}

export interface ActionSubmission {
  readonly type: string;
  readonly payload: unknown;
}

export interface ActionSender {
  /** Submits an action. Resolves on ack/reject; buffers while disconnected or catching up. */
  submit(submission: ActionSubmission): Promise<ActionResult>;
  /** Feeds a server message; returns true when it was an ack/reject for a pending action. */
  handleMessage(msg: ProtocolMessage): boolean;
  /** Sends buffered actions (original base seq). Called automatically when catch-up completes. */
  flush(): void;
  /** Number of actions awaiting ack/reject. */
  readonly pendingCount: number;
}

interface Pending {
  readonly message: ProtocolMessage;
  readonly resolve: (result: ActionResult) => void;
  sent: boolean;
}

/** Builds action envelopes, tracks them by action ID and replays unsent ones after rejoin. */
export function createActionSender(options: ActionSenderOptions): ActionSender {
  const pending = new Map<string, Pending>();
  let ready = false;

  const flush = (): void => {
    if (!ready) return;
    for (const entry of pending.values()) {
      if (entry.sent) continue;
      if (!options.connection.send(entry.message)) return;
      entry.sent = true;
    }
  };

  options.connection.onStateChange((state) => {
    if (state === "joined") return;
    ready = false;
    for (const entry of pending.values()) entry.sent = false;
  });

  return {
    get pendingCount() {
      return pending.size;
    },
    submit({ type, payload }) {
      const action: Action = {
        type,
        payload,
        actionId: options.newActionId(),
        baseSeq: options.lastSeq(),
        actor: options.actor,
      };
      const signedAction = options.sign?.(action) ?? { action };
      return new Promise<ActionResult>((resolve) => {
        pending.set(action.actionId, {
          message: { type: "action", roomId: options.roomId, signedAction },
          resolve,
          sent: false,
        });
        flush();
      });
    },
    handleMessage(msg) {
      if (msg.type === "catch-up") {
        if (msg.done) {
          ready = true;
          flush();
        }
        return false;
      }
      if ((msg.type !== "ack" && msg.type !== "reject") || msg.roomId !== options.roomId) return false;
      const entry = pending.get(msg.actionId);
      if (entry === undefined) return false;
      pending.delete(msg.actionId);
      entry.resolve(
        msg.type === "ack"
          ? { ok: true, actionId: msg.actionId, seq: msg.seq }
          : { ok: false, actionId: msg.actionId, rejection: msg.rejection },
      );
      return true;
    },
    flush,
  };
}
