# Collaborative Whiteboard: Implementation Slices

This document breaks down the approved **Design B (Ephemeral-Buffered Collaborative Canvas)** into 9 small, ordered, and independently verifiable slices.

---

## 1. Overview & Dependency Graph

```mermaid
flowchart TD
  S1[Slice 1: Package Scaffold] --> S2[Slice 2: Domain Types & Schemas]
  S2 --> S3[Slice 3: Core AppDefinition Reducer]
  S3 --> S4[Slice 4: Server Runner & Gateway]
  S4 --> S5[Slice 5: Client Adapter & Ephemeral Relay]
  S5 --> S6[Slice 6: SVG Canvas & Shape Tools UI]
  S6 --> S7[Slice 7: Multi-User Cursors & Presence]
  S7 --> S8[Slice 8: History Scrubber & Summary]
  S3 --> S9[Slice 9: End-to-End Audit & Verification]
  S8 --> S9
```

### Slice Summary
1. **Slice 1: Package Scaffold** — Monorepo workspace configuration, tsconfig, and vitest setup.
2. **Slice 2: Domain Types & Schemas** — Plain data models, integer constraints, and action schema parsers.
3. **Slice 3: Core AppDefinition Reducer** — Pure `whiteboardApp` (`initialState`, `validate`, `apply`, `describe`) with element claims.
4. **Slice 4: Server Runner & Gateway** — Standalone Node WebSocket server wiring `@syncengine/rooms` and `@syncengine/gateway`.
5. **Slice 5: Client Adapter & Ephemeral Relay** — Typed `WhiteboardClient` coordinating settled commits and fast ephemeral drag messages.
6. **Slice 6: SVG Canvas & Shape Tools (UI Base)** — React + Vite interactive canvas for creating and moving shapes.
7. **Slice 7: Multi-User Cursors & Presence UI** — Live cursor trails, claimant badges, and participant roster.
8. **Slice 8: History Scrubber, Restore & Summary** — Time travel scrubber, append-only `restore_board` action, and text outline export.
9. **Slice 9: End-to-End Audit & Verification** — Full session export verified by SyncEngine's cryptographic `verifyLog`.

---

## 2. Detailed Slices

---

### Slice 1: Package Scaffold
- **Goal**: Establish the `whiteboard` workspace package with TypeScript project references, dependencies on internal `@syncengine/*` packages, and a passing smoke test.
- **Scope**:
  - Add `"whiteboard"` to `Kiroween-2026/pnpm-workspace.yaml`.
  - Create `Kiroween-2026/whiteboard/package.json`, `tsconfig.json`, and `vite.config.ts`.
  - Explicitly excluded: Any domain logic or UI components.
- **Depends on**: Existing repo root and `@syncengine/*` packages.
- **Files involved**:
  - `Kiroween-2026/pnpm-workspace.yaml`
  - `Kiroween-2026/whiteboard/package.json`
  - `Kiroween-2026/whiteboard/tsconfig.json`
  - `Kiroween-2026/whiteboard/test/smoke.test.ts`
- **Core part**: Ensuring clean workspace resolution of `@syncengine/contracts`, `@syncengine/rooms`, and dev tooling.
- **Done when**: Running the smoke test with Vitest passes and imports `@syncengine/contracts` successfully.
- **Size**: Small.

---

### Slice 2: Domain Types & Action Schemas
- **Goal**: Define the plain JSON data structures for shapes, connectors, claims, and write pure `Schema.safeParse` validators.
- **Scope**:
  - Types for `Shape` (`rectangle`, `ellipse`, `sticky_note`, `connector`), `ElementClaim`, and `WhiteboardState`.
  - Action schemas for: `create_shape`, `move_shape`, `resize_shape`, `label_shape`, `delete_shape`, `restore_shape`, `claim_element`, `release_element`, `restore_board`.
  - Strict integer validation (rejecting floats or NaN).
  - Explicitly excluded: Reducer logic or execution rules.
