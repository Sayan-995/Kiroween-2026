# Module guide

Modules add optional features to SyncEngine without touching the core. Signing, anchoring, SQLite storage and similar features are all modules. This guide describes the contract as it exists in the code today, which modules are planned, and how to write one.

## 1. The contract

A module is an object with a name and an `install` function. The types live in `contracts` (`packages/contracts/src/module.ts`), so a module never imports `rooms`:

```ts
export interface Module {
  readonly name: string;
  install(host: ServerBuilderHost): void;
}
```

`ServerBuilderHost` is the subset of the server builder that modules may call (see section 2). `rooms` re-exports both types, and its `ServerBuilder` implements the host interface.

You hand it to the server builder:

```ts
const server = createServer(app).clock(clock).module(myModule).build();
```

`builder.module(m)` just calls `m.install(builder)`. Nothing is stored globally. Each `build()` produces an independent server, so the same module object can be installed into many servers, and a module must keep its state inside what `install` creates (closures per install), never in module-level variables.

The pattern is a plugin registry at the composition root (`rooms`). The builder is the only thing a module talks to.

## 2. What a module can register

`install` can call these builder methods:

| Method | Purpose | Port (from `contracts`) |
| --- | --- | --- |
| `use(middleware)` | Request pipeline stage | `Middleware` |
| `hook(hook)` | Lifecycle observer | `LifecycleHook` |
| `store(logStore)` | Replace the default in-memory log store | `LogStore` |
| `lease(roomLease)` | Replace the in-process room lease | `RoomLease` |
| `hashAlgorithm(alg)` | Replace SHA-256 | `HashAlgorithm` |
| `rng(fn)` | Replace the seeded RNG source | `SeededRng` |
| `snapshotStore(store)` | Where snapshots are loaded and saved | `SnapshotStore` |
| `checkpointStore(store)` | Where checkpoints are written | `CheckpointStore` |
| `receiptStore(store)` | Where anchor receipts are kept; exposed as `Server.receipts` | `ReceiptStore` |
| `verifyStep(step)` | Extra verify step; exposed as `Server.verifySteps` | `VerifyStep` |

These are exactly the methods of `ServerBuilderHost`. The other builder methods (`clock`, `permissions`, `rateLimit`, `nodeId`, the snapshot and checkpoint policies, and so on) are host configuration and are not on the host interface.

### Middleware

```ts
interface Middleware {
  handle(env: SignedAction, ctx: MiddlewareContext, next: Next): Promise<Outcome>;
}
```

Middleware sees every action before it is sequenced. It either rejects by returning a `Rejection` without calling `next`, or calls `next()` once and returns (or adapts) the result. Calling `next` twice throws `NextCalledTwiceError`.

Order: the built-in stages run first (shape validation, rate limit, permissions, dedupe), then module middleware in `use` registration order. So a module sees only actions that are well formed, permitted and not duplicates. Rejections are never logged.

`MiddlewareContext` carries `room`, `actor`, `role` and `time`. The time is logical time from the injected clock. Do not read the wall clock. Keep no mutable state shared across rooms.

### Lifecycle hooks

```ts
interface LifecycleHook {
  onEntry?(room, entry): void | Promise<void>;
  onCheckpoint?(room, checkpoint): void | Promise<void>;
  onClose?(room): void | Promise<void>;
}
```

All callbacks are optional. Hooks run after the room has committed the entry. The engine's `HookDispatcher` gives each hook its own serial queue, so:

- events reach one hook in dispatch order;
- a slow hook never delays the room loop or another hook;
- a thrown error is reported to the sink set with `builder.onHookError(...)` and does not affect the room.

Hooks cannot reject or change an entry. Use them for anything derived from the log: anchoring, metrics, mirrors.

### Verify steps

A verify step implements `VerifyStep` (`name`, `run(ctx)`), where `run` resolves to the first failure or `undefined`. The type is defined in `contracts` (`verify` re-exports it), so a module needs no dependency on `verify`. Call `host.verifyStep(step)` in `install`; the server collects the steps in registration order and exposes them as `server.verifySteps`. They run after the built-in steps (hash chain, replay, checkpoints) and only if those pass. `server.verifyRoom(room)` runs them for you after the built-in steps, over the room's stored log and the checkpoints in the configured `checkpointStore`. Offline, pass `server.verifySteps` to `verifyLog` as `steps`.

### Store implementations

A module may provide implementations of `LogStore`, `SnapshotStore`, `CheckpointStore` or `ReceiptStore` (all in `contracts/src/storage.ts`) and install them with `host.store`, `host.snapshotStore`, `host.checkpointStore` or `host.receiptStore`. The last call wins, so the host should install modules in the order it wants them to take precedence. The server uses them as follows:

- The snapshot store is read when a room opens and by `server.stateAt`, and the snapshot policy decides when the room writes to it.
- The checkpoint store holds the checkpoints the room writes under its checkpoint policy. It also feeds `server.exportRoom` and `server.verifyRoom`.
- The receipt store is exposed as `server.receipts` and is included by `server.exportRoom`.

## 3. Rules

