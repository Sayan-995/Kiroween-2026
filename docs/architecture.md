# SyncEngine architecture

SyncEngine is a ports-and-adapters (hexagonal) system over an event-sourced core. The append-only, hash-chained log is the source of truth. Room state, blame, snapshots and checkpoints are derived from it and can be rebuilt. See `.kiro/specs/syncengine-core/design.md` for the full design and `docs/decisions.md` for decisions.

## 1. Style

- `@syncengine/contracts` holds types and ports only. It has no runtime dependencies.
- Every other package is either an adapter (transport, store, client) or a domain service (log, conflict, blame, replay, verify, engine, rooms). They talk to each other through contract types.
- Optional features live under `modules/` and depend only on `contracts`.
- The core never reads wall-clock time, unseeded randomness, floats, the network or files. These arrive through injected ports (`Clock`, `Transport`, `LogStore`, `RoomLease`) or are confined to adapters.
- Non-domain primitives come from pinned libraries behind ports: `@noble/hashes` 1.8.0 (SHA-256, UTF-8) in `canonical`, and `ws` 8.22.1 in `transport`.

```mermaid
flowchart LR
  Client --> Transport
  Transport --> Rooms
  subgraph Core
    Rooms --> Engine
    Engine --> Log
    Log --> Canonical
    Replay --> Log
    Blame --> Log
    Conflict --> Log
    Verify --> Replay
  end
  Log --> Store[(Store ports)]
  Rooms --> Lease[RoomLease port]
  Engine -.hooks and middleware.-> Modules
```

## 2. Package map

| Package | Role |
|---|---|
| `contracts` | Types, ports, error codes (`AppDefinition`, `LogStore`, `SnapshotStore`, `ReceiptStore`, `Transport`, `Clock`, `RoomLease`, `HashAlgorithm`, `Middleware`, `LifecycleHook`, `AnchorAdapter`) |
| `canonical` | JCS canonicalization with safe-integer check, hash algorithm registry, SHA-256 wrapper |
| `log` | `LogWriter`, `LogReader`, entry and header formats, `exportLog` / `importLog` |
| `store` | In-memory `LogStore`, `SnapshotStore`, `ReceiptStore` for development and tests |
| `engine` | Per-room `Mailbox`, `MiddlewareChain`, built-in middleware (shape, permission, rate limit, dedupe), `validateAndApply`, `AppendStep`, `RoomCommit`, `HookDispatcher` |
| `conflict` | `ConflictResolver` with `strictPolicy`, `rebasePolicy`, `customPolicy` |
| `blame` | `BlameIndex` (per-path append-only change list), `diffPaths`, rebuild from log |
| `replay` | `StateReconstructor`, snapshot and checkpoint policies |
| `verify` | `VerifyPipeline` with `HashChainStep`, `ReplayStep`, `CheckpointStep`; `verifyLog` entry points |
| `rooms` | `Room`, `RoomFactory`, `RoomRegistry`, `InProcessRoomLease`, `createServer()` builder; `Server` adds `stateAt`, `ephemeral`, `exportRoom`, `verifyRoom` |
| `transport` | Message protocol and codec, `Session` (join and catch-up, replay, ephemeral relay), WebSocket server and client adapters, backpressure |
| `gateway` | `createGateway`: authenticates joins with an `Authenticator`, binds the authenticated actor to each action, routes messages between a `Transport` and a server |
| `client` | `SyncClient`, connection state machine, action sender, local mirror, replay requester |
| `ephemeral` | `createEphemeralHub` (per-room channels with a token-bucket rate limit), outside the log |
| `datatypes` | Pure register, counter, set, map and list functions |
| `test-kit` | `FakeTransport`, `FakeClock`, `SeededRng`, log and conflict assertions |
| `modules/*` | `anchor`, `optimistic-client`, `persistence-sqlite`, `seed-commit`, `signing`, `summary` |

## 3. Package dependency rule

Dependencies point inward toward `contracts`. The workspace manifests currently declare:

