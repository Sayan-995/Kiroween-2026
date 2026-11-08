import type { LifecycleHook, Middleware } from "./extensions.js";
import type { RoomId } from "./ids.js";
import type { HashAlgorithm, RoomLease } from "./runtime.js";
import type { SeededRng } from "./context.js";
import type { CheckpointStore, LogStore, ReceiptStore, SnapshotStore } from "./storage.js";
import type { VerifyStep } from "./verify.js";

/**
 * The part of the server builder a module may call. Return values are ignored, so the
 * host is free to return itself for chaining. Host configuration such as permissions,
 * rate limits and node identity is deliberately not part of it.
 */
export interface ServerBuilderHost {
  /** Adds middleware after the built-in stages, in registration order. */
  use(middleware: Middleware): unknown;
  hook(hook: LifecycleHook): unknown;
  store(store: LogStore): unknown;
  lease(lease: RoomLease): unknown;
  hashAlgorithm(alg: HashAlgorithm): unknown;
  rng(rngFor: (room: RoomId, seq: number) => SeededRng): unknown;
  snapshotStore(store: SnapshotStore): unknown;
  checkpointStore(store: CheckpointStore): unknown;
  receiptStore(store: ReceiptStore): unknown;
  /** Adds a verify step that runs after the built-in steps, in registration order. */
  verifyStep(step: VerifyStep): unknown;
}

/** Installable extension. It only talks to the host it is handed. */
export interface Module {
  readonly name: string;
  install(host: ServerBuilderHost): void;
}
