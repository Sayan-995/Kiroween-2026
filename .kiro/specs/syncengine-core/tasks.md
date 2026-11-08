# Implementation Plan: SyncEngine Core

Follows the suggested build order. Each task lists the requirements it satisfies.

## Review and commit rules

- Every leaf task (for example 2.1) is one reviewable change: one branch, one pull request, one commit.
- A leaf task must stay under roughly 400 lines of changed code, tests included. If it grows past that, split it before pushing.
- Each task ships its own tests and passes build, lint and test before review.
- Tasks are ordered so each one builds on already-merged work. Do not start a task until its predecessor is merged.
- Packages depend only on `contracts` ports, never on concrete siblings.
- Do not hand-write general-purpose primitives (hashing, signatures, encoding, WebSocket protocol, SQL drivers, ID generation). Use a well-maintained library pinned to an exact version. See design section 8.

## Tasks

- [x] 1. Monorepo scaffolding
  - pnpm workspace, `tsconfig.base.json` (strict), lint, test runner, package skeletons per folder layout
  - _Requirements: CC-2_

- [x] 2. Contracts
  - [x] 2.1 Core ids and primitives: application, context, role, error codes
    - _Requirements: R1_
  - [x] 2.2 Action and entry types: action, entry, header, checkpoint, format version constants
    - _Requirements: R1, R3_
  - [x] 2.3 Storage ports: LogStore, SnapshotStore, ReceiptStore
    - _Requirements: R1, CC-1_
  - [x] 2.4 Runtime ports: Transport, Clock, RoomLease, HashAlgorithm
    - _Requirements: R1, CC-1_
  - [x] 2.5 Extension ports: Middleware, LifecycleHook, AnchorAdapter
    - _Requirements: R1, CC-1_

- [x] 3. Canonical serialization
  - [x] 3.1 JCS canonicalizer: key ordering, string and array handling
    - _Requirements: R2_
  - [x] 3.2 Safe-integer enforcement, rejection of floats, NaN and unsupported values
    - _Requirements: R2_
  - [x] 3.3 Hash algorithm registry with SHA-256 default
    - SHA-256, UTF-8 and hex come from `@noble/hashes`; no in-repo hash implementation
    - _Requirements: R2_
  - [x] 3.4 Cross-run stability tests and published test vectors
    - _Requirements: R2, AC-3_

- [x] 4. Log and in-memory store
  - [x] 4.1 Header creation and format version stamping
    - _Requirements: R3_
  - [x] 4.2 Entry hash chaining
    - _Requirements: R3_
  - [x] 4.3 Append-only writer with sequence continuity checks
    - _Requirements: R3_
  - [x] 4.4 Streaming log reader
    - _Requirements: R3, R12_
  - [x] 4.5 Export file format
    - _Requirements: R12_
  - [x] 4.6 Import with format-version refusal
    - _Requirements: R12, AC-2_
  - [x] 4.7 In-memory LogStore
    - _Requirements: R3_
  - [x] 4.8 In-memory SnapshotStore and ReceiptStore
    - _Requirements: R3_

- [x] 5. Engine, middleware, rooms
  - [x] 5.1 Per-room mailbox with single-writer guarantee
    - _Requirements: R4_
  - [x] 5.2 Middleware chain runner (Chain of Responsibility)
    - _Requirements: R4, CC-1_
  - [x] 5.3 Shape validation middleware
    - _Requirements: R4_
  - [x] 5.4 Rate limit middleware
    - _Requirements: R4_
  - [x] 5.5 Permission middleware
    - _Requirements: R4_
  - [x] 5.6 Dedupe with stored outcomes
    - _Requirements: R4, AC-5_
  - [x] 5.7 Validate and apply step
    - _Requirements: R4_
  - [x] 5.8 Append step; rejected actions are never logged
    - _Requirements: R4, AC-6_
  - [x] 5.9 Non-blocking lifecycle hooks
    - _Requirements: R5, CC-1_
  - [x] 5.10 Room and RoomFactory with roles
    - _Requirements: R5_
  - [x] 5.11 Room registry with idle eviction and reload
    - _Requirements: R5_
  - [x] 5.12 In-process RoomLease
    - _Requirements: R5, CC-1_
  - [x] 5.13 `createServer()` builder
    - _Requirements: R5_

- [x] 6. Transport and client
  - [x] 6.1 Transport port wiring and message envelope types
    - _Requirements: R6_
  - [x] 6.2 WebSocket adapter: connect, send, receive
    - Use the `ws` library on the server and the platform `WebSocket` on the client; do not implement the protocol
    - _Requirements: R6_
  - [x] 6.3 WebSocket heartbeat
    - _Requirements: R6_
  - [x] 6.4 WebSocket backpressure handling
    - _Requirements: R6_
  - [x] 6.5 Reconnect catch-up handshake (server side)
    - _Requirements: R6, AC-4_
  - [x] 6.6 SyncClient connection state machine
    - _Requirements: R14_
  - [x] 6.7 SyncClient send with base sequence
    - _Requirements: R14_
  - [x] 6.8 SyncClient local mirror and catch-up handling
    - _Requirements: R14, AC-16_

