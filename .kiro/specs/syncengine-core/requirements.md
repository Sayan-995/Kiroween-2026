# Requirements: SyncEngine Core

## Introduction

SyncEngine is a reusable TypeScript framework for multi-user applications that share live state and need a trustworthy history. An application supplies state, actions and rules. SyncEngine supplies connections, rooms, ordering, conflict handling, history, replay, tamper-evident verification and blame.

The room log is the source of truth. State, snapshots, blame index and checkpoints are derived and rebuildable.

## Glossary

- **Application Definition**: author-supplied id, version, actions (payload shape, conflict policy, touched paths), `initialState`, `validate`, `apply`, optional `describe`.
- **Action**: actor request with type, payload, action ID, base sequence.
- **Context**: logical inputs available to rules (actor, role, seq, logical time, seeded RNG, conflict details).
- **Log Entry / Header / Checkpoint / Snapshot / Receipt**: as defined in the module overview.
- **Blame Index**: derived map from state path to the entry that last changed it.
- **Port**: an interface in `contracts` that an adapter implements.

## Cross-cutting requirements (apply to every package)

### CC-1 Scalability
**User Story:** As a platform owner, I want each part to scale independently, so that growth does not require redesign.
1. Each package SHALL depend only on `contracts` ports, never on a concrete sibling implementation.
2. Stores, transports, anchors and clocks SHALL be injectable; no module-level mutable singletons.
3. Per-room state SHALL be isolated so many rooms can run in one process, and a room SHALL be addressable by ID for future routing to other nodes.
4. Operations on long logs SHALL be bounded by snapshots or streaming, not by full-log memory loads (except explicit full verification, which SHALL stream).
5. Derived data (blame, snapshots) SHALL be rebuildable in the background without blocking live writes.
6. A room-ownership (lease) port SHALL exist so a multi-node deployment can be added without changing the engine.

### CC-2 Design quality
1. Code SHALL follow SOLID and ports-and-adapters.
2. Patterns SHALL be used where they fit and be named in design docs: Strategy, Chain of Responsibility, Observer, Event Sourcing, Repository, Adapter, Pipeline, Factory, Registry.
3. Public API changes SHALL bump a contracts version.
4. General-purpose primitives (cryptographic hashes and signatures, byte and text encoding, WebSocket protocol, database drivers, ID generation) SHALL come from well-maintained, audited libraries pinned to exact versions, not from in-repo implementations. Domain logic stays in-repo.

### CC-3 Determinism
1. Rules SHALL NOT access wall-clock time, unseeded randomness, floats, network or files.
2. The same log SHALL yield the same state and hashes on any machine.

## Functional requirements

### R1 Contracts
**User Story:** As a module author, I want a stable typed surface, so that I can build without touching core.
1. WHEN a package needs a shared type or interface THEN it SHALL come from `contracts`.
2. `contracts` SHALL contain no behavior.
3. It SHALL define application definition, context, action envelope, conflict policy, log entry, header, checkpoint, role, error codes, and the Transport, Store, Middleware, LifecycleHook, AnchorAdapter, Clock and RoomLease interfaces.

### R2 Canonical serialization
1. Serialization SHALL follow RFC 8785 (JCS).
2. WHEN a number is not a safe integer THEN serialization SHALL fail with a defined error.
3. All hashes SHALL be computed over canonical bytes via a named, pluggable hash algorithm.
4. Identical input SHALL produce identical hashes across runs and platforms.

### R3 Log and hash chain
1. The header SHALL be the first chain record and name app ID, app version, format version, hash algorithm, signature algorithm and a seed commitment slot.
2. The log SHALL be append-only with continuous sequence numbers.
3. An entry hash SHALL cover signed action, previous hash, sequence, recorded time in fixed order.
4. The log SHALL export and import a defined file shape: header, entries, checkpoints, receipts.
5. A verifier SHALL refuse unknown format versions.

### R4 Engine
1. The engine SHALL run: middleware, dedupe, conflict check, validate, apply, append, broadcast, hooks.
2. Exactly one writer SHALL exist per room.
3. Rejected actions SHALL never be logged.
4. Resending an action ID SHALL apply once and return the original outcome.
5. Hooks SHALL fire after storage and SHALL NOT block the loop.
6. Nothing other than the engine SHALL write to a log.

