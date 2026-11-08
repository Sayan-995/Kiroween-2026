# Design: SyncEngine Core

## 1. Architecture style

Ports-and-adapters (hexagonal) over an event-sourced core. `contracts` holds ports. Every other package is an adapter or a domain service that depends only on ports.

```mermaid
flowchart LR
  Client --> Transport
  Transport --> Engine
  subgraph Core
    Engine --> Middleware
    Engine --> Conflict
    Conflict --> Blame
    Engine --> Log
    Log --> Canonical
    Engine --> Rooms
    Replay --> Log
    Verify --> Replay
  end
  Log --> Store[(Store ports)]
  Engine -.hooks.-> Modules
  Rooms --> Lease[RoomLease port]
```

Dependency rule: `contracts` <- `canonical` <- `log` <- (`store`, `replay`, `blame`, `conflict`, `verify`) <- `engine` <- `rooms`, `transport`. `datatypes` is independent. Modules and tools depend only on `contracts` (plus `verify` for tools).

## 2. Pattern map

| Concern | Pattern | Where |
|---|---|---|
| Conflict policies | Strategy (registry of `strict`, `rebase`, `custom`) | conflict |
| Request pipeline | Chain of Responsibility | engine middleware |
| Lifecycle events | Observer / publish-subscribe | engine hooks |
| Log as truth | Event Sourcing | log, replay |
| Storage | Repository | store |
| Transport, anchors, hash/sig algos | Adapter / Strategy | transport, anchor, canonical |
| Verifier | Pipeline | verify |
| Room creation | Factory + Registry | rooms |
| Module wiring | Plugin registry, composition root | engine builder |
| Derived data | CQRS-style read models | blame, snapshots |
| Per-room serialization | Actor / mailbox (single writer queue) | engine |
| Defaults and setup | Builder | `createServer()` |
| Time and randomness | Dependency Injection (Clock, Rng) | contracts |

## 3. Scalability design

- **Per-room isolation:** each room owns a `RoomRuntime` (mailbox, state, blame, log handle). No shared mutable state between rooms; many rooms per process.
- **Single-writer mailbox:** actions for a room are queued and processed one at a time. This gives total order without locks.
- **Ownership seam:** `RoomLease` port (`acquire(roomId)`, `renew`, `release`). Default is an in-process lease. A distributed lease (Redis, DB) can be added as a module so only one node owns a room.
- **Bounded memory:** idle rooms are evicted; state reloads from snapshot plus tail. Entry reads are paged/streamed (`AsyncIterable`).
- **Async derived data:** snapshots, checkpoints and blame rebuild can run off the hot path; hooks never block.
- **Backpressure:** transport applies per-connection send queues with limits; slow clients are dropped to catch-up mode.
- **Blame storage:** path index keyed by path with per-path change list (append-only), so "changed since N" is a range lookup, not a scan.
- **Stateless adapters:** transport and client hold no authoritative state.
- **Pluggable persistence:** Repository ports allow swapping to SQLite or a networked store with no engine change.

Out of scope for v1 (seams left): multi-node routing, sharded stores.

## 4. Components

### contracts
Types and ports only. Key ports:

```ts
interface AppDefinition<S, A> {
  id: string; version: number;
  actions: Record<string, ActionSpec>;
  initialState(ctx: InitContext): S;
  validate(state: S, action: A, ctx: Context): Result;
  apply(state: S, action: A, ctx: Context): S;
  describe?(action: A): string;
}
interface ActionSpec { policy?: 'strict'|'rebase'|'custom'; paths?(payload): string[]; schema: Schema }
interface LogStore { append(room, entry): Promise<void>; read(room, from, to): AsyncIterable<Entry>; head(room): Promise<Head> }
interface SnapshotStore { put(...); nearest(room, seq) }
interface ReceiptStore { put(...); list(room) }
interface Middleware { handle(env, ctx, next): Promise<Outcome> }
interface LifecycleHook { onEntry?; onCheckpoint?; onClose? }
interface Transport { listen(handler): void; send(conn, msg): void; close(conn) }
interface Clock { now(): number }          // logical time source for the server
interface RoomLease { acquire; renew; release }
interface AnchorAdapter { publish(digest): Promise<Receipt>; verify(receipt): Promise<boolean> }
interface HashAlgorithm { name; digest(bytes): Uint8Array }
```

### canonical
`canonicalize(value): Uint8Array` (JCS, safe-integer check). `hash(alg, bytes)`. Algorithms resolved by name from the header via a registry. SHA-256 and UTF-8 encoding come from `@noble/hashes` (pinned, audited, synchronous, runs in Node and browsers); the package only wraps it behind the `HashAlgorithm` port.

