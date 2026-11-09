import { ErrorCodes } from "@syncengine/contracts";
import type { Rejection, Seq } from "@syncengine/contracts";
import type { ProtocolMessage } from "@syncengine/transport";
import type { SyncConnection } from "./connection.js";

/** Outcome of a replay request: the state after `seq`, or a structured rejection. */
export type ReplayResult<S = unknown> =
  | { readonly ok: true; readonly seq: Seq; readonly state: S }
  | { readonly ok: false; readonly rejection: Rejection };

export interface ReplayRequesterOptions {
  readonly roomId: string;
  readonly connection: Pick<SyncConnection, "send" | "onStateChange">;
}

export interface ReplayRequester {
  /** Asks the server for the room state after `seq`. Resolves on reply, reject or disconnect. */
  request<S = unknown>(seq: Seq): Promise<ReplayResult<S>>;
  /** Feeds a server message; returns true when it answered a pending request. */
  handleMessage(msg: ProtocolMessage): boolean;
  readonly pendingCount: number;
}

const failure = (message: string): ReplayResult => ({
  ok: false,
  rejection: { ok: false, code: ErrorCodes.INVALID, message },
});

/** Correlates replay requests with replies by request ID; state is per instance. */
export function createReplayRequester(options: ReplayRequesterOptions): ReplayRequester {
  const pending = new Map<string, (result: ReplayResult) => void>();
  let counter = 0;

  // Replies cannot arrive on a dropped link, so waiting callers are released.
  options.connection.onStateChange((state) => {
    if (state === "joined") return;
    for (const [id, resolve] of [...pending]) {
      pending.delete(id);
      resolve(failure("connection lost before the replay reply"));
    }
  });

  return {
    get pendingCount() {
      return pending.size;
    },
    request<S>(seq: Seq): Promise<ReplayResult<S>> {
      const requestId = `replay:${++counter}`;
      return new Promise<ReplayResult<S>>((resolve) => {
        pending.set(requestId, resolve as (result: ReplayResult) => void);
        const sent = options.connection.send({ type: "replay", roomId: options.roomId, requestId, seq });
        if (!sent) {
          pending.delete(requestId);
          resolve(failure("not connected") as ReplayResult<S>);
        }
      });
    },
    handleMessage(msg) {
      if (msg.type !== "replay-result" && msg.type !== "reject") return false;
      if (msg.roomId !== options.roomId) return false;
      const requestId = msg.type === "reject" ? msg.actionId : msg.requestId;
      const resolve = pending.get(requestId);
      if (resolve === undefined) return false;
      pending.delete(requestId);
      resolve(
        msg.type === "reject"
          ? { ok: false, rejection: msg.rejection }
          : { ok: true, seq: msg.seq, state: msg.state },
      );
      return true;
    },
  };
}