### R5 Rooms and roles
1. Rooms SHALL be created, opened, idled, and closed through a factory bound to one application definition and one log.
2. Members and roles SHALL be tracked, and permission checks exposed to middleware.
3. Idle rooms SHALL be evictable from memory and reloadable from the store.

### R6 Transport and reconnect
1. Transport SHALL be an interface; a WebSocket adapter SHALL ship.
2. Heartbeats and dead-connection detection SHALL be provided.
3. WHEN a client reconnects with last seq N THEN it SHALL receive exactly entries after N.
4. Applications SHALL never see raw sockets.

### R7 Replay and snapshots
1. State at any sequence SHALL be rebuilt from the nearest snapshot.
2. Snapshots and checkpoints SHALL be written on a configurable schedule.
3. Full replay from entry 1 SHALL be supported.

### R8 Blame
1. The index SHALL be updated per applied entry by diffing state before and after.
2. Queries: last-change and change history for a path; "changed since N" for a set of paths, at present or any past sequence.
3. Results SHALL equal a brute-force log scan.
4. The index SHALL be rebuildable from the log.

### R9 Conflict handling
1. Each action SHALL declare a policy: strict (default), rebase, or custom.
2. Each action MAY declare touched paths computed from payload.
3. WHEN strict and a touched path changed after base seq THEN reject with a conflict error naming the winning entry.
4. WHEN rebase THEN apply to latest state, and replay SHALL produce the same state.
5. WHEN custom THEN validate SHALL receive conflict details.
6. Conflict rejections SHALL be returned to the sender and not logged by default.
7. Buffered reconnect actions SHALL be handled by the same policies.

### R10 Datatypes
1. Register, counter, set, map and ordered list SHALL be pure functions over JSON with no engine dependency.
2. Concurrent counter changes SHALL all count.
3. Concurrent ordered-list inserts SHALL NOT collide and SHALL yield the same order everywhere.
4. Position keys SHALL be derived deterministically, never from randomness or the clock.

### R11 Verifier
1. Verification SHALL be a pipeline of independent steps: hash chain, replay, checkpoints, then module-contributed steps.
2. It SHALL report the first failing sequence number.
3. It SHALL work offline on an exported file and stream large logs.
4. Changing any byte of any entry SHALL fail at that entry.

### R12 Stores
1. Log, snapshot and receipt stores SHALL be interfaces (Repository) with an in-memory default.
2. Backends SHALL be swappable without engine changes.

### R13 Ephemeral channel
1. Room-scoped, rate-limited, discarded on disconnect.
2. Messages SHALL NOT enter the log or reach rules.

### R14 Client SDK
1. Connect, join, send actions with correct base seq, mirror state using the same rules, reconnect with catch-up, request replay, query blame.
2. Conflict errors SHALL be structured.
3. No application logic and no UI framework dependency.

### R15 Test-kit
1. Fake transport, controllable clock, deterministic random.
2. Assertions: replay equals live, tamper detected at right entry, reconnect convergence, blame equals brute force, concurrent policy outcomes.

### R16 Optional modules
1. Modules SHALL depend only on `contracts` and hook in via middleware or lifecycle hooks.
2. Removing every module SHALL leave a working system.
3. Modules: signing, seed-commit, anchor (with "unanchored" fallback), persistence-sqlite, optimistic-client, summary.
4. Adding signing or anchoring SHALL NOT change existing logs.

### R17 Tools
1. verify-cli SHALL wrap the verifier.
2. inspector SHALL show rooms, log tail, time scrubber and blame lookup.

### R18 Versioned upgrades
1. Changing rules SHALL require a new app version and a recorded upgrade entry.

### R19 Minimal example
1. A shared-counter app SHALL run end to end using only public contracts, with no core changes.

## Acceptance criteria
The 17 criteria from the module overview, section 15, are adopted unchanged as the system acceptance suite (AC-1 to AC-17). Each SHALL map to at least one automated test in the tasks plan.
