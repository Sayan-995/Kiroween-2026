export const PACKAGE_NAME = "@syncengine/client";

export { DEFAULT_BACKOFF, backoffDelay, createConnection } from "./connection.js";
export type {
  BackoffPolicy,
  CancelTimer,
  ConnectionOptions,
  ConnectionState,
  Scheduler,
  StateListener,
  SyncConnection,
} from "./connection.js";

export { createMirror } from "./mirror.js";
export type { ChangeListener, Mirror, MirrorOptions } from "./mirror.js";

export { createSyncClient } from "./sync-client.js";
export type { SyncClient, SyncClientOptions } from "./sync-client.js";

export { createActionSender } from "./sender.js";
export type {
  ActionResult,
  ActionSender,
  ActionSenderOptions,
  ActionSubmission,
} from "./sender.js";
export { EPHEMERAL_ACTION_ID, createEphemeralChannel } from "./ephemeral.js";
export type { EphemeralChannel, EphemeralChannelOptions, EphemeralEvent } from "./ephemeral.js";
export { createReplayRequester } from "./replay.js";
export type { ReplayRequester, ReplayRequesterOptions, ReplayResult } from "./replay.js";
