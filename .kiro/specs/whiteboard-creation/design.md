# Design Document

## Overview

The whiteboard ships as the `@syncengine/whiteboard` workspace package (`whiteboard/`), built on the generic `@syncengine/*` event-sourcing stack rather than owning its own networking or storage. It has four layers, matching the four areas named in the requirements introduction:

1. **Domain** (`whiteboard/src/domain/`): `whiteboardApp`, a pure `AppDefinition<WhiteboardState, WhiteboardAction>` plus its action schemas and the `generateDiagramOutline` summary. This is the only place board rules live, and it has no knowledge of WebSockets, React or the DOM.
2. **Server** (`whiteboard/src/server/`): `createWhiteboardServer` wires `whiteboardApp` into a SyncEngine `Server` (in-memory `LogStore`/`SnapshotStore`, SHA-256 hashing, a 7-day room lease, snapshot every 50 entries); `createRoomAuthenticator` maps join credentials to a role by secret key; `startWhiteboardServer` opens a `ws` `WebSocketServer` and a SyncEngine `gateway` on top.
3. **Client** (`whiteboard/src/client/`): `createWhiteboardClient` wraps `@syncengine/client`'s `createSyncClient` with typed action helpers, a peer-presence/cursor/ghost-preview store fed by ephemeral messages, and `BoardHistory`, a blame-index-backed log of who changed what.
4. **UI** (`whiteboard/src/ui/`): a React 19 + Vite SPA — `App.tsx` resolves room access, holds the mirrored state, and wires keyboard/clipboard shortcuts; `Canvas.tsx` is the SVG pointer-event surface; the other components under `ui/components/` render the toolbar, properties panel, presence bar, scrubber, summary modal, share dialog and shape history card; `ui/air/` adds the optional hand-gesture input mode.

The design below describes the system **as implemented**, cross-referenced to the file and, where useful, the function that satisfies each requirement. No source file is changed by this document. It follows `.kiro/steering/project-principles.md`: the log is the source of truth, `validate`/`apply` are deterministic (no wall clock, randomness or floats), rejected actions are never logged, and the whiteboard depends on `@syncengine/contracts` ports (`AppDefinition`, `Authenticator`, `Clock`, `LogStore`, `SnapshotStore`, `Transport`, `Scheduler`, `BackoffPolicy`) rather than reaching into sibling packages' internals.

## Architecture

### System context

```mermaid
flowchart TB
  subgraph Browser["Browser (whiteboard/src/ui)"]
    App["App.tsx\n(access, name, keyboard/clipboard)"]
    Canvas["Canvas.tsx\n(SVG pointer surface)"]
    AirMode["ui/air\n(hand-gesture input)"]
    Client["whiteboard-client.ts\n(createWhiteboardClient)"]
    SyncClient["@syncengine/client\nSyncClient"]
    App --> Canvas
    AirMode -- "synthetic PointerEvents" --> Canvas
    Canvas --> Client
    Client --> SyncClient
  end

  subgraph Node["Node process (whiteboard/src/server)"]
    Gateway["@syncengine/gateway\ncreateGateway"]
    RoomAuth["room-auth.ts\ncreateRoomAuthenticator"]
    Server["@syncengine/rooms\nServer (createServer)"]
    App2["domain/app.ts\nwhiteboardApp"]
    LogStore["in-memory LogStore"]
    SnapStore["in-memory SnapshotStore"]
    Gateway --> RoomAuth
    Gateway --> Server
    Server --> App2
    Server --> LogStore
    Server --> SnapStore
  end

  SyncClient <-- "ws:// / wss://\n@syncengine/transport" --> Gateway
```

### Request flow for an authoritative action (e.g. `move_shape`)

```mermaid
sequenceDiagram
  participant UI as Canvas.tsx
  participant WC as WhiteboardClient
  participant SC as SyncClient
  participant GW as Gateway
  participant SRV as Server (rooms)
  participant APP as whiteboardApp
  participant LOG as LogStore

  UI->>WC: moveShape(id, dx, dy)
  WC->>SC: submit({type:"move_shape", payload})
  SC->>GW: action message (actionId, baseSeq)
  GW->>SRV: enqueue on room mailbox
  SRV->>SRV: permissions, rate limit, dedupe
  SRV->>SRV: conflict resolver (rebase policy)
  SRV->>APP: validate(state, action, ctx)
  APP-->>SRV: ok | reject(message)
  alt ok
    SRV->>APP: apply(state, action, ctx)
    SRV->>LOG: append entry (hash chained)
    SRV-->>GW: ack + broadcast entry
    GW-->>SC: entry (all joined connections)
    SC-->>WC: onChange(state, seq, entry, before)
    WC-->>UI: mirrored state updates
  else reject
    SRV-->>GW: reject(code, message)
    GW-->>SC: reject
    Note over LOG: entry never written (Requirement 2.11)
  end
```

### Drag lifecycle (Requirement 11)

```mermaid
sequenceDiagram
  participant U as User
  participant C as Canvas.tsx
  participant WC as WhiteboardClient
  participant Peers as Other clients

  U->>C: pointerdown on shape (Select tool)
  C->>WC: startDrag(id) = submit claim_element
  loop while pointer moves
    C->>WC: sendDragPreview(id, x, y) (throttled 1/120ms)
    WC->>Peers: ephemeral drag_preview (not logged)
  end
  U->>C: pointerup
  alt moved
    C->>WC: endDrag(id, dx, dy)
    WC->>WC: sendEphemeral(drag_end)
    WC->>WC: submit move_shape(total offset)
    WC->>WC: submit release_element
  else did not move
    C->>WC: endDrag(id, 0, 0)
    WC->>WC: submit release_element only
  end
```

### Package dependencies