- [x] 7. Replay, snapshots, checkpoints
  - [x] 7.1 StateReconstructor: replay from genesis
    - _Requirements: R7, AC-1_
  - [x] 7.2 StateReconstructor: start from nearest snapshot
    - _Requirements: R7, AC-1_
  - [x] 7.3 Snapshot policy
    - _Requirements: R7_
  - [x] 7.4 Checkpoint policy
    - _Requirements: R7_
  - [x] 7.5 Client replay request
    - _Requirements: R7, AC-7_

- [x] 8. Blame index
  - [x] 8.1 Path diffing of before/after state
    - _Requirements: R8_
  - [x] 8.2 Index structure and lastChange query
    - _Requirements: R8_
  - [x] 8.3 history query
    - _Requirements: R8_
  - [x] 8.4 changedSince for present and past sequence numbers
    - _Requirements: R8, AC-8_
  - [x] 8.5 Rebuild from log
    - _Requirements: R8_
  - [x] 8.6 Brute-force comparison tests
    - _Requirements: R8, AC-17_

- [x] 9. Conflict module and datatypes
  - [x] 9.1 Policy strategy interface and strict policy
    - _Requirements: R9_
  - [x] 9.2 Rebase policy
    - _Requirements: R9_
  - [x] 9.3 Resolver with structured ConflictError
    - _Requirements: R9_
  - [x] 9.4 Touched-path declaration on action specs
    - _Requirements: R9_
  - [x] 9.5 register and counter datatypes
    - _Requirements: R10_
  - [x] 9.6 set and map datatypes
    - _Requirements: R10_
  - [x] 9.7 ordered-list position key generation (deterministic)
    - _Requirements: R10_
  - [x] 9.8 ordered-list insert, move, remove operations
    - _Requirements: R10_
  - [x] 9.9 Concurrency tests for strict and rebase
    - _Requirements: AC-12, AC-13_
  - [x] 9.10 Concurrency tests for counter and list
    - _Requirements: AC-14, AC-15_

- [ ] 10. Ephemeral channel
  - [ ] 10.1 Ephemeral channel with per-sender rate limit; never logged
    - _Requirements: R13_
  - [~] 10.2 Cleanup on disconnect and tests
    - _Requirements: R13, AC-9_

- [ ] 11. Verifier and CLI
  - [~] 11.1 Verification pipeline skeleton and hash chain step
    - _Requirements: R11_
  - [~] 11.2 Replay step
    - _Requirements: R11_
  - [~] 11.3 Checkpoint step
    - _Requirements: R11_
  - [~] 11.4 Streaming reads and first-failure reporting
    - _Requirements: R11, AC-2_
  - [~] 11.5 verify-cli: argument parsing and file loading
    - _Requirements: R17_
  - [~] 11.6 verify-cli: output and exit codes
    - _Requirements: R17_

- [ ] 12. Test-kit
  - [~] 12.1 FakeClock
    - _Requirements: R15_
  - [~] 12.2 SeededRng
    - _Requirements: R15_
  - [~] 12.3 FakeTransport
    - _Requirements: R15_
  - [~] 12.4 Log and state assertions
    - _Requirements: R15_
  - [~] 12.5 Conflict and blame assertions
    - _Requirements: R15_

- [ ] 13. Minimal example
  - [~] 13.1 Shared counter app using public contracts only
    - _Requirements: R19_
  - [~] 13.2 End-to-end test
    - _Requirements: R19, AC-10, AC-11_

- [ ] 14. Documentation
  - [~] 14.1 Architecture overview
    - _Requirements: all_
  - [~] 14.2 Log format specification
    - _Requirements: all_
  - [~] 14.3 Author guide
    - _Requirements: all_
  - [~] 14.4 Conflict guide
    - _Requirements: all_
  - [~] 14.5 Module guide
    - _Requirements: all_
  - [~] 14.6 Verification guide
    - _Requirements: all_

- [ ] 15. Optional modules (each independently)
  - [~] 15.1 signing: key handling and entry signing
    - Use an audited Ed25519 library (`@noble/curves` or `@noble/ed25519`); do not implement the curve
    - _Requirements: R16_
  - [~] 15.2 signing: verification and tests
    - _Requirements: R16_
  - [~] 15.3 seed-commit: commit and reveal
    - _Requirements: R16_
  - [~] 15.4 anchor: adapter and checkpoint anchoring
    - _Requirements: R16_
  - [~] 15.5 anchor: unanchored fallback and tests
    - _Requirements: R16_
  - [~] 15.6 persistence-sqlite: LogStore
    - Use an existing SQLite driver (for example `better-sqlite3`) behind the LogStore port
    - _Requirements: R16_
  - [~] 15.7 persistence-sqlite: SnapshotStore, ReceiptStore and tests
    - _Requirements: R16_
  - [~] 15.8 optimistic-client
    - _Requirements: R16_
  - [~] 15.9 summary
    - _Requirements: R16_
  - [~] 15.10 Test: removing all modules leaves a working system
    - _Requirements: R18, AC-10_

- [ ] 16. Inspector
  - [~] 16.1 Log loading and entry listing
    - _Requirements: R17_
  - [~] 16.2 State-at-sequence and blame views
    - _Requirements: R17_

- [ ] 17. Acceptance suite
  - [~] 17.1 AC-1 to AC-4
    - _Requirements: all_
  - [~] 17.2 AC-5 to AC-9
    - _Requirements: all_
  - [~] 17.3 AC-10 to AC-14
    - _Requirements: all_
  - [~] 17.4 AC-15 to AC-17
    - _Requirements: all_
