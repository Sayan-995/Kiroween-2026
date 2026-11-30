// Public entry point of @game2/net-client: the MatchSession adapter on SyncEngine's client (browser and Node).
import { createSha256 } from '@syncengine/canonical';
import type { Scheduler } from '@syncengine/client';
import type { HashAlgorithm } from '@syncengine/contracts';

export { createNetClient } from './net-client.js';
export type { NetClientDeps } from './net-client.js';
export { WIRE_VERSION, decodeEphemeral, encodePose, poseMessage, shotMessage } from './wire.js';
export type { DecodedMessage } from './wire.js';
export type { Scheduler } from '@syncengine/client';
export type { HashAlgorithm } from '@syncengine/contracts';

/** SHA-256, the hash the match rules and the server use. */
export function createDefaultHash(): HashAlgorithm {
  return createSha256();
}

/** A timer port on the platform `setTimeout`, for `NetClientDeps.scheduler`. */
export function createTimerScheduler(): Scheduler {
  return {
    schedule(delayMs, callback) {
      const handle = setTimeout(callback, delayMs);
      return () => clearTimeout(handle);
    },
  };
}