- **Depends on**: Slice 1.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/domain/types.ts`
  - `Kiroween-2026/whiteboard/src/domain/schemas.ts`
  - `Kiroween-2026/whiteboard/test/schemas.test.ts`
- **Core part**: Enforcing safe integer bounds and rejecting unsafe inputs at the schema boundary.
- **Done when**: Unit tests prove valid action payloads parse successfully and fractional numbers or missing fields are rejected with descriptive messages.
- **Size**: Small.

---

### Slice 3: Core AppDefinition Reducer & Claims Logic
- **Goal**: Implement the pure `whiteboardApp: AppDefinition<WhiteboardState, WhiteboardAction>` fulfilling SyncEngine's contract.
- **Scope**:
  - `initialState`: Empty canvas state.
  - `validate`: Enforces shape existence, role permissions, and cooperative claims (a claimed shape cannot be moved or deleted by another editor).
  - `apply`: Returns fresh immutable state using `@syncengine/datatypes` (`map`, `register`).
  - `describe`: Human-readable action descriptions for blame and logs.
  - Action specs mapping conflict policies (`rebase`) and touched paths (`/shapes/:id`, `/claims/:id`).
  - Explicitly excluded: Network transport, sockets, or UI.
- **Depends on**: Slice 2.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/domain/app.ts`
  - `Kiroween-2026/whiteboard/test/app.test.ts`
