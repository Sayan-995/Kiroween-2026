import type { Rejection, Seq } from "@syncengine/contracts";
import { createEphemeralChannel } from "./ephemeral.js";
import type { EphemeralEvent } from "./ephemeral.js";
import { createConnection } from "./connection.js";
import type { ConnectionOptions, StateListener } from "./connection.js";
import { createMirror } from "./mirror.js";
import type { ChangeListener, MirrorOptions } from "./mirror.js";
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
  /** Sends a transient payload to the other members; false when not joined. Never logged or mirrored. */
  sendEphemeral(payload: unknown): boolean;
  /** Observes transient payloads from other members. */
  onEphemeral(listener: (event: EphemeralEvent) => void): () => void;
  /** Observes server refusals of ephemeral sends, such as rate limiting. */
  onEphemeralError(listener: (rejection: Rejection) => void): () => void;
  getState(): S;
  /** Observes the mirrored state after each applied entry, with that entry and the state before it. */
  onChange(listener: ChangeListener<S>): () => void;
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
      ephemeral.handleMessage(msg);
    },
  });
  const mirror = createMirror<S, A>({
    ...options,
    onGap: (last) =>
      void connection.send({
        type: "join",
        roomId: options.roomId,
        lastSeq: last,
        ...(options.credentials !== undefined ? { credentials: options.credentials } : {}),
      }),
  });
  const sender = createActionSender({ ...options, connection, lastSeq });

  const replayer = createReplayRequester({ roomId: options.roomId, connection });
  const ephemeral = createEphemeralChannel({ roomId: options.roomId, connection });
  return {
    sendEphemeral: (payload) => ephemeral.send(payload),
    onEphemeral: (listener) => ephemeral.onMessage(listener),
    onEphemeralError: (listener) => ephemeral.onError(listener),
    start: () => connection.start(),
    close: () => connection.close(),
    submit: (submission) => sender.submit(submission),
    requestReplay: (seq) => replayer.request(seq),
    getState: () => mirror.state,
    onChange: (listener) => mirror.onChange(listener),
    onStateChange: (listener) => connection.onStateChange(listener),
  };
}
