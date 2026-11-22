import type { Clock, LogStore, SnapshotStore } from "@syncengine/contracts";
import type { Permissions } from "@syncengine/engine";
import { createServer, type Server } from "@syncengine/rooms";
import { createMemoryLogStore, createMemorySnapshotStore } from "@syncengine/store";
import { everyNEntries, type SnapshotPolicy } from "@syncengine/replay";
import { createSha256 } from "@syncengine/canonical";
import { whiteboardApp } from "../domain/app.js";
import type { WhiteboardAction, WhiteboardState } from "../domain/types.js";

export const WHITEBOARD_PERMISSIONS: Permissions = {
  host: ["*"],
  editor: [
    "create_shape",
    "move_shape",
    "resize_shape",
    "label_shape",
    "style_shape",
    "delete_shape",
    "restore_shape",
    "claim_element",
    "release_element",
  ],
  observer: [],
};

/**
 * Room leases are renewed only by joins and submits, so a canvas idle for the default 60 s would refuse every later
 * action with "owned by another node". One process owns all its rooms, so the lease is made long (as game2's match server does).
 * shortcut: single-node only; several servers sharing rooms need a timer that renews open rooms' leases.
 */
const LEASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface WhiteboardServerOptions {
  readonly clock?: Clock;
  readonly store?: LogStore;
  readonly snapshotStore?: SnapshotStore;
  readonly snapshotPolicy?: SnapshotPolicy;
  readonly permissions?: Permissions;
}

export interface WhiteboardServerContext {
  readonly server: Server<WhiteboardState, WhiteboardAction>;
  readonly store: LogStore;
  readonly snapshotStore: SnapshotStore;
  readonly clock: Clock;
}

export function createWhiteboardServer(options?: WhiteboardServerOptions): WhiteboardServerContext {
  const clock: Clock = options?.clock ?? { now: () => Date.now() };
  const store: LogStore = options?.store ?? createMemoryLogStore();
  const snapshotStore: SnapshotStore = options?.snapshotStore ?? createMemorySnapshotStore();
  const snapshotPolicy: SnapshotPolicy = options?.snapshotPolicy ?? everyNEntries(50);
  const permissions: Permissions = options?.permissions ?? WHITEBOARD_PERMISSIONS;

  const server = createServer(whiteboardApp)
    .clock(clock)
    .store(store)
    .snapshotStore(snapshotStore)
    .snapshotPolicy(snapshotPolicy)
    .hashAlgorithm(createSha256())
    .permissions(permissions)
    .leaseTtl(LEASE_TTL_MS)
    .build();

  return { server, store, snapshotStore, clock };
}