1. Modules depend only on `contracts`. Their `package.json` lists `@syncengine/contracts` and nothing else from the workspace (the stubs in `modules/` already follow this). Third-party libraries are allowed if exact-pinned and kept behind a `contracts` port.
2. Removing every module leaves a working system. The core defaults (memory store, in-process lease, SHA-256, built-in middleware) never depend on a module. `packages/rooms/src/server.test.ts` covers the no-module case.
3. Adding signing or anchoring does not change existing logs. The log format already has optional slots (`SignedAction.signature`, `SignedAction.publicKey`, `LogHeader.signatureAlgorithm`, `LogHeader.seedCommitment`) that are absent when unused. Anchoring stores receipts in a separate `ReceiptStore` and never writes into the log. Enabling a module appends new data only; entries already written keep the same bytes and hashes.
4. Determinism. Module middleware that affects accept/reject must depend only on its inputs plus injected clocks and stores. No `Date.now()`, unseeded randomness, floats, files or network inside rules.
5. Isolation. Keep state per room and inside the install closure. Stream large reads.
6. A format change in anything a module writes bumps the format version.

## 4. Planned modules and current status

Inspected in `modules/`. Every module package exists, builds, and is wired into the workspace, but none has behavior yet.

| Module | Planned role | Tasks | Status |
| --- | --- | --- | --- |
| `signing` | Sign and verify actions; fills `signature`, `publicKey`, `signatureAlgorithm`; adds a verify step | 16.1, 16.2 | Skeleton. `src/index.ts` exports only `PACKAGE_NAME`. |
| `seed-commit` | Commit to the room's randomness seed in the header (`seedCommitment`) | 16.3 | Skeleton. Same as above. |
| `anchor` | Publish checkpoint digests through an `AnchorAdapter`, keep `Receipt`s in a `ReceiptStore`, with an "unanchored" fallback when the service is unavailable | 16.4, 16.5 | Skeleton. No adapter and no fallback yet. |
| `persistence-sqlite` | `LogStore` backed by SQLite | 16.6, 16.7 | Skeleton. |
| `optimistic-client` | Client-side optimistic application of pending actions | 16.8 | Skeleton. |
| `summary` | Read-only summaries derived from the log | 16.9 | Skeleton. |

Each skeleton has `package.json` (depends on `@syncengine/contracts` only), `tsconfig.json`, an `index.ts` with `PACKAGE_NAME`, and a one-assertion test. See `.kiro/specs/syncengine-core/tasks.md` for the live task state.

What already exists in `contracts` for them: the `AnchorAdapter` port (`name`, `publish(digest)`, `verify(receipt)`), `Receipt`, `ReceiptStore`, and the signature and commitment slots listed above.

### Anchor fallback (design intent)

When publishing fails or no adapter is configured, the module records the checkpoint as unanchored instead of failing the room. Anchoring is a `LifecycleHook` (`onCheckpoint`), so an outage cannot block writes. This is not implemented yet.

## 5. Writing a new module

1. Create `modules/<name>/` by copying an existing skeleton (`package.json`, `tsconfig.json`, `src/index.ts`, `src/index.test.ts`). Keep the only workspace dependency as `@syncengine/contracts`.
2. Pick the extension point: middleware if you may reject or adapt an action, hook if you only observe, a store if you replace storage.
3. Write a factory function that takes its dependencies (stores, clocks, keys) as arguments and returns a `Module`. Do not read globals.
4. In `install`, create any per-install state, then register with the builder.
5. Test it with the real server: build with and without the module, and assert the log is identical for the same actions when the module is only an observer. Use `@syncengine/test-kit` (`FakeClock`, and so on) as a dev dependency.
6. If the module changes what it writes, document and bump the format version.

### Example: block an action type and count accepted entries

Middleware rejects, a hook observes. It imports only from `contracts`.

```ts
import { ErrorCodes } from "@syncengine/contracts";
import type { Module, RoomId } from "@syncengine/contracts";

export interface EntryCounter extends Module {
  count(room: RoomId): number;
}

export function createEntryCounter(blockedType: string): EntryCounter {
  const counts = new Map<RoomId, number>(); // created per factory call, not module-level

  return {
    name: "entry-counter",
    install(host) {
      host.use({
        async handle(env, _ctx, next) {
          if (env.action.type === blockedType) {
            return { ok: false, code: ErrorCodes.FORBIDDEN, message: `${blockedType} is disabled` };
          }
          return next();
        },
      });
      host.hook({
        onEntry(room) {
          counts.set(room, (counts.get(room) ?? 0) + 1);
        },
        onClose(room) {
          counts.delete(room);
        },
      });
    },
    count: (room) => counts.get(room) ?? 0,
  };
}
```

Install and use:

```ts
const counter = createEntryCounter("reset");
const server = createServer(app).clock(clock).module(counter).build();
// after actions are accepted:
counter.count(room);
```

A rejected `reset` is returned to the caller and never reaches the log or the hook.

## 6. Checklist

- Imports only `@syncengine/contracts` (plus pinned third-party libraries behind a port).
- No module-level mutable state; per-room state keyed by `RoomId`.
- Hooks never throw on purpose, and nothing in a hook is required for correctness.
- Server still builds and passes tests with the module removed.
- Existing logs verify the same before and after enabling it.