The whiteboard depends only on `@syncengine/*` ports and two pinned libraries behind existing adapters (`ws` in the engine's transport, `@mediapipe/tasks-vision` for Air Mode, used only in the browser bundle):

```
whiteboard/domain   -> @syncengine/contracts
whiteboard/server   -> @syncengine/rooms, gateway, transport, store, replay, canonical, contracts
whiteboard/client   -> @syncengine/client, canonical, transport, blame, contracts
whiteboard/ui       -> whiteboard/{domain,client,server types}, react, @mediapipe/tasks-vision
```

This mirrors `docs/architecture.md`'s package map: `rooms` is the composition root the server builder uses, `gateway` depends only on `contracts`/`transport`, and `client` depends on `contracts`/`transport`. The whiteboard adds no new SyncEngine packages; it is a leaf application package.

### Deployment

`whiteboard/Dockerfile` builds the server (`tsc -b` over the referenced `@syncengine/*` packages, then the whiteboard package) into a `node:24` runtime image that runs `dist/server/run.js` (Requirement 9.8). `whiteboard/infra/*.tf` provisions one EC2 instance (`main.tf`) running the compiled server under `systemd` (`whiteboard.service`) behind Caddy (`caddy.service`) for automatic HTTPS/WSS on a `<ip>.sslip.io` domain, serving the built SPA (`dist-web/`, including `/wasm/` and `/models/` for Air Mode) as static files, with an optional CloudFront distribution in front (Requirement 9.9).

## Components and Interfaces

### Domain: `whiteboardApp` (`src/domain/app.ts`, `types.ts`, `schemas.ts`)

- `whiteboardApp: AppDefinition<WhiteboardState, WhiteboardAction>` — `id: "whiteboard"`, `version: 4`. Implements `initialState`, `validate`, `apply`, `describe`, and an `actions` map giving each of the 10 action types a `schema` (from `whiteboardSchemas`), a conflict `policy` (`"rebase"` for everything except `restore_board`'s `"strict"`), and a `paths` function naming the state paths it touches (`/shapes/:id` or `/claims/:id`, `/` for `restore_board`). SyncEngine's conflict resolver and blame index use `paths` to decide whether a concurrent action must be rebased or rejected, and `BoardHistory` (below) re-derives per-shape history from the same paths through `@syncengine/blame`.
- `isClaimActive(claim, ctx)` — exported pure predicate, `ctx.time - claim.time <= CLAIM_TTL` (60 000 ms). Used both inside `validate` (server-side enforcement) and by the UI (`Canvas.tsx`, `App.tsx`) to decide whether to still show a lock badge — the same rule drives both, so the two can never disagree except by clock skew between "now" (client) and the claim's logged time.
- `canModifyShape(state, id, ctx)` — private helper used by `move_shape`, `resize_shape`, `label_shape`, `style_shape`, `delete_shape` validation: shape must exist, and if it carries an active claim by someone other than `ctx.actor` and `ctx.role !== "host"`, the action is refused naming the claimant.
- Schemas in `schemas.ts` are hand-written `Schema.safeParse` implementations (no external validation library; this module is small enough that the project's "do not hand-roll general-purpose primitives" rule does not apply to straightforward object-shape checks). `restoreBoardSchema` re-runs `createShapeSchema` over every entry of `snapshotState.shapes` and `snapshotState.deletedShapes` and checks the map key equals `shape.id` — this is the fix for the "restore_board accepts invalid shapes" defect tracked in `whiteboard-must-fix-bugs`, and Requirement 2.10 now encodes it directly.
- `generateDiagramOutline(state)` / `getDiagramStats(state)` (`summary.ts`) — pure functions over `WhiteboardState` producing the Requirement 15 outline and its counts.

### Server: `createWhiteboardServer`, `startWhiteboardServer`, `createRoomAuthenticator`

- `createWhiteboardServer(options?)` (`create-server.ts`) builds a `@syncengine/rooms` `Server<WhiteboardState, WhiteboardAction>` via its builder: `.clock()`, `.store()`, `.snapshotStore()`, `.snapshotPolicy(everyNEntries(50))`, `.hashAlgorithm(createSha256())`, `.permissions(WHITEBOARD_PERMISSIONS)`, `.leaseTtl(7 days)`. Every one of those is an injected port with an in-memory default, so tests substitute a `FakeClock`/`FakeTransport` from `@syncengine/test-kit` without touching real time or sockets (Requirement 9.2, 9.3).
- `WHITEBOARD_PERMISSIONS: Permissions` — `host: ["*"]`; `editor`: every action except `restore_board`; `observer: []`. Enforced by the engine's permission middleware before `validate` ever runs, so an observer's action is rejected before it reaches `whiteboardApp` (Requirement 6.1–6.3).
- `startWhiteboardServer(options?)` (`run.ts`) reads `PORT`/`HOST` from the environment (defaults 8080 / `0.0.0.0`), builds a `ws` `WebSocketServer`, wraps it in `@syncengine/transport`'s `createWsServerTransport`, and connects a `@syncengine/gateway` `createGateway({ server, store, transport, authenticator })`. `close()` stops the gateway, then the `ws` server, then the SyncEngine server (Requirement 9.1, 9.7).
- `createRoomAuthenticator(): Authenticator` (`room-auth.ts`) is the `Authenticator` port implementation (`packages/contracts/src/auth.ts`). Its state is a `Map<RoomId, RoomKeys>` closed over per server instance — nothing module-level or global, so two servers (or two tests) never share rooms. `parse()` validates the join `credentials` JSON (`name`, `key`, optional `create: {editorKey, viewerKey}`), trims and bounds the name to 1–32 characters, and validates every key against `h_|e_|v_<uuid>` patterns. `authenticate()` registers `create`'s keys only for a room the map does not yet know, then matches `key` against the room's host/editor/observer key with `sameKey` (`timingSafeEqual` after a length check) and returns `{actor: trimmedName, role}`. Unmatched rooms or keys `refuse(reason)` by throwing, which the gateway turns into a join `reject` carrying that reason (Requirement 7.2–7.10).

### Client: `createWhiteboardClient`, `BoardHistory`

- `WhiteboardClient` (`whiteboard-client.ts`) wraps a `SyncClient<WhiteboardState>` from `@syncengine/client`, built with `createWsClientTransport` (or an injected `transport`/`createTransport` for tests), `rngForEntry` keyed by room and seq for any seeded randomness the app might need, and `newActionId` defaulting to `crypto.randomUUID()` (Requirement 18.5, 18.6). It exposes:
  - Authoritative actions: `createShape`, `moveShape`, `resizeShape`, `labelShape`, `styleShape`, `deleteShape`, `restoreShape`, `claimElement`, `releaseElement`, `restoreBoard` — each a thin `client.submit({type, payload})`, rounding any coordinate/offset with `Math.round` before it leaves the browser (Requirement 11.8).
  - Drag helpers: `startDrag` (= `claimElement`), `endDrag(id, dx, dy)` (sends `drag_end`, then `move_shape` only if the offset is non-zero, then always `release_element`), `cancelDrag` (sends `drag_end` then `release_element`).
  - Ephemeral senders: `sendCursor`, `sendPresencePing`, `sendPresenceLeave`, `sendDragPreview`, each building a `WhiteboardEphemeralPayload` and calling `client.sendEphemeral` — none of these touch the log (Requirement 10.9, 11.2).
  - Peer state: `getPeerCursors()`, `getPeerPresence()`, `getPeerDragPreviews()` — maps kept up to date by the `onEphemeral` listener installed in the factory, which also purges a shape's ghost preview once its claim is gone (`onChange` listener).
  - `onJoinRefused(listener)` — a transport-level watcher (`watchedTransport`) that sniffs `reject` messages for `actionId === "join"` without altering what the underlying `SyncClient` sees, because the sync client itself has no join-reject callback; this is how `App.tsx` shows "Can't join this canvas" (Requirement 7.13).
  - `history: BoardHistory` — see below.
- `BoardHistory` (`board-history.ts`) wraps a `@syncengine/blame` `BlameIndex`. `record(entry, before, after)` is called from the client's `onChange` listener for every applied log entry; it stores a `BoardStep` (`seq`, `actor`, `type`, `time`, optional `shapeKind`) and feeds the entry to the blame index. `shapeHistory(shape, at?)` collects every blame-indexed path under `/shapes/<id>` and its fields, maps each changed `seq` back to its `BoardStep`, sorts newest first, and drops `claim_element`/`release_element` steps via the `NOT_EDITS` set (Requirement 14.9, 14.10). `describeStep`/`changeName` are pure formatting helpers reused by the Scrubber and the `ShapeInfoCard`.

### UI components (`src/ui/`)

| Component | Responsibility | Key requirements |
|---|---|---|
| `App.tsx` | Resolves room access (`resolveAccess`) from the URL and `localStorage`; name prompt; owns the mirrored `state`/`headSeq`/`connectionState`; wires keyboard shortcuts, clipboard copy/cut/paste; drives selection, style, scrubber and restore flows | 7, 8.3–8.4, 13.3, 13.8–13.11, 14 |
| `Canvas.tsx` | SVG pointer surface: pan/zoom, drawing tools, drag/resize/connector/eraser/marquee state machines, text editing, pending-shape overlay (`holdUntilApplied`) so a shape does not flash back before the server confirms it | 11, 12, 13.1–13.2, 13.4–13.7 |
| `ShapeItem.tsx` | Renders one shape (including the legacy sticky-note `<textarea>` with its own local draft/debounce) and its resize handles/connector anchors/claim badge | 3, 4, 5.10, 12.8, 12.16, 13.12 |
| `Toolbar.tsx` | Tool buttons with shortcuts (`TOOLS`), zoom controls, scrubber/summary/Air-Mode toggles | 12.1 |
| `PropertiesPanel.tsx` | Stroke/background colour, stroke width/style, opacity controls; duplicate/delete buttons | 13.1–13.4 |
| `PresenceBar.tsx`, `Cursors.tsx`, `GhostPreview.tsx` | Render `PeerPresence`/`PeerCursor`/`PeerDragPreview` maps from the client | 10 |
| `Scrubber.tsx` | History slider, step label, Restore button (host only) | 14.1–14.8 |
| `ShapeInfoCard.tsx` | Per-shape created-by/last-changed summary and expandable history list, using `BoardHistory` | 14.9–14.10 |
| `SummaryModal.tsx` | Renders `generateDiagramOutline(state)` with copy-to-clipboard | 15 |
| `ShareDialog.tsx` | Shows the editor/viewer `inviteLink`s with copy buttons | 8.1–8.2 |
| `Gate.tsx` | `NamePrompt` and `Notice` (used for "Can't open this canvas" / "Can't join this canvas") | 7.12–7.14 |
| `AirModeOverlay.tsx` + `ui/air/*` | Hand-gesture input mode | 17 |

`ui/types.ts` holds every pure, UI-side geometry/data function used by `Canvas.tsx` and by the correctness properties below: `resizeBox`, `dragBox`, `shapesInBox`, `connectorEnds`, `anchorPoint`, `hitTestShape`, `distToSegmentSquared`, `copyShapes`, `toClipboard`/`fromClipboard`, `inviteLink`, `newCanvasKeys`, `roleFromKey`, `colorFor`, `passesThrottle`, `connectorStep`, `styleOf`, `isTypingInField`, `isClick`.

### Air Mode (`src/ui/air/`)

- `air-math.ts` — pure functions over MediaPipe `Landmark[]`: `calculateNormalizedPinch`, `evaluatePinchHysteresis` (engage < 0.24, release < 0.36 of palm span), `fingerExtension`, `getExtendedFingers`, `isOpenPalmGesture`, `isFistGesture`, and `classifyPose(landmarks, previous)` which orders the checks fist → pinch → open-palm → index-up (point/click, with the previous-frame's pose breaking the point/click hysteresis) → hover. `PoseFilter` requires a new pose to hold for `POSE_CONFIRM_FRAMES[pose]` consecutive frames before it becomes the stable pose, and reports `settling` while the cursor should hold still. `CursorStabilizer`/`OneEuroFilter`/`applyEma`/`applyAdaptiveEma` smooth the mapped screen point.
- `useAirTracking(enabled)` — the React hook: loads `FilesetResolver`/`HandLandmarker` from `/wasm` and `/models/hand_landmarker.task`, falling back to the MediaPipe CDN only if the local path fails to load (Requirement 17.7); requests `getUserMedia`; runs inference at ≤30 fps; drives `PoseFilter` and `AirPointerDispatcher`; reports `status` (`off | loading_model | requesting_camera | ready | tracking | error`) and `error` for the overlay to render (Requirement 17.6).
- `AirPointerDispatcher` (`air-dispatcher.ts`) — a small state machine that turns `(x, y, pose)` into synthetic `PointerEvent`/`MouseEvent` dispatches on `document.elementFromPoint`, so the Canvas sees ordinary pointer events (Requirement 17.5): pinch ⇒ pointerdown/move/up with a dead zone before the press is considered "moved"; pan (open palm) ⇒ a synthetic middle-button press/move/release; click (middle finger raised right after point) ⇒ pointerdown this frame, pointerup + `click` the next; dwell (holding over a clickable element) ⇒ click after `dwellThresholdMs`, exposed as `dwellProgress`; `lost(deltaMs)`/`reset()` release any held press or pan without a click once `lostGraceMs` has elapsed or Air Mode turns off (Requirement 17.2–17.4).

## Data Models

```ts
// whiteboard/src/domain/types.ts (summarized)
type GeometricShapeKind = "rectangle" | "ellipse" | "sticky_note" | "text" | "freedraw";
type ShapeKind = GeometricShapeKind | "connector";
type StrokeStyle = "solid" | "dashed" | "dotted";

interface ShapeStyle {
  strokeColor?: string;        // "#rrggbb" | "transparent"
  strokeWidth?: number;        // integer 1..20
  strokeStyle?: StrokeStyle;
  opacity?: number;            // integer 0..100
}

interface BaseShape extends ShapeStyle {
  id: string; kind: GeometricShapeKind;
  x: number; y: number; width: number; height: number;   // safe integers; width/height > 0
  color: string;                                          // fill, "#rrggbb" | "transparent"
  label?: string;
  points?: { x: number; y: number }[];                    // freedraw only, integers relative to (x, y)
  createdAt: LogicalTime; createdBy: ActorId;              // stamped by apply(), never client-supplied
}

interface ConnectorShape extends Omit<BaseShape, "kind"> {
  kind: "connector";
  fromShapeId: string; toShapeId: string;
  fromAnchor?: AnchorSide; toAnchor?: AnchorSide;          // "top" | "right" | "bottom" | "left"
  style?: "solid" | "dashed";
}

type Shape = BaseShape | ConnectorShape;

interface ElementClaim { actor: ActorId; seq: Seq; time: LogicalTime; }

interface WhiteboardState {
  shapes: Record<string, Shape>;
  claims: Record<string, ElementClaim>;
  deletedShapes: Record<string, Shape>;
}

type WhiteboardAction =
  | { type: "create_shape"; payload: { shape: Shape } }
  | { type: "move_shape"; payload: { id: string; dx: number; dy: number } }
  | { type: "resize_shape"; payload: { id: string; width: number; height: number; x?: number; y?: number } }
  | { type: "label_shape"; payload: { id: string; label: string } }
  | { type: "style_shape"; payload: ShapeStyle & { id: string; color?: string } }
  | { type: "delete_shape" | "restore_shape" | "claim_element" | "release_element"; payload: { id: string } }
  | { type: "restore_board"; payload: { targetSeq: number; snapshotState: WhiteboardState } };
```

Supporting, non-logged models:

- **Join credentials** (`server/room-auth.ts`): `{ name: string; key: string; create?: { editorKey: string; viewerKey: string } }`, sent as the single `credentials` string on the SyncEngine join message.
- **Room keys** (`ui/types.ts: CanvasKeys`): `{ hostKey, editorKey, viewerKey }`, each `h_`/`e_`/`v_` + a `crypto.randomUUID()` UUID; generated in the creator's browser and kept in `localStorage["wb:host:<roomId>"]`, never sent to the server except inside join credentials.
- **Ephemeral payloads** (`client/whiteboard-client.ts: WhiteboardEphemeralPayload`): a discriminated union — `cursor {x, y, actor, color?}`, `drag_preview {id, x, y, actor}`, `drag_end {id, actor}`, `presence_ping {actor, color?}`, `presence_leave {actor}` — validated at the boundary by `isWhiteboardEphemeralPayload` and never written to the log.
- **BoardStep** (`client/board-history.ts`): `{ seq, actor, type, time, shapeKind? }`, derived per log entry for the Scrubber and `ShapeInfoCard`.
- **Clipboard payload** (`ui/types.ts`): `{ type: "syncengine-whiteboard/shapes"; shapes: Shape[] }`, round-tripped through `toClipboard`/`fromClipboard`.

State machine for a `WhiteboardState.shapes[id]` entry across its lifecycle:

```mermaid
stateDiagram-v2
  [*] --> Live: create_shape
  Live --> Live: move_shape / resize_shape / label_shape / style_shape
  Live --> Deleted: delete_shape (claim cleared)
  Deleted --> Live: restore_shape
  Live --> Live: restore_board (snapshot may re-add any id)
  Deleted --> [*]: (never purged; retained for restore)
```

A shape's `claims[id]` entry is independent of the above: it is written by `claim_element`, renewed by `move_shape` from the holder, and removed by `release_element`, `delete_shape`, or any accepted `restore_board` (which clears every claim).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

The prework above classified roughly 160 acceptance criteria. Many describe fixed UI branches, one-time configuration, or infrastructure that is better proven with example/smoke/integration tests (see Testing Strategy). The properties below cover every acceptance criterion the prework marked `PROPERTY`, after a reflection pass that merged properties implied by, or subsumed by, a broader one — for example, the five-action "shape must exist" rule (3.5) merges with the identical rule inside `claim_element` (5.2); the active-claim block (5.3), the host override (5.4) and the TTL-expiry carve-out (5.5) are one property about when a guarded action on a claimed shape succeeds; and the two clipboard requirements (13.5, 13.7) merge with the explicit round-trip requirement (16.9) into a single round-trip property.

**Domain reducer (`whiteboardApp`)**


### Property 1: Creation adds and stamps the shape

For any valid `Shape` payload and any validation context, applying `create_shape` results in `state.shapes[shape.id]` equal to the payload with `createdAt` and `createdBy` replaced by the context's `time` and `actor`.

**Validates: Requirements 1.1, 1.2**

### Property 2: Duplicate shape ids are rejected

For any state already containing a shape at `id`, a `create_shape` action naming that same `id` is rejected with a message naming the duplicate id, and the state is unchanged.

**Validates: Requirements 1.3**

### Property 3: Connectors require both endpoints to exist

For any `create_shape` payload for a `connector` whose `fromShapeId` or `toShapeId` is absent from `state.shapes`, the action is rejected naming the missing shape.

**Validates: Requirements 1.4**

### Property 4: Creating over a deleted id clears it from the deleted pool

For any state where `id` is a key of `deletedShapes` but not of `shapes`, accepting a `create_shape` with that `id` removes `id` from `deletedShapes` as well as adding it to `shapes`.

**Validates: Requirements 1.5**

### Property 5: Shape-targeted actions require the shape to exist

For any of `move_shape`, `resize_shape`, `label_shape`, `style_shape`, `delete_shape` or `claim_element`, and any `id` absent from `state.shapes`, the action is rejected with a message naming the missing shape, and the state is unchanged.

**Validates: Requirements 3.5, 5.2**

### Property 6: Move applies an integer delta

For any existing shape and any safe-integer `dx`/`dy`, accepting `move_shape` sets the shape's `x`/`y` to `x + dx`/`y + dy` and changes no other field.

**Validates: Requirements 3.1**

### Property 7: Resize sets size and only the supplied position

For any existing shape and any valid `resize_shape` payload, accepting it sets `width`/`height` to the payload's values, sets `x`/`y` to the payload's values when present, and otherwise leaves `x`/`y` unchanged.

**Validates: Requirements 3.2**

### Property 8: Label sets the shape's label verbatim

For any existing shape and any string `label` (including empty and containing arbitrary Unicode), accepting `label_shape` sets the shape's `label` to exactly that string.

**Validates: Requirements 3.3**

### Property 9: Style changes touch only the supplied fields

For any existing shape and any `style_shape` payload, accepting it changes exactly the fields present in the payload (`color`, `strokeColor`, `strokeWidth`, `strokeStyle`, `opacity`) and leaves every other field of the shape, including style fields absent from the payload, unchanged.

**Validates: Requirements 3.4**

### Property 10: Delete and restore are inverses, and delete clears the claim

For any existing shape, possibly carrying a claim, accepting `delete_shape` moves it from `shapes` to `deletedShapes` and removes its claim; accepting `restore_shape` on that same id then moves it back to `shapes` unchanged, with `shapes`, `claims` and `deletedShapes` otherwise exactly as before the delete.

**Validates: Requirements 4.1, 4.2**

### Property 11: Restoring an id not in the deleted pool is rejected

For any `id` absent from `deletedShapes`, `restore_shape` is rejected naming that id, and the state is unchanged.

**Validates: Requirements 4.3**

### Property 12: Deleting a shape also removes connectors that depend on it

For any set of shapes and connectors and any selection to delete, the complete set of ids actually removed is the selection closed over "any connector whose `fromShapeId` or `toShapeId` is being removed" — no connector is left pointing at a shape that no longer exists after the deletion.

**Validates: Requirements 4.4**

### Property 13: Claiming records the actor, sequence and time

For any existing, unclaimed-or-claimable shape and any validation context, accepting `claim_element` sets `claims[id]` to `{ actor: ctx.actor, seq: ctx.seq, time: ctx.time }`.

**Validates: Requirements 5.1**

### Property 14: A guarded action succeeds exactly when no other active, non-overridden claim blocks it

For any shape, any of `claim_element`, `move_shape`, `resize_shape`, `label_shape`, `style_shape` or `delete_shape`, and any existing claim on that shape: the action is rejected (naming the claimant) if and only if the claim's actor differs from `ctx.actor`, the acting role is not `host`, and the claim's age (`ctx.time - claim.time`) is no more than `CLAIM_TTL`. Equivalently, the action is always accepted when the claim is the actor's own, when the actor is the host, or when the claim is older than `CLAIM_TTL`.

**Validates: Requirements 5.3, 5.4, 5.5**

### Property 15: Moving a held shape renews its claim

For any shape claimed by `ctx.actor`, accepting `move_shape` on it updates the claim's `seq` and `time` to the current context's values while leaving its `actor` unchanged; a `move_shape` from any other actor leaves that claim as it was.

**Validates: Requirements 5.6**

### Property 16: Release clears, no-ops, or is refused by the documented rule

For any shape and any `release_element` action: if the shape carries no claim, the state is unchanged and the action succeeds; if it carries a claim held by `ctx.actor` or the actor is `host`, the claim is removed; otherwise the action is rejected naming the claim's holder and the state is unchanged.

**Validates: Requirements 5.7, 5.8, 5.9**

### Property 17: The claim's displayed lock state tracks `isClaimActive` exactly

For any claim and any "now" time, the UI shows the lock badge and "not allowed" cursor for that claim if and only if `isClaimActive(claim, { time: now })` is true and the claim's actor is not the viewing user.

**Validates: Requirements 5.10**

### Property 18: Restoring the board is gated on host role and snapshot validity

For any `restore_board` action, it is accepted if and only if the acting role is `host` and every entry of the payload's `snapshotState.shapes` and `snapshotState.deletedShapes` independently satisfies the `create_shape` schema with its map key equal to its `id`; any non-host submission, or any host submission naming an internally invalid or mis-keyed snapshot entry, is rejected naming the offending actor or entry.

**Validates: Requirements 2.10, 6.4, 6.5**

### Property 19: Accepting a restore fully replaces shapes and deleted shapes and clears every claim

For any accepted `restore_board`, the resulting `shapes` and `deletedShapes` equal exactly the payload's `snapshotState.shapes` and `snapshotState.deletedShapes`, and `claims` is empty, regardless of what the state held immediately before.

**Validates: Requirements 6.6**

**Action payload schemas**


### Property 20: `create_shape` accepts exactly well-formed shapes

For any object, the `create_shape` schema accepts it as a payload if and only if `shape.id` is a non-empty string, `shape.kind` is one of the six known kinds, `x`/`y`/`width`/`height` are safe integers with `width > 0` and `height > 0`, `color` is a non-empty string, any style fields present satisfy their documented ranges, a `connector` additionally has non-empty `fromShapeId`/`toShapeId` and, if present, `fromAnchor`/`toAnchor`/`style` from their closed sets, and a `freedraw` shape's `points`, if present, are all integer `{x, y}` pairs.

**Validates: Requirements 2.1, 2.2, 2.3, 2.4, 2.5**

### Property 21: `move_shape`/`resize_shape` require safe-integer numeric fields

For any payload, `move_shape` is accepted if and only if `id` is a non-empty string and `dx`/`dy` are safe integers; `resize_shape` is accepted if and only if `id` is a non-empty string, `width`/`height` are positive safe integers, and any present `x`/`y` are safe integers.

**Validates: Requirements 2.6, 2.7**

### Property 22: Style fields obey their documented ranges wherever they appear

For any object carrying any of `color`/`strokeColor` (must be `#rrggbb` or `"transparent"`), `strokeWidth` (safe integer 1–20), `strokeStyle` (`solid`/`dashed`/`dotted`) or `opacity` (safe integer 0–100), the schema that checks it (inside `create_shape` or `style_shape`) accepts the object only when every present such field is within its range; a `style_shape` payload carrying none of `color`, `strokeColor`, `strokeWidth`, `strokeStyle`, `opacity` is always rejected.

**Validates: Requirements 2.8, 2.9**

### Property 23: A rejected action is never written to the Log

For any action that fails its schema or `validate`, submitting it leaves the Log's length and every existing entry unchanged.

**Validates: Requirements 2.11**

**Room authentication and sharing**


### Property 24: The first host join registers the room's three keys

For any room id unknown to the authenticator and any join carrying valid `create.editorKey`/`create.viewerKey` alongside a valid host `key`, that join succeeds as `host`, and the authenticator subsequently treats that host key, the given editor key and the given viewer key as the room's three keys.

**Validates: Requirements 7.2**

### Property 25: A matching key grants its role with the trimmed name, regardless of name prefix

For any registered room, any of its three keys, and any name (including one beginning with `host` or `observer`), a join using that key and name succeeds with the role matching the key (host/editor/observer for the host/editor/viewer key) and an actor id equal to the name trimmed of surrounding whitespace.

**Validates: Requirements 7.3, 7.9**

### Property 26: Unregistered rooms and non-matching keys are refused by reason, and stale creation keys are ignored

For any join naming a room the authenticator does not know and carrying no `create` keys, the join is refused with "canvas not found"; for any join naming a known room with a key matching none of its three keys, the join is refused with "invalid invite link"; for any join naming a known room that also carries `create` keys, those keys are ignored and the room's original three keys still apply.

**Validates: Requirements 7.5, 7.6, 7.8**

### Property 27: Malformed join credentials are refused as "invalid credentials"

For any credentials string that is not valid JSON, or whose parsed `name` trims to a length of 0 or more than 32, or whose `key` (or, when creating, `editorKey`/`viewerKey`) does not match the `h_`/`e_`/`v_` + UUID pattern, the join is refused with "invalid credentials".

**Validates: Requirements 7.7**

### Property 28: Room keys never appear outside the authenticator's own key comparison

For any session using any of a room's three keys, none of the three key strings appears as a substring of any resulting actor id, exported log entry, or server console output.

**Validates: Requirements 7.10**

### Property 29: An invite link carries exactly the given room and key on the app's own origin

For any base origin/path, room id and key, `inviteLink(base, roomId, key)` returns a URL whose origin and path equal `base`'s, and whose query string is exactly `room=<roomId>&invite=<key>`.

**Validates: Requirements 8.2**

**Server configuration**


### Property 30: A snapshot is taken on exactly every 50th accepted entry

For any sequence of `N` accepted actions submitted to a server using the default snapshot policy, the number of snapshots taken equals `floor(N / 50)`, one immediately after each such entry.

**Validates: Requirements 9.4**

**Client, presence and drag ephemeral behavior**


### Property 31: Every coordinate or offset the client sends is rounded to an integer

For any real-number `x`/`y`/`dx`/`dy` passed to `sendCursor`, `sendDragPreview`, `moveShape`, `resizeShape` or `endDrag`, the value actually transmitted equals `Math.round` of the input.

**Validates: Requirements 10.1, 11.8**

### Property 32: A presence-leave removes exactly that actor's cursor and presence entries

For any set of tracked peer cursors and presence entries and any `presence_leave` naming one of them, after processing it that actor's entries are absent from both maps and every other actor's entries are unchanged.

**Validates: Requirements 10.5**

### Property 33: A ghost drag preview exists exactly while a claim's drag is live

For any shape id, a `drag_preview` message creates or updates its entry in the peer-drag-preview map; a subsequent `drag_end` for that id, or the shape's claim becoming absent from the mirrored state, removes it.

**Validates: Requirements 10.7, 10.8**

### Property 34: No ephemeral traffic ever changes the Log

For any sequence of `cursor`, `drag_preview`, `drag_end`, `presence_ping` or `presence_leave` sends during a drag or otherwise, the Log's length is unchanged throughout.

**Validates: Requirements 10.9, 11.2**

### Property 35: Ephemeral sends are throttled to at most one per 120 ms

For any sequence of send attempts with their timestamps, `passesThrottle(lastSentAt, now)` allows a send if and only if `now - lastSentAt >= 120`.

**Validates: Requirements 10.10**

### Property 36: A malformed ephemeral payload is ignored

For any object that does not match one of the five known `WhiteboardEphemeralPayload` shapes, `isWhiteboardEphemeralPayload` returns false and processing it leaves every peer map unchanged.

**Validates: Requirements 10.12**

### Property 37: A refused claim never leaves a shape in the active drag set

For any set of shapes a drag starts on, if the server refuses `claim_element` for one of them, that shape's id is absent from the drag's tracked id list once the refusal is known, while the rest of the drag continues.

**Validates: Requirements 11.6**

**Canvas and interface geometry (`ui/types.ts`)**


### Property 38: A dragged box is anchored at its minimum corner, non-negative, and square on request

For any two points and any `square` flag, `dragBox(start, end, square)` returns a box whose `x`/`y` is the minimum of the two points' coordinates (after squaring, if requested), whose `width`/`height` are non-negative, and whose `width` equals `height` whenever `square` is true.

**Validates: Requirements 12.2**

### Property 39: Freehand points are stored as integers relative to an integer origin

For any sequence of pointer positions forming a pen stroke, the created `freedraw` shape's `x`/`y` are safe integers and every stored point's `x`/`y`, added to the shape's `x`/`y`, reproduces the original stroke position rounded to the nearest integer.

**Validates: Requirements 12.4**

### Property 40: The connector-drawing decision matches the documented rule

For any `fromId`, optional target (with its id and kind), `isRelease` flag and moved-pixel distance, `connectorStep` returns `"connect"` exactly when the target exists, differs from `fromId`, and is not itself a connector; otherwise it returns `"cancel"` on any press, and on a release it returns `"cancel"` only when the pointer moved more than 4 px, else `"keep"`.

**Validates: Requirements 12.5**

### Property 41: Hit-testing matches a shape's rendered geometry within its hit radius

For any shape of any kind and any point, `hitTestShape` returns true if and only if the point lies within `hitRadius` (plus half the stroke width, for strokes) of that shape kind's rendered geometry — its bounding box edge for rectangles/sticky notes/text, its ellipse boundary, its nearest stroke segment for freedraw, or its nearest point on the line between its two resolved anchor points for a connector whose endpoints both exist.

**Validates: Requirements 12.7**

### Property 42: A selection box picks exactly the shapes fully inside it, plus fully-selected connectors

For any set of shapes (including connectors) and any box, `shapesInBox` returns exactly the non-connector shapes whose bounding box lies entirely within the box, plus every connector whose `fromShapeId` and `toShapeId` are both among those selected shapes.

**Validates: Requirements 12.9**

### Property 43: Zoom stays within its documented bounds under any sequence of zoom operations

For any starting zoom in `[0.2, 3.0]` and any sequence of zoom-in/zoom-out steps (each multiplying by a fixed factor and clamping), the resulting zoom after every step remains within `[0.2, 3.0]`.

**Validates: Requirements 12.11**

### Property 44: Resizing keeps the opposite side fixed, respects the minimum size, and preserves proportions under Shift

For any initial box, handle, and pixel delta, `resizeBox` returns a box whose edge or corner opposite the dragged handle has the same coordinate as the initial box, whose `width`/`height` are each at least `MIN_SHAPE_SIZE`, and — when `keepRatio` is true and the handle is a corner — whose `width`/`height` ratio equals the initial box's ratio (within integer rounding).

**Validates: Requirements 12.12, 12.13**

### Property 45: Connector endpoints pick the shortest anchor pair, or honor a named side

For any two boxes and optional named sides, `connectorEnds` returns, for each end without a named side, the side from `top`/`right`/`bottom`/`left` that (paired with the other end's choice) minimizes the Euclidean distance between the two anchor points; for an end with a named side, it always returns that side's anchor point.

**Validates: Requirements 12.15**

### Property 46: Every shape in the state is rendered, and only those shapes

For any `WhiteboardState` and any set of locally pending (not-yet-confirmed) shapes, the set of shape ids the Canvas renders equals the union of `state.shapes`' keys and the pending shapes' ids.

**Validates: Requirements 12.17**

**Selection, clipboard and history editing**


### Property 47: A property change submits exactly one `style_shape` per selected shape

For any non-empty selection of shapes and any style change, applying it submits exactly one `style_shape` action per shape currently selected, each carrying only the changed fields appropriate to that shape's kind.

**Validates: Requirements 13.2**

### Property 48: Copying and pasting produce fresh, correctly offset, correctly linked shapes

For any set of shapes and connectors and any offset vector, `copyShapes` returns one copy per non-connector shape with a fresh id and position shifted by the offset, plus one copy per connector whose own both ends were copied, with a fresh id and its `fromShapeId`/`toShapeId` pointing at the copies of its original ends; a connector whose endpoints were not both selected is not copied.

**Validates: Requirements 13.4, 13.6**

### Property 49: The clipboard format round-trips a shape list, and rejects foreign data

For any list of valid shapes, `fromClipboard(toClipboard(shapes))` returns a list equal to the original; for any string that is not valid JSON, or valid JSON lacking the whiteboard clipboard type, or whose `shapes` entries do not each satisfy the `create_shape` schema, `fromClipboard` returns `undefined` (or drops the invalid entries, for a malformed entry inside an otherwise valid list).

**Validates: Requirements 13.5, 13.7, 16.9**

### Property 50: Arrow-key moves shift the selection by exactly 1 or 10 pixels

For any selection of non-connector shapes, an arrow key press moves every one of them by exactly 1 pixel in the key's direction, or 10 pixels when Shift is held, and does not move any connector.

**Validates: Requirements 13.8**

### Property 51: A sticky-note edit commits only when the text actually changed

For any current label and any committed draft text (on blur or after the idle timeout), exactly one `label_shape` action is submitted when the draft differs from the current label, and none is submitted when it is equal.

**Validates: Requirements 13.12**

### Property 52: Step descriptions and ages are pure functions of the step and the current time

For any `BoardStep` and any "now" time, `describeStep` returns a string built only from the step's actor, action type and (when present) shape kind, and `timeAgo` returns a string determined only by `now - step.time`, with no other input affecting either result.

**Validates: Requirements 14.5**

### Property 53: Restoring only appends; it never alters or removes an earlier entry

For any Log produced by a sequence of actions ending in an accepted `restore_board`, every entry present before the restore is still present, in the same order, with the same content, and the restore appears as exactly one additional entry at the new head sequence.

**Validates: Requirements 14.8**

### Property 54: A shape's history is newest-first, bounded, and excludes claim/release steps

For any sequence of logged steps touching a shape and any bound sequence `at`, `BoardHistory.shapeHistory(shape, at)` returns exactly the steps on that shape at or before `at` whose type is not `claim_element` or `release_element`, ordered from the most recent such step to the least recent.

**Validates: Requirements 14.9, 14.10**

**Diagram outline and log integrity**


### Property 55: The diagram outline's sections and counts match the board

For any `WhiteboardState`, `generateDiagramOutline` lists every shape that is not a sticky note, free text or connector together with its label (or "Unnamed `<kind>`") and position, lists under each such shape every connector whose `fromShapeId` is that shape together with the label of the shape its `toShapeId` names, lists sticky notes, free text and connectors with a missing endpoint shape in their own separate sections, and ends with counts equal to `getDiagramStats(state)`'s totals.

**Validates: Requirements 15.2, 15.3, 15.4**

### Property 56: `whiteboardApp` is deterministic

For any valid sequence of actions and any two independent runs starting from `initialState()` and applying that same sequence with the same contexts, the two runs produce bit-for-bit identical final states.

**Validates: Requirements 16.2**

### Property 57: A genuine exported log always verifies

For any session built from a sequence of valid actions, exporting its Log and running SyncEngine's `verifyLog`/`verifyExportLines` over the export reports it valid.

**Validates: Requirements 16.5**

### Property 58: A single corrupted byte is detected at its entry's sequence number

For any genuine exported log and any single byte altered anywhere in one entry's serialized form, verifying the altered export fails, and reports failure at that entry's sequence number.

**Validates: Requirements 16.6**

### Property 59: Every valid action round-trips through JSON and its schema

For any valid `WhiteboardAction` of any of the ten action types, parsing `JSON.parse(JSON.stringify(action.payload))` against that action type's schema succeeds and reports the payload as valid.

**Validates: Requirements 16.8**

**Air Mode**


### Property 60: Pose classification matches the documented gesture thresholds and hysteresis

For any hand landmark configuration and previous-frame pose, `classifyPose` returns `"pause"` whenever all four non-thumb fingertips are curled below the fist threshold; otherwise `"pinch"` whenever the thumb-index distance is below the pinch-engage threshold (or, if already pinching, below the wider release threshold); otherwise `"pan"` whenever all five fingers are extended; otherwise, with the index extended and ring/pinky curled, `"click"` when the middle finger's extension is above the click threshold (or was already `"click"` and is above the lower hold threshold), `"point"` when it is below the lower threshold (or was already `"point"`); and `"hover"` otherwise.

**Validates: Requirements 17.2**

### Property 61: Dwell fires a click only after the configured hold, on the same target

For any clickable element and any sequence of near-stationary cursor positions over it (within `dwellRadius`) spanning at least `dwellThresholdMs`, the dispatcher's dwell progress reaches 1.0 and a click is dispatched on that element; for any such sequence shorter than the threshold, or that moves off the element, no click is dispatched and progress does not reach 1.0.

**Validates: Requirements 17.3**

### Property 62: Losing the hand or resetting releases any press or pan without a click

For any in-progress pinch-press or pan and any period of missing hand detection, once `lostGraceMs` has elapsed (or `reset()` is called directly) the dispatcher dispatches a `pointerup` for the held press or pan and dispatches no `click`.

**Validates: Requirements 17.4**

## Error Handling

Error handling in this system has three distinct boundaries, matching the three places an action or message can fail:

1. **Schema boundary** (`whiteboard/src/domain/schemas.ts`, run by the SyncEngine engine before `validate`). A malformed payload (wrong type, out-of-range number, unknown enum value, missing required field) returns `{ success: false, message }` with a message naming the offending field (for example `"shape.width must be a positive integer"`, `"snapshotState.shapes.box-1: shape.kind must be ..."`). The engine turns this into a typed rejection; the action is never passed to `validate`/`apply` and is never appended to the Log (Requirement 2.11).
2. **Rule boundary** (`whiteboard/src/domain/app.ts: validate`). A schema-valid action can still violate a board rule — target shape missing, duplicate id, connector endpoint missing, active claim held by someone else, non-host attempting `restore_board`, `restore_shape` on an id not in the deleted pool. Each case returns `fail(message)` naming the specific shape id or claimant; `apply` is never run for a rejected action, so the state is left untouched. This is the layer the Correctness Properties above (1–19) exercise most directly.
3. **Transport/role boundary** (`@syncengine/gateway`, `@syncengine/rooms` permission middleware, `room-auth.ts`). Before an action even reaches `whiteboardApp`, the gateway requires a successful join (`Authenticator`), and the engine's permission middleware checks the actor's role against `WHITEBOARD_PERMISSIONS` — an `observer` action is rejected here, never reaching `validate`. A join itself can fail for a documented reason (`"canvas not found"`, `"invalid invite link"`, `"invalid credentials"`), which the gateway relays as a `reject` message; `WhiteboardClient`'s `onJoinRefused` surfaces it, and `App.tsx` renders it as a full-page `Notice` (Requirement 7.13). A rejoin whose `lastSeq` is beyond the server's current head (the server restarted and lost its in-memory log) is translated by `explainRefusal` in `App.tsx` into "The server restarted and this canvas was lost..." rather than the raw engine message.

Beyond those three layers:

- **Network loss**: `SyncClient` (from `@syncengine/client`, injected with a `BackoffPolicy`/`Scheduler`) reconnects with backoff and requests catch-up from its last known sequence; `App.tsx` surfaces `connectionState` in the toolbar (Requirement 18.2, 18.3).
- **Refused ephemeral**: ephemeral sends are rate-limited server-side by the room's token bucket; a throttled or malformed ephemeral send is simply dropped (client-side throttling in Property 35 keeps the client under the bucket's refill rate in normal use) and never surfaces as a user-facing error, matching the "ephemeral" channel's best-effort nature.
- **Clipboard/paste failures**: `fromClipboard` returns `undefined` for foreign or malformed data; `App.tsx`'s `onPaste` simply does nothing in that case (Requirement 13.7).
- **Air Mode failures**: camera permission denial or model load failure sets `useAirTracking`'s `status` to `"error"` with a message; `AirModeOverlay` shows it while the rest of the canvas keeps working with mouse and keyboard (Requirement 17.6). A tracked hand that disappears mid-gesture is handled by `AirPointerDispatcher.lost`, which releases any held press/pan without dispatching a click after the grace period, rather than leaving a phantom press (Requirement 17.4).
- **Drag/resize claim races**: because the UI always starts a drag or resize optimistically and only asks the server for the claim afterward, a refused claim (stale claim by another actor who is not overridden, or a permission failure) is handled by removing that shape from the active drag/resize state without rolling back any already-applied local preview beyond that shape (Requirement 11.6; this is the bugfix-era behavior change also captured in `.kiro/specs/whiteboard-must-fix-bugs`).

## Testing Strategy

The whiteboard package already has 155 `it`/`test` cases across 12 files under `whiteboard/test/`, run with Vitest (`whiteboard/package.json: "test": "vitest run"`, root `vitest.config.ts` includes `whiteboard/**/*.{test,spec}.ts`). This design's testing strategy is a superset: it keeps every existing unit/integration test and adds property-based tests for the properties above that are not already proven over generated input.

**Library**: `fast-check` 4.10.2, already a root devDependency and already used for property-based tests elsewhere in the monorepo (`packages/canonical`, `packages/datatypes`). No new dependency is introduced. Each property test:

- runs a minimum of 100 iterations (`fc.assert(fc.property(...), { numRuns: 100 })` or higher where the input space is large, e.g. schema fuzzing);
- is tagged with a comment `// Feature: whiteboard-creation, Property N: <property title>` referencing this document;
- lives beside the existing unit tests for the same module (for example, new reducer properties extend `whiteboard/test/app.test.ts`, schema properties extend `whiteboard/test/schemas.test.ts`), rather than in a separate properties-only file, so existing fixtures (arbitrary shape generators, fake clocks) are reused.

**Unit tests** (existing and to extend) cover the acceptance criteria the prework classified `EXAMPLE`, `EDGE_CASE` or `SMOKE` — fixed branches, specific sequences, and one-time configuration that do not benefit from 100 generated inputs:

- Fixed-table checks: permission sets per role (6.1–6.3), conflict policy/paths per action type and `describe()` per action type (16.3, 16.4), schema registration for all 10 action types.
- Specific UI sequences: tool shortcut bindings and the Toolbar's 8 tools (12.1), double-click text editing key bindings (12.8), the no-room/invite/first-visit browser bootstrap branches (7.1, 7.11–7.14), the colour-change-keeps-connection-open regression (10.11), the sticky-note-press-does-not-start-a-drag regression (12.16), the historical-view-is-read-only guard surfaced across every action-submitting call site (8.4, 14.3), the empty-canvas outline (15.5), and the click-vs-drag and offset-zero boundaries in the drawing tools and drag lifecycle (12.3, 12.6, 12.14, 11.4, 11.7).
- Smoke/configuration checks: `PORT`/`HOST` defaults (9.1), default in-memory stores (9.3), SHA-256 hashing (9.5), the 7-day lease (9.6), server `close()` lifecycle (9.7), fresh UUID-based shape/action ids (13.13, 18.6).
- Integration-shaped checks that need a live server/transport rather than generated data: reconnect-with-backoff and catch-up after a drop (18.3, using `FakeTransport`/`FakeClock` from `@syncengine/test-kit`), scrubbing to a past sequence via `requestReplay` (14.2), and constant-time key comparison, which is an implementation choice verified by code inspection rather than a timing assertion (7.4).
- Build/CI-level checks (not Vitest cases): `pnpm test`, `pnpm lint`, `pnpm typecheck:tests` passing at the repository root (19.2, 19.3); `docker build -f whiteboard/Dockerfile` succeeding and `terraform validate`/`plan` succeeding for `whiteboard/infra` (9.8, 9.9) — these remain CI/manual-release checks, not additions to the Vitest suite.

**Property-based tests** cover Properties 1–62 above. Representative generators, built from existing patterns in `whiteboard/test/*`:

- `fc.record` generators for `Shape` (per kind, with valid integer geometry and optional style fields), `WhiteboardAction` (one generator per action type, composed with `fc.oneof` for "any valid action"), and `WhiteboardState` (random shape/connector/claim maps), reused across the domain-reducer, schema, and clipboard/history properties (Properties 1–23, 38–55, 59).
- `fc.integer()`/`fc.float()` pairs for coordinate/offset rounding (Property 31), zoom sequences (Property 43), and resize deltas (Property 44).
- Small closed-domain generators (`fc.constantFrom(...)`) for roles, action types, anchor sides, and hand poses, combined with numeric generators for claim ages, dwell durations, and landmark configurations (Properties 14, 25–27, 60–62).
- A byte-corruption generator (random index + random replacement byte within a genuine export's bounds) for the tamper-detection property (Property 58), extending the existing single-byte-tamper test in `whiteboard/test/verify.test.ts` to many random corruption points instead of one fixed one.
- For client/server round trips (Properties 23, 24, 30, 34, 37, 53, 56, 57) the test spins up `createWhiteboardServer()`/`createWhiteboardClient()` with `FakeClock`/`FakeTransport`/in-memory stores, as the existing `app.test.ts`, `client.test.ts`, `server.test.ts` and `summary.test.ts` already do, and asserts the property over many generated action sequences rather than one fixed scenario.

**Regression guard**: every property test is written so that reverting the corresponding fix in `.kiro/specs/whiteboard-must-fix-bugs` (claim-blocking moved client-side, invalid `restore_board` snapshots accepted, unthrottled ephemeral sends, hand-rolled ids, etc.) makes the generated test fail, not just the one example already in the bugfix spec's tests — this is the main value PBT adds over the existing suite for this feature.