```
contracts            (no dependencies)
datatypes            (no dependencies)
canonical   -> contracts
log         -> canonical, contracts
store       -> contracts
blame, conflict, replay -> log, contracts
verify      -> log, canonical, contracts
engine      -> log, contracts
transport   -> contracts
client      -> contracts, transport
ephemeral   -> contracts
gateway     -> contracts, transport
rooms       -> blame, conflict, replay, verify, ephemeral, engine, log, canonical, store, contracts
test-kit    -> blame, canonical, replay, verify, contracts
modules/*   -> contracts
examples/*  -> contracts, engine, rooms, transport, client, gateway (tests also use test-kit, store, log, replay, verify)
```

Rules:

- No package imports from a package above it in this list.
- Siblings at the same level (`blame`, `conflict`, `replay`) do not depend on each other.
- `rooms` is the composition root. It is the only core package that imports concrete defaults (`store` memory log store, `canonical` SHA-256, `log` writer). Everything it builds can be swapped through the builder.
- Modules never import core packages other than `contracts`. They plug in through `Module.install(builder)`.
- Dependencies on third-party libraries are exact-pinned and stay inside `canonical` and `transport`.
- `gateway` depends only on `contracts` and `transport`. It sees the server through the structural `GatewayServer` interface, so it never imports `rooms`.

## 4. Request flow

### Accept an action

1. A client sends a `join` with optional credentials, then action messages, over a `Transport`. `gateway` decodes them, asks the `Authenticator` for an `Identity` (actor and role), registers it with the server and replaces the action's `actor` with the authenticated one. Unauthenticated joins and actions from connections that have not joined are rejected with `FORBIDDEN`.
2. `Room` enqueues it on the room `Mailbox`. One action runs at a time, which gives total order without locks.
3. `MiddlewareChain` runs the built-in stages, then any stages added with `use()`. Built-ins cover shape validation, permissions, rate limiting and dedupe. A rejection returns a typed code and is never logged.
4. The conflict stage runs next. `RoomCommit` hands the action's `baseSeq` and declared paths to the `ConflictResolverPort` (default `createConflictResolver()`, replaceable with `conflictResolver()` on the builder). The resolver asks the room's `BlameIndex`, through `ChangeLookup.changedSince`, whether those paths changed after `baseSeq`, and answers proceed, reject (`CONFLICT`) or rebase. A rebase is written into the entry, and `ctx.conflict` carries the verdict into `validate` and `apply`.
5. `validateAndApply` runs `AppDefinition.validate` then `apply` against current state.
6. `AppendStep` writes the entry through `LogWriter`: `hash = H(canon({signedAction, prevHash, seq, time}))`. `RoomCommit` swaps in the new state and updates the blame index with the paths that actually changed.
7. `HookDispatcher` notifies `LifecycleHook`s, and the gateway acks the sender and publishes the entry to every joined connection through `Session.publish`. Hook failures go to an error sink and do not block the room.
8. The room then asks its snapshot and checkpoint policies whether to write a snapshot or checkpoint (`afterEntry`, and again `onClose`). Both are derived data: a failed write is retried at the next trigger and never undoes the entry.

Conflict resolution, blame and replay stay separate services built on the log. A room rebuilds its blame index from the log when it opens, so blame is always derived and never stored as truth.

### Reconnect

The client sends `{roomId, lastSeq, credentials?}`; the gateway authenticates every join. `Session` streams entries after `lastSeq` in pages (`DEFAULT_CATCH_UP_PAGE_SIZE`), then the client flushes buffered actions with their original base seq.

### Verify offline

`verifyLog` / `verifyExportFile` imports an export, checks the format version, then runs `VerifyPipeline` steps in order and reports the first failure as `{failedAtSeq, step, reason}`. Entries stream, so large logs do not need to fit in memory.

### Reconstruct state

`StateReconstructor.at(seq)` loads the nearest snapshot and applies later entries in order. It does not re-run conflict checks; a rebase is stored in the entry, so replay is identical to the original run. `Server.stateAt` exposes this as a `StateAtPort`, using the builder's `snapshotStore` when set. The gateway hands it to the `Session`, which answers a client's `replay` request (`SyncClient.requestReplay(seq)`) for joined members only.

### Ephemeral data

