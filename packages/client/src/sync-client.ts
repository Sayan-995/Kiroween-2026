import type { Seq } from "@syncengine/contracts";
import { createConnection } from "./connection.js";
import type { ConnectionOptions, StateListener } from "./connection.js";
import { createMirror } from "./mirror.js";
import type { MirrorOptions } from "./mirror.js";
import { createActionSender } from "./sender.js";
import { createReplayRequester } from "./replay.js";
import type { ReplayResult } from "./replay.js";
import type { ActionResult, ActionSenderOptions, ActionSubmission } from "./sender.js";

export interface SyncClientOptions<S, A>
  extends Omit<ConnectionOptions, "lastSeq" | "onMessage">,
    Omit<MirrorOptions<S, A>, "onGap">,
    Pick<ActionSenderOptions, "actor" | "newActionId" | "sign"> {}

export interface SyncClient<S> {
  start(): void;
  close(): void;
  submit(submission: ActionSubmission): Promise<ActionResult>;
  /** Asks the server for the room state after `seq` (R7). */
  requestReplay<R = S>(seq: Seq): Promise<ReplayResult<R>>;
  getState(): S;
  /** Observes the mirrored state after each applied entry. */
  onChange(listener: (state: S, seq: Seq) => void): () => void;
  /** Observes connection lifecycle changes. */
  onStateChange(listener: StateListener): () => void;
}

/** Composes connection, sender and mirror; the mirror's `lastSeq` drives joins and base seqs. */
export function createSyncClient<S, A>(options: SyncClientOptions<S, A>): SyncClient<S> {
  const lastSeq = (): Seq => mirror.lastSeq;
  const connection = createConnection({
    ...options,
    lastSeq,
    onMessage(msg) {
      mirror.handleMessage(msg);
      sender.handleMessage(msg);
      replayer.handleMessage(msg);
    },
  });
  const mirror = createMirror<S, A>({
    ...options,
    onGap: (last) => void connection.send({ type: "join", roomId: options.roomId, lastSeq: last }),
  });
  const sender = createActionSender({ ...options, connection, lastSeq });

  const replayer = createReplayRequester({ roomId: options.roomId, connection });
  return {
    start: () => connection.start(),
    close: () => connection.close(),
    submit: (submission) => sender.submit(submission),
    requestReplay: (seq) => replayer.request(seq),
    getState: () => mirror.state,
    onChange: (listener) => mirror.onChange(listener),
    onStateChange: (listener) => connection.onStateChange(listener),
  };
}