- **Core part**: Cooperative claims checking in `validate` and immutable state updates in `apply`.
- **Done when**: Unit tests pass verifying: shape creation, valid move, claim collision rejection (User B blocked from moving User A's claimed shape), and deterministic replay across identical action streams.
- **Size**: Medium.

---

### Slice 4: Server Runner & Gateway Integration
- **Goal**: Implement the standalone Node WebSocket server configuring `createServer(whiteboardApp)` and `@syncengine/gateway`.
- **Scope**:
  - Server builder setup configuring stores (Memory store by default), logical clock, snapshot policy (`everyNEntries(50)`), and role permissions (`host`, `editor`, `observer`).
  - Gateway listener handling WebSocket connections, authentication, room routing, and catch-up streaming.
  - Entrypoint script `src/server/run.ts` listening on a configurable port.
  - Explicitly excluded: Browser UI.
- **Depends on**: Slice 3.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/server/create-server.ts`
  - `Kiroween-2026/whiteboard/src/server/run.ts`
  - `Kiroween-2026/whiteboard/test/server.test.ts`
- **Core part**: Wiring room permissions and the gateway catch-up pipeline.
- **Done when**: An automated integration test opens a room, connects two client transports, submits a shape, and confirms both receive the ordered `EntryMessage` with sequential sequence numbers.
- **Size**: Medium.

---

### Slice 5: Client Adapter & Ephemeral Relay
- **Goal**: Create the client-side `WhiteboardClient` coordinating authoritative ledger submissions and lightweight ephemeral drag messages.
- **Scope**:
  - Wraps `@syncengine/client`'s `createSyncClient`.
  - Exposes typed methods: `createShape`, `startDrag` (claims shape), `sendDragPreview` (ephemeral broadcast), `endDrag` (submits settled `move_shape` and releases claim).
  - Listens to mirror updates and ephemeral presence events.
  - Explicitly excluded: React rendering components.
- **Depends on**: Slice 4.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/client/whiteboard-client.ts`
  - `Kiroween-2026/whiteboard/test/client.test.ts`
- **Core part**: Bridging the ephemeral channel for smooth drags with the authoritative ledger for settled commits.
- **Done when**: Integration test verifies that Client A's drag preview reaches Client B without touching the ledger, and Client A's settled drop commits an entry that updates Client B's mirror.
- **Size**: Small-Medium.

---

### Slice 6: SVG Canvas & Shape Tools (UI Base)
- **Goal**: Implement the React + Vite frontend canvas allowing users to draw, select, move, and edit shapes interactively.
- **Scope**:
  - Interactive SVG canvas supporting pan and zoom.
  - Shape components: Rectangle, Ellipse, Sticky Note (with text input), and Connectors.
  - Toolbar for tool selection (Select, Rectangle, Ellipse, Sticky, Connector, Color).
  - Dragging shapes triggers `startDrag` -> `sendDragPreview` -> `endDrag`.
  - Explicitly excluded: History scrubber and multi-user cursor visuals.
- **Depends on**: Slice 5.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/ui/App.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/Canvas.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/ShapeItem.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/Toolbar.tsx`
  - `Kiroween-2026/whiteboard/index.html`
- **Core part**: Translating pointer events into integer coordinate deltas and rendering SVG geometry from mirror state.
- **Done when**: Launching `pnpm dev` opens the app in a browser; user can create, move, and color shapes on the canvas.
- **Size**: Medium.

---

### Slice 7: Multi-User Cursors & Presence UI
- **Goal**: Render real-time cursor positions, participant badges, and active shape claim indicators.
- **Scope**:
  - Transmit local cursor `(x, y)` over ephemeral channel on mouse move.
  - Render other participants' cursor overlays with user names and assigned colors.
  - Render a visual "claimed / in use" highlight and badge on shapes currently held by other users.
  - Participant roster showing connected users and their active role (`host`, `editor`, `observer`).
  - Explicitly excluded: History scrubbing.
- **Depends on**: Slice 6.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/ui/components/Cursors.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/PresenceBar.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/ClaimBadge.tsx`
- **Core part**: Overlaying ephemeral cursors and peer drag positions smoothly on top of the canvas without lag.
- **Done when**: Two browser windows open to the same room show each other's live mouse pointers and show a locked highlight when one window drags a shape.
- **Size**: Small-Medium.

---

### Slice 8: History Scrubber, Restore & Summary
- **Goal**: Implement the time-travel history scrubber slider, append-only board restoration, and plain-text diagram outline export.
- **Scope**:
  - Slider allowing the user to scrub back to any sequence `seq <= headSeq`.
  - Canvas renders the historical state at that sequence using `syncClient.requestReplay(seq)`.
  - "Restore Canvas to This Point" button for hosts: appends a `restore_board` action setting canvas back to historical state.
  - Diagram outline summarizer (`src/domain/summary.ts`) exporting text outline of shapes and connections.
- **Depends on**: Slice 7.
- **Files involved**:
  - `Kiroween-2026/whiteboard/src/ui/components/Scrubber.tsx`
  - `Kiroween-2026/whiteboard/src/ui/components/SummaryModal.tsx`
  - `Kiroween-2026/whiteboard/src/domain/summary.ts`
- **Core part**: Non-destructive time travel and append-only state restoration preserving the tamper-evident chain.
- **Done when**: Host scrubs to seq 5, clicks "Restore", and a new action is committed at head sequence bringing the board back to seq 5's state.
- **Size**: Small-Medium.

---

### Slice 9: End-to-End Audit & Verification
- **Goal**: Validate that exported whiteboard logs pass SyncEngine's cryptographic `verifyLog` pipeline and reject tampered entries.
- **Scope**:
  - Automated integration test simulating a full whiteboard session.
  - Export log to string and pass into `verifyLog(exportedLog, whiteboardApp)`.
  - Verify that altering any single byte in an entry's payload causes verification to fail at that exact sequence number.
- **Depends on**: Slices 3, 4, 8.
- **Files involved**:
  - `Kiroween-2026/whiteboard/test/verify.test.ts`
- **Core part**: Proving full end-to-end cryptographic tamper-evidence and replayability.
- **Done when**: The test suite runs and `verifyLog` successfully passes on genuine logs and fails on tampered logs.
- **Size**: Small.

---

## 3. Open Risks
1. **Network Disconnect during Active Drag**: If a client drops connection while holding a claim, the claim must not lock the shape indefinitely. We will ensure the host role can override claims or the server releases claims when a session drops.
2. **Pnpm Environment**: If local pnpm is not globally installed, commands will run through `npx pnpm` or npm.

---

## 4. Next Step
The slices are ordered and ready. The next recommended step according to the workflow is **/slice-predict** for **Slice 1 (Package Scaffold)**.