`Server.ephemeral` is an `EphemeralHub` with one channel per room and the rate limit set by `ephemeralRateLimit()`. The `Session` relays `ephemeral-send` messages from joined members to the other members (`SyncClient.sendEphemeral`, `onEphemeral`, `onEphemeralError`). Nothing here reaches the log, the blame index or state.

### Export and verify on the server

`Server.exportRoom(room)` streams the canonical export lines: header, entries, checkpoints from the `checkpointStore`, then receipts from the `receiptStore`. `Server.verifyRoom(room)` runs the built-in steps over the stored log, then the steps modules registered with `verifyStep()`, and returns the same outcome as offline verification.

## 5. Scalability seams

| Seam | Mechanism | Default | Extension |
|---|---|---|---|
| Room isolation | One `Room` with its own `Mailbox`, state and log handle; the `MiddlewareChain` is an immutable snapshot shared safely by all rooms | In-process | None needed |
| Single writer | `Mailbox` per room, with `MailboxFullError` and `MailboxClosedError` for bounds | Bounded queue | Tune capacity |
| Room ownership | `RoomLease` port, `RoomLeaseError` on failure | `InProcessRoomLease` | Redis or database lease module |
| Persistence | `LogStore`, `SnapshotStore`, `ReceiptStore` | In-memory `store` | `persistence-sqlite` or networked store |
| Memory bounds | `RoomRegistry.evictIdle()`, room lifecycle created, active, idle, closed | Manual or scheduled eviction | Reload from snapshot plus tail |
| Large reads | `LogStore.read` returns `AsyncIterable`; verify and catch-up stream | Paged | Larger pages or cursors |
| Backpressure | Per-connection buffered-byte limit (`DEFAULT_MAX_BUFFERED_BYTES`), slow consumers closed with `SLOW_CONSUMER_CLOSE_CODE` | On | Tune limits |
| Derived data | Snapshot and checkpoint policies (`everyNEntries`, `onClose`, `anyOf`, `never`) | Strategy objects | Run off the hot path |
| Blame lookups | Per-path append-only change list, so "changed since N" is a range lookup | In memory, rebuildable | Persisted index |
| Determinism | `Clock` port and `SeededRng` in test-kit | Injected | Fake clock in tests |

State is never held in module-level singletons. Transport and client adapters hold no authoritative state.

Out of scope for v1, with seams left: multi-node routing and sharded stores.

## 6. Pattern map

Patterns are named here only. Code comments describe behavior, not pattern names.

| Concern | Pattern | Where |
|---|---|---|
| Conflict policies | Strategy with a Registry (`strict`, `rebase`, `custom`) | `conflict` |
| Request pipeline | Chain of Responsibility | `engine` middleware |
| Lifecycle events | Observer | `engine` hooks |
| Log as truth | Event Sourcing | `log`, `replay` |
| Storage | Repository | `store`, `contracts` store ports |
| Authentication | Strategy behind a port | `contracts` `Authenticator`, `gateway` |
| Transport, anchors, hash algorithms | Adapter and Strategy | `transport`, `modules/anchor`, `canonical` |
| Verification | Pipeline | `verify` |
| Room creation | Factory and Registry | `rooms` |
| Setup and defaults | Builder | `createServer()` |
| Module wiring | Plugin registry at the composition root | `rooms` `Module` |
| Derived data | Read models | `blame`, snapshots, checkpoints |
| Per-room ordering | Mailbox (single writer queue) | `engine` |
| Time and randomness | Dependency injection | `contracts` `Clock`, test-kit |

## 7. Error model and formats

- Error codes live in `contracts`: `INVALID_SHAPE`, `RATE_LIMITED`, `FORBIDDEN`, `BAD_SIGNATURE`, `DUPLICATE`, `CONFLICT`, `INVALID`, `UNKNOWN_FORMAT`. Rejections carry a code and details and are never logged.
- The log header and export carry a format version. Any change to log or hash format bumps it, and importers refuse unknown versions.
- Large numbers are strings; canonicalization rejects unsafe integers.

## 8. Testing

Tests sit next to sources as `*.test.ts`. Property tests (fast-check) cover canonical stability, datatype commutativity and blame against brute force. `test-kit` supplies fakes so integration tests need no network or wall clock. `examples/basic-app` runs end to end.