### log
`LogWriter` appends entries: `hash = H(canon({signedAction, prevHash, seq, time}))`. `LogReader` streams. `exportLog` / `importLog` define the file format:

```
{ formatVersion, header, entries[], checkpoints[], receipts[] }
```
(Newline-delimited form is supported for streaming.)

### engine
Builder-created. Per room mailbox runs:
`middleware chain -> dedupe -> conflict -> validate -> apply -> append -> blame update -> snapshot/checkpoint -> broadcast -> hooks`.
Dedupe uses a bounded per-room action-ID set backed by the log (recent window plus store lookup). The stored outcome is returned for duplicates.

### conflict
`ConflictResolver` selects a `ConflictPolicy` strategy by name. Inputs: action spec, base seq, `BlameQuery.changedSince(paths, base)`. Outputs: `proceed`, `reject(ConflictError{winningSeq})`, or `proceed(withConflict)` for custom. Rebase is recorded as policy plus actual base in the entry so replay applies it identically (replay applies entries in order against then-current state, never re-running conflict checks).

### rooms
`RoomFactory` + `RoomRegistry`. Lifecycle: created -> active -> idle -> closed. `Permissions` maps role to allowed action types.

### transport
`Transport` port; `WebSocketTransport` adapter. `Session` handles heartbeat, reconnect handshake `{roomId, lastSeq}`, catch-up stream, backpressure.

### replay
`StateReconstructor.at(seq)`: nearest snapshot + apply entries. `SnapshotPolicy` and `CheckpointPolicy` are strategies (every N entries, on close).

### blame
Read model. `onApplied(entry, before, after)` diffs by path (keys are IDs so paths are stable). Queries: `lastChange(path, at?)`, `history(path, at?)`, `changedSince(paths, n)`. Rebuild from log.

### verify
`VerifyPipeline` of `VerifyStep`s: `HashChainStep`, `ReplayStep`, `CheckpointStep`, plus module steps. Returns `{ok}` or `{failedAtSeq, step, reason}`. Streams entries.

### store
In-memory implementations of the three Repository ports for dev and tests.

### ephemeral
`EphemeralChannel` with token-bucket rate limit; separate message path that bypasses engine append.

### datatypes
Pure functions: `register.set`, `counter.add`, `set.add/remove`, `map.update`, `list.insertAfter/move`. Ordered-list position keys: fractional-index-style string keys between neighbor keys; tie-break by entry seq so concurrent inserts at the same gap get distinct deterministic keys (proposed, ADR-005).

### client
`SyncClient`: connection state machine (connecting, joined, reconnecting), action sender with base seq, local mirror reducer using the same `AppDefinition`, blame and replay requests.

### test-kit
`FakeTransport`, `FakeClock`, `SeededRng`, assertion helpers per R15.

### modules
Each exports a `Module { name, install(builder) }` registering middleware, hooks, verify steps or store implementations.

## 5. Key flows

**Accept action:** transport -> session -> room mailbox -> middleware -> dedupe -> conflict(strategy) -> validate -> apply -> append -> blame -> broadcast -> hooks.

**Reconnect:** client sends `{roomId, lastSeq}` -> server streams entries `> lastSeq` -> client applies -> flushes buffered actions with original base seq.

**Verify offline:** import file -> check format version -> run steps in order -> first failure reported.

## 6. Error model
Typed error codes in contracts: `INVALID_SHAPE`, `RATE_LIMITED`, `FORBIDDEN`, `BAD_SIGNATURE`, `DUPLICATE`, `CONFLICT`, `INVALID`, `UNKNOWN_FORMAT`. Rejections carry code plus details and are never logged.

## 7. Testing strategy
Property tests for canonical stability, datatype commutativity, blame vs brute force. Integration tests with test-kit for each acceptance criterion. Example app runs as an end-to-end test.

## 8. Build versus reuse

Non-domain primitives are never hand-written. Reuse established libraries, pinned to exact versions, and hide them behind `contracts` ports where they are swappable.

| Need | Library | Where |
|---|---|---|
| SHA-256, UTF-8, hex | `@noble/hashes` | canonical |
| Entry signatures (Ed25519) | `@noble/ed25519` or `@noble/curves` | signing module |
| WebSocket server and client | `ws` (server), platform `WebSocket` (client) | transport |
| SQLite | `better-sqlite3` or the platform driver | persistence-sqlite |
| Property-based tests | `fast-check` | test suites |

In-repo code covers only the domain: JCS rules and safe-integer policy, log format, conflict policies, datatypes, blame, verification.

## 9. Decisions
See `docs/decisions.md`.
