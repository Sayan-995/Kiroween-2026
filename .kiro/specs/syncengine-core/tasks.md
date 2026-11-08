# Implementation Plan: SyncEngine Core

Follows the suggested build order. Each task lists the requirements it satisfies.

- [ ] 1. Monorepo scaffolding
  - pnpm workspace, `tsconfig.base.json` (strict), lint, test runner, package skeletons per folder layout
  - _Requirements: CC-2_

- [ ] 2. Contracts
  - [ ] 2.1 Define application, context, action, entry, header, checkpoint, role, error codes
  - [ ] 2.2 Define ports: Transport, LogStore, SnapshotStore, ReceiptStore, Middleware, LifecycleHook, AnchorAdapter, Clock, RoomLease, HashAlgorithm
  - _Requirements: R1, CC-1_

- [ ] 3. Canonical serialization
  - [ ] 3.1 JCS canonicalizer with safe-integer enforcement
  - [ ] 3.2 Hash algorithm registry (default SHA-256)
  - [ ] 3.3 Cross-run stability and test vectors
  - _Requirements: R2, AC-3_

- [ ] 4. Log and in-memory store
  - [ ] 4.1 Header creation and entry hash chaining
  - [ ] 4.2 Append-only writer, sequence continuity, streaming reader
  - [ ] 4.3 Export/import file format with version refusal
  - [ ] 4.4 In-memory LogStore, SnapshotStore, ReceiptStore
  - _Requirements: R3, R12, AC-2_

- [ ] 5. Engine, middleware, rooms
  - [ ] 5.1 Per-room mailbox (single writer)
  - [ ] 5.2 Middleware chain: shape, rate limit, permission
  - [ ] 5.3 Dedupe with stored outcomes
  - [ ] 5.4 Validate/apply/append flow, rejection never logged
  - [ ] 5.5 Lifecycle hooks (non-blocking)
  - [ ] 5.6 RoomFactory, registry, roles, idle eviction/reload, in-process RoomLease
  - [ ] 5.7 `createServer()` builder
  - _Requirements: R4, R5, CC-1, AC-5, AC-6_

- [ ] 6. Transport and client
  - [ ] 6.1 Transport port and WebSocket adapter with heartbeat, backpressure
  - [ ] 6.2 Reconnect catch-up handshake
  - [ ] 6.3 SyncClient: connection state machine, send with base seq, local mirror
  - _Requirements: R6, R14, AC-4, AC-16_

- [ ] 7. Replay, snapshots, checkpoints
  - [ ] 7.1 StateReconstructor from nearest snapshot
  - [ ] 7.2 Snapshot and checkpoint policies
  - [ ] 7.3 Client replay request
  - _Requirements: R7, AC-1, AC-7_

- [ ] 8. Blame index
  - [ ] 8.1 Path diffing of before/after state
  - [ ] 8.2 lastChange, history, changedSince (present and past)
  - [ ] 8.3 Rebuild from log; brute-force comparison tests
  - _Requirements: R8, AC-8, AC-17_

- [ ] 9. Conflict module and datatypes
  - [ ] 9.1 Policy strategies and resolver with structured ConflictError
  - [ ] 9.2 Touched-path declaration on action specs
  - [ ] 9.3 register, counter, set, map
  - [ ] 9.4 ordered-list with deterministic position keys
  - [ ] 9.5 Concurrency tests for strict, rebase, counter, list
  - _Requirements: R9, R10, AC-12, AC-13, AC-14, AC-15_

- [ ] 10. Ephemeral channel
  - Rate-limited, never logged, cleaned on disconnect
  - _Requirements: R13, AC-9_

- [ ] 11. Verifier and CLI
  - [ ] 11.1 Pipeline with hash chain, replay, checkpoint steps
  - [ ] 11.2 Streaming and first-failure reporting
  - [ ] 11.3 verify-cli
  - _Requirements: R11, R17, AC-2_

- [ ] 12. Test-kit
  - FakeTransport, FakeClock, SeededRng and all assertions
  - _Requirements: R15_

- [ ] 13. Minimal example
  - Shared counter app using public contracts only; end-to-end test
  - _Requirements: R19, AC-10, AC-11_

- [ ] 14. Documentation
  - Architecture, log format, author guide, conflict guide, module guide, verification guide
  - _Requirements: all_

- [ ] 15. Optional modules (each independently)
  - [ ] 15.1 signing
  - [ ] 15.2 seed-commit
  - [ ] 15.3 anchor (with unanchored fallback)
  - [ ] 15.4 persistence-sqlite
  - [ ] 15.5 optimistic-client
  - [ ] 15.6 summary
  - [ ] 15.7 Test: removing all modules leaves a working system
  - _Requirements: R16, R18, AC-10_

- [ ] 16. Inspector
  - _Requirements: R17_

- [ ] 17. Acceptance suite
  - One automated test per AC-1 to AC-17
  - _Requirements: all_
