# Whiteboard Must-Fix Bugs Bugfix Design

## Overview

Twelve defects in the `whiteboard` demo, one of them in `packages/transport`, are fixed with the smallest change that reaches every caller, test and fixture. Bug numbers, bug conditions (C1 to C12) and properties 1 to 12 follow the table in `bugfix.md`. Most fixes are local: one import, one effect split, one guard, one schema loop, or a small pure helper. Bug 5 is the largest: the canvas creator becomes host through room keys, and the host shares editor and viewer links. No new dependencies. No log or hash format change. Reducer rules stay deterministic: the only rule change is a stricter `restore_board` schema, and schemas are pure.

Approach per bug:

| Bug | Fix in one line | Main file |
|-----|-----------------|-----------|
| 1 | Use the global `crypto.randomUUID()` instead of importing `node:crypto` | `packages/transport/src/ws-server.ts` |
| 2 | Split the client lifecycle effect from the colour/presence effect | `whiteboard/src/ui/App.tsx` |
| 3 | Remember whether the press was released while the claim was pending; release instead of dragging | `whiteboard/src/ui/components/Canvas.tsx` |
| 4 | Delete the browser-side claim check (the server decides); show the lock only while `isClaimActive(claim, { time: Date.now() })` | `Canvas.tsx`, `domain/app.ts` |
| 5 | Creator is host: the browser makes a room ID and host/editor/viewer keys, a per-server room authenticator maps keys to roles, the host copies editor/viewer links, viewers get a read-only UI | `whiteboard/src/server/room-auth.ts`, `run.ts`, `App.tsx`, `Toolbar.tsx`, `Scrubber.tsx`, `whiteboard-client.ts`, `Canvas.tsx`, `ShapeItem.tsx` |
| 6 | Also set the `readOnly` Canvas prop (added by bug 5) while viewing history | `App.tsx` |
| 7 | Stop pointerdown in the textarea, keep a local draft, commit on blur or 500 ms idle | `ShapeItem.tsx` |
| 8 | 120 ms throttle on cursor and drag-preview sends | `Canvas.tsx`, `ui/types.ts` |
| 9 | `pointerEvents="none"` on the grid background rect | `Canvas.tsx` |
| 10 | Delete stray `.js`, fix unused imports/params, `const`, cast `snap2.state` | lint/test files |
| 11 | `restore_board` schema runs `createShapeSchema` on every snapshot shape and checks key = id | `whiteboard/src/domain/schemas.ts` |
| 12 | `crypto.randomUUID()` for shape and action IDs | `Canvas.tsx`, `whiteboard-client.ts` |

Work is split into two commits (D14): commit 1 = bugs 1, 2, 3, 4, 5, 10 plus the spec folder; commit 2 = bugs 6, 7, 8, 9, 11, 12.

## Glossary

- **Bug_Condition (C)**: The input set that triggers a defect. Here `C(X) = C1(X) ∨ … ∨ C12(X)`, one disjunct per bug.
- **Property (P)**: The required behaviour for inputs in `C`.
- **Preservation**: Behaviour for inputs in `¬C` that must be identical before and after the fix (clauses 3.1 to 3.18).
- **F / F'**: The unfixed / fixed code.
- **Claim**: `state.claims[id] = { actor, seq, time }`, written by `claim_element`. `time` is the server clock (`Date.now()` by default, `create-server.ts:41`).
- **Active claim**: `isClaimActive(claim, ctx)` in `whiteboard/src/domain/app.ts:11`, true while `ctx.time - claim.time <= CLAIM_TTL` (60 000 ms).
- **Ephemeral bucket**: Server-side token bucket per connection, `{ capacity: 20, refillEvery: 100 }` (`packages/rooms/src/server.ts:59`), so 10 messages/s sustained.
- **Join credentials**: The single `credentials` string in the join message. After the fix it is JSON: `{"name": string, "key": string, "create"?: {"editorKey": string, "viewerKey": string}}`. The `Authenticator` port (`packages/contracts/src/auth.ts:18`) maps it to `Identity { actor, role }`.
- **Room keys**: Three secrets per room, made in the creator's browser from `crypto.randomUUID()`: host `h_<uuid>`, editor `e_<uuid>`, viewer `v_<uuid>`. Stored in the creator's `localStorage` under `wb:host:<roomId>` and in the server's room authenticator.
- **Room authenticator**: `createRoomAuthenticator()` in `whiteboard/src/server/room-auth.ts`. One instance per server; its state is a `Map<RoomId, RoomKeys>` held inside the factory closure.
- **Invite link**: `<origin><path>?room=<id>&invite=<key>` with the editor or viewer key.
- **Viewer**: A connection that joined with the viewer key. Its server role is the existing `observer` role.
- **Prefix authenticator**: Test-only `prefixAuthenticator` in `whiteboard/test/prefix-authenticator.ts`, the old name-prefix rules moved out of `run.ts` so existing tests keep their roles.
- **History view**: App state where `historicalState !== null` after scrubbing to `viewingSeq < headSeq`.
- **Edit burst**: Consecutive keystrokes in one sticky note with gaps under 500 ms, ended by blur or a 500 ms pause.
- **Press**: One pointerdown on a shape followed by its pointerup (or pointerleave on the canvas).

## Bug Details

### Bug Condition

The whole bug condition is the union of twelve per-bug conditions. Each is stated over the input that triggers it.

**Formal Specification:**
```
FUNCTION isBugCondition(X)
  INPUT: X, one user/system event with the app state it happens in
  OUTPUT: boolean
  RETURN C1(X) OR C2(X) OR C3(X) OR C4(X) OR C5(X) OR C6(X)
         OR C7(X) OR C8(X) OR C9(X) OR C10(X) OR C11(X) OR C12(X)
END FUNCTION

// Bug 1: browser bundle loads node:crypto
FUNCTION C1(X)
  RETURN X.kind = "load_ui" AND X.runtime = "browser (vite dev)"
         AND moduleGraph("@syncengine/transport") CONTAINS import("node:crypto")
END FUNCTION

// Bug 2: colour click closes the sync connection
FUNCTION C2(X)
  RETURN X.kind = "select_color" AND X.newColor != X.prevColor
END FUNCTION

// Bug 3: press released before the claim response arrives
FUNCTION C3(X)
  RETURN X.kind = "press_shape" AND X.tool = "select" AND X.shape.kind != "connector"
         AND X.releasedAt <= X.claimSettledAt
END FUNCTION

// Bug 4: browser blocks a claim the server would allow (or must judge),
// or an expired peer claim is still shown as locked
FUNCTION C4(X)
  claim := X.state.claims[X.shape.id]
  RETURN claim != undefined AND claim.actor != X.localActor
         AND ( (X.kind = "press_shape" AND X.tool = "select" AND X.shape.kind != "connector")
            OR (X.kind = "render_shape" AND X.nowMs - claim.time > CLAIM_TTL) )
END FUNCTION

// Bug 5: the role comes from the self-chosen name, not from a key the canvas creator holds
FUNCTION C5(X)
  RETURN X.kind = "join"
         AND ( X.name STARTS WITH "host" OR X.name STARTS WITH "observer"
            OR X.credentials = ""
            OR X.key NOT IN registeredKeys(X.roomId) )
END FUNCTION

// Bug 6: canvas submits actions in history view
FUNCTION C6(X)
  RETURN X.historyView = true
         AND X.kind IN {"press_shape", "end_connector", "edit_sticky", "commit_label", "click_create"}
END FUNCTION

// Bug 7: sticky-note editing
FUNCTION C7(X)
  RETURN (X.kind = "pointerdown" AND X.target = sticky textarea)
         OR (X.kind = "type_sticky")
END FUNCTION

// Bug 8: ephemeral sends faster than the bucket refills
FUNCTION C8(X)
  RETURN X.kind = "pointer_move_stream"
         AND EXISTS consecutive sends s1, s2 IN X.sends(type IN {"cursor","drag_preview"})
             WITH s2.time - s1.time < THROTTLE_MS
END FUNCTION

// Bug 9: drag on empty canvas does nothing
FUNCTION C9(X)
  RETURN X.kind = "pointerdown" AND X.button = 0 AND X.tool = "select"
         AND X.target = grid background rect
END FUNCTION

// Bug 10: repo checks fail
FUNCTION C10(X)
  RETURN X.kind IN {"pnpm lint", "pnpm typecheck:tests"}
END FUNCTION

// Bug 11: restore_board with an invalid shape
FUNCTION C11(X)
  RETURN X.kind = "submit restore_board"
         AND EXISTS (key, s) IN X.snapshotState.shapes ∪ X.snapshotState.deletedShapes
             WITH NOT createShapeSchema.safeParse({ shape: s }).success OR s.id != key
END FUNCTION

// Bug 12: hand-built IDs
FUNCTION C12(X)
  RETURN (X.kind = "create_shape_from_ui")
         OR (X.kind = "new_action_id" AND X.injectedNewActionId = undefined)
END FUNCTION
```

### Examples

- **Bug 1**: `pnpm dev`, open `http://localhost:3000`. Expected: board renders. Actual: blank page, console `Cannot access "node:crypto.randomUUID"`. The browser imports `createWsClientTransport` from the `@syncengine/transport` index, which also re-exports `ws-server.ts`, whose line 1 is `import { randomUUID } from "node:crypto"`.
- **Bug 2**: Click the green swatch. Expected: still connected, new shapes green. Actual: `useEffect(..., [client, activeColor])` (`App.tsx:53-91`) runs its cleanup, which calls `client.close()`, then calls `client.start()` on the closed client. The tab stays dead until reload.
- **Bug 3**: Press and release a rectangle within the claim round trip (~a few ms locally). Expected: selected, no drag, no claim. Actual: `await client.startDrag` (`Canvas.tsx:233`) resolves after pointerup, then `setDragging` (`:237`) starts a drag with no button held. The shape follows the mouse and the claim stays.
- **Bug 4**: Bob claims a shape, closes his tab. Alice presses the shape 61 s later. Expected: the server grants the claim (expired). Actual: `Canvas.tsx:227-230` returns before asking. Same for the host overriding an active claim. The shape also keeps the red "🔒 bob" badge and `not-allowed` cursor forever because `isClaimedByPeer` (`Canvas.tsx:365`) ignores `claim.time`.
- **Bug 5**: `?actor=host-evil` → `run.ts:20` returns `role: "host"` → `restore_board` with an empty snapshot wipes the board. Any room ID is joinable by anyone, and the person who started the canvas has no way to give someone view-only access.
- **Bug 6**: Scrub to seq 3, drag a shape. Actual: `claim_element`, `move_shape`, `release_element` are submitted to the live room. `App.tsx:207` only forces `activeTool` to `"select"`; nothing else is guarded.
- **Bug 7**: Click into a sticky textarea: the pointerdown bubbles to the shape `<g onPointerDown>` (`ShapeItem.tsx:116`) and starts a claim and drag. Type "hello" fast: textarea shows `shape.label` (`:182`), each `onChange` (`:184`) submits `label_shape` from the stale value, so the result is e.g. "ho" and five log entries.
- **Bug 8**: Moving the mouse at 60 Hz sends 60 cursor messages/s (`Canvas.tsx:196`); the bucket of 20 empties in under 0.5 s and the server drops the rest, including `drag_end`.
- **Bug 9**: Select tool, drag on empty canvas. `e.target` is the grid `<rect>` (`Canvas.tsx:333`), not the `<svg>`, so the pan branch (`:100`) is skipped.
- **Bug 10**: `pnpm lint` → 29 errors; `pnpm typecheck:tests` → `server.test.ts:207` `'snap2.state' is of type 'unknown'`.
- **Bug 11**: Host submits `restore_board` with `shapes: { a: { id: "a", kind: "blob", width: -1 } }`. Expected: rejected, not logged. Actual: `restoreBoardSchema` (`schemas.ts:90-100`) only checks the containers are objects.
- **Bug 12**: Two clicks with the rectangle tool in one millisecond both produce `rect-1767000000000`; the second `create_shape` is rejected as a duplicate. Action IDs are `${actor}-${Date.now()}-${++counter}` (`whiteboard-client.ts:191-192`).
- **Edge (Bug 3)**: Claim granted before release, no movement: the existing pointerup path calls `endDrag(id, 0, 0)` which only releases. This already works and must stay.
- **Edge (Bug 5)**: `{"name": "host-evil", "key": <editor key>}` gets `editor` with actor `host-evil`; `{"name": "observer-1", "key": <host key>}` gets `host`. The name never affects the role.
- **Edge (Bug 5)**: A second `create` for a room that is already known (for example a stranger guessing the room ID and sending its own keys) is ignored; the stranger's host key does not match, so the join is refused with "invalid invite link".

## Expected Behavior

### Preservation Requirements

**Unchanged Behaviors:**
- All 53 existing whiteboard tests and all package tests pass (3.1). Tests that relied on the old name-prefix roles (`client.test.ts`, `presence.test.ts`, `server.test.ts`, `summary.test.ts`, which import `defaultAuthenticator`) import the test-only `prefixAuthenticator` instead, so `"host-alice"` stays host and `"observer-bob"` stays observer inside those tests.
- `pnpm build` and `vite build` succeed (3.2).
- Replay produces the same states and hashes; no format version bump (3.3). Replay never runs schemas or `validate` (`packages/replay/src/index.ts:46`), so old logs replay unchanged.
- Claim rules in `validate` for `claim_element`, `move_shape`, `resize_shape`, `label_shape`, `delete_shape`, `release_element` are unchanged (3.4). Widening `isClaimActive`'s parameter type does not change its result.
- A viewer-key connection gets the existing `observer` role and cannot submit actions; an editor-key connection gets `editor` with actor = trimmed name (3.5, 3.6). `WHITEBOARD_PERMISSIONS` is unchanged.
- Drag with movement: claim, ghost preview to peers, `drag_end`, one `move_shape` with total offset, release (3.7).
- Rendering from the mirror state; leaving history shows the live board (3.8).
- A host (the canvas creator, joined with the host key) can restore a valid snapshot; shapes and deleted shapes replaced, claims cleared (3.9).
- Rejected actions never reach the log (3.10).
- WebSocket server: distinct connection IDs, heartbeat and backpressure unchanged (3.11).
- Presence ping on start and every 2.5 s, `presence_leave` on unload (3.12).
- Rectangle/ellipse label editing: double-click, commit on Enter or blur, Escape discards (3.13).
- Text input focus suppresses tool shortcuts and Delete/Backspace (3.14). The name prompt input is a text input, so shortcuts stay off while typing a name.
- Create tools: one `create_shape` at the click with the active colour, select it, back to select tool (3.15).
- Connector drawing between two shapes: one connector `create_shape` (3.16).
- Wheel pan, ctrl/cmd-wheel zoom, middle-click and alt-drag pan (3.17).
- Packages outside `whiteboard` stay lint-clean; `game2` untouched (3.18).

**Scope:**
All inputs where `isBugCondition` is false are unaffected. This includes:
- Server-side reducer behaviour for every action except `restore_board` with an invalid snapshot.
- Drags that last longer than the claim round trip and that move the shape.
- What an editor or observer may do once joined (permissions are unchanged; only how the role is chosen changes).
- Pointer and wheel interactions other than a plain select-tool press on empty canvas.
- Rectangle and ellipse label editing.

## Hypothesized Root Cause

Each cause below was confirmed by reading the code at the cited lines.

1. **Bug 1, server import reachable from the browser**: `packages/transport/src/ws-server.ts:1` imports `randomUUID` from `node:crypto`. `whiteboard/src/client/whiteboard-client.ts:19` imports the transport index, which re-exports `ws-server.js` (`packages/transport/src/index.ts:28`). Vite externalises `node:crypto` to a stub that throws on access. No other browser-reachable package imports `node:` (checked `canonical`, `client`, `contracts`, `transport`). `ws-server.ts` imports `ws` only as a type, so the import is the sole runtime blocker.

2. **Bug 2, effect dependency on colour**: `App.tsx:53-91` owns `client.start()`/`client.close()` and lists `activeColor` as a dependency (`:91`) only so the ping interval sees the new colour. `SyncClient.close()` is final, so the restart in the next effect run does nothing useful.

3. **Bug 3, drag decided after an await without checking release**: `handleSelectShape` (`Canvas.tsx:220-243`) awaits the claim and then always starts the drag. `handlePointerUp` (`:200-217`) only acts when `dragging` is already set, so a release during the await is lost.

4. **Bug 4, duplicated and stricter client rule, and a display that ignores claim age**: `Canvas.tsx:227-230` refuses any foreign claim. The server rule (`app.ts:114-121`) allows expired claims and host override. The client copy is wrong and redundant. `Canvas.tsx:364-365` treats any foreign claim as a lock. Also nothing forces a re-render when a claim expires with no new events; the 2.5 s ping interval in `App.tsx` is the existing timer that can trigger it.

5. **Bug 5, role from name prefix and no room ownership**: `run.ts:20-22` grants host on `cred.startsWith("host")`, observer on `startsWith("observer")`, and a `guest-<n>` editor for an empty credential. The credential is the display name (`App.tsx:28`), so the role is self-chosen. The authenticator never looks at `request.roomId`, so any room is joinable, and the UI has no keys or links to hand out roles.

6. **Bug 6, history view only swaps the tool**: `App.tsx:205-207` passes the historical state and forces `"select"`, but Canvas still calls `startDrag`, `endDrag`, `labelShape` and `createShape` from that state.

7. **Bug 7, textarea bound to server state and inside the drag target**: The sticky `<textarea>` (`ShapeItem.tsx:181-198`) has no pointerdown handler, so the press reaches the `<g>` handler at `:116`. Its `value` is `shape.label` (`:182`) and `onChange` submits immediately (`:184`), so each keystroke both logs and races the round trip.

8. **Bug 8, no rate control**: `Canvas.tsx:186` and `:196` send on every pointermove. Browsers fire pointermove at display rate (60 to 120 Hz), the server allows 10/s sustained.

9. **Bug 9, hit target**: The full-size grid `<rect>` (`Canvas.tsx:333`) receives the press, so `e.target === svgRef.current` (`:100`) is false.

10. **Bug 10, leftover files and strict lint**: Tracked compiled `whiteboard/src/index.js` and `whiteboard/test/smoke.test.js`; unused `Shape` imports (`ui/types.ts:1`, `domain/summary.ts:1`); unused `_ctx` (`app.ts:79`); `let` never reassigned (`app.test.ts:69`, `server.test.ts:26`); unused `_delay, _cb` (`client.test.ts:87`, `presence.test.ts:86`, `summary.test.ts:88`). The ESLint config has no `argsIgnorePattern`, so `_` prefixes do not help. `Snapshot.state` is `unknown` in contracts (`packages/contracts/src/storage.ts`), so `server.test.ts:207` must cast.

11. **Bug 11, shallow schema**: `restoreBoardSchema` (`schemas.ts:90-100`) checks only that `shapes`, `claims`, `deletedShapes` are objects. `apply` (`app.ts:263-269`) copies whatever is there.

12. **Bug 12, time-based IDs**: `Canvas.tsx:113, 128, 143, 263` use `Date.now()`; `whiteboard-client.ts:191-192` builds action IDs by hand.

## Correctness Properties

Property 1: Bug Condition - UI loads under the Vite dev server

_For any_ browser load of the whiteboard UI (C1), the module graph reachable from `whiteboard/src/ui/main.tsx` SHALL contain no `node:` import, the board SHALL render and connect, and _for any_ number of server connections, `createWsServerTransport` SHALL assign pairwise distinct connection IDs.

**Validates: Requirements 2.1**

Property 2: Bug Condition - Colour change keeps the connection

_For any_ sequence of colour selections (C2), the same `WhiteboardClient` instance SHALL stay started (no `close()` call), SHALL keep receiving entries and sending submissions, and SHALL send one presence ping with the new colour per change; later periodic pings and cursor messages SHALL carry the latest colour.

**Validates: Requirements 2.2**

Property 3: Bug Condition - Quick press leaves no drag and no claim

_For any_ press where release happens before the claim settles (C3), and any claim outcome (granted or refused), the fixed Canvas SHALL leave no drag active and, once the claim settles, SHALL leave no claim held by the local actor: `claimOutcome(granted, released)` SHALL return `"release"` when granted and released, `"none"` when refused, and `"drag"` only when granted and not released.

**Validates: Requirements 2.3**

Property 4: Bug Condition - Server decides foreign claims; expired claims not shown as locked

_For any_ press on a shape with a foreign claim (C4, press case), the fixed Canvas SHALL submit `claim_element`, and a drag SHALL start if and only if the server accepted it (active foreign claim blocks editors, expired claim does not, host overrides). _For any_ claim and browser time `now` (C4, render case), the lock badge and `not-allowed` cursor SHALL be shown if and only if `claim.actor != localActor AND isClaimActive(claim, { time: now })`.

**Validates: Requirements 2.4, 2.5**

Property 5: Bug Condition - Creator is host; roles come only from room keys

_For any_ room, keys registered by a first `create`, and presented join credentials (C5), the room authenticator SHALL grant `host` if and only if the presented key equals the room's host key, `editor` if and only if it equals the editor key, and `observer` if and only if it equals the viewer key, whatever the name is. It SHALL refuse with "canvas not found" when the room is unknown and the join carries no `create`, with "invalid invite link" for any other well-formed key, and with "invalid credentials" for malformed JSON, a name that is not 1 to 32 characters after trimming, or a key (or `create` key) that is not `<h|e|v>_<uuid>` with the right prefix. A `create` for a known room SHALL leave its keys unchanged. The granted actor SHALL be the trimmed name, and no key SHALL appear in the identity, in log entries, or in reject messages. On the client, `roleFromKey(key)` SHALL return the role the server grants for a well-formed key, and `inviteLink(base, roomId, key)` SHALL produce `?room=<id>&invite=<key>`; a `reject` with `actionId: "join"` SHALL reach `onJoinRefused` listeners with the server's message.

**Validates: Requirements 2.6, 2.18, 2.19, 2.20, 2.21**

Property 6: Bug Condition - History view is read-only

_For any_ canvas interaction while `readOnly` is true (C6, and viewers under 2.20), the fixed Canvas SHALL submit no action, the sticky textarea SHALL be read-only, and the Delete key and toolbar delete SHALL submit nothing.

**Validates: Requirements 2.7, 2.20**

Property 7: Bug Condition - Sticky edits are local and batched

_For any_ pointerdown in a sticky textarea (C7), no claim SHALL be submitted and no drag SHALL start. _For any_ keystroke sequence in a sticky note, the textarea SHALL show every character typed, and the number of `label_shape` submissions SHALL equal the number of edit bursts whose final text differs from the last submitted label.

**Validates: Requirements 2.8, 2.9, 2.10**

Property 8: Bug Condition - Ephemeral sends stay under the bucket rate

_For any_ sequence of pointer-move timestamps (C8), `passesThrottle` SHALL accept a subsequence whose consecutive accepted times are at least `THROTTLE_MS` (120 ms) apart, for cursor and drag-preview streams independently; no cursor SHALL be sent while dragging; `drag_end` and `presence_leave` SHALL bypass the throttle.

**Validates: Requirements 2.11**

Property 9: Bug Condition - Empty-canvas drag pans and deselects

_For any_ left-button press with the select tool on empty canvas (C9), the fixed Canvas SHALL start panning and SHALL call `onSelectShape(null)`; pointer moves SHALL translate the view by the pointer delta.

**Validates: Requirements 2.12**

Property 10: Bug Condition - Lint and test typecheck pass

_For any_ run of `pnpm lint` or `pnpm typecheck:tests` at the root (C10), the fixed repository SHALL report zero errors, with `whiteboard/src/index.js` and `whiteboard/test/smoke.test.js` removed.

**Validates: Requirements 2.13, 2.14**

Property 11: Bug Condition - Invalid restore snapshots are rejected

_For any_ `restore_board` payload (C11) where some entry of `snapshotState.shapes` or `snapshotState.deletedShapes` fails `createShapeSchema` or has a key different from its `id`, `restoreBoardSchema.safeParse` SHALL fail, and the action SHALL be rejected and not logged.

**Validates: Requirements 2.15**

Property 12: Bug Condition - Collision-free IDs

_For any_ number of shapes created from the UI in the same millisecond (C12), their IDs SHALL be pairwise distinct; _for any_ client built without `newActionId`, action IDs SHALL come from `crypto.randomUUID()`; when `newActionId` is injected, the injected function SHALL be used.

**Validates: Requirements 2.16, 2.17**

Property 13: Preservation - Reducer rules, logs and hashes unchanged

_For any_ action and state where `C11` does not hold, `whiteboardApp.validate` and `whiteboardApp.apply` SHALL return the same result as before the fix; _for any_ existing log, replay SHALL produce the same states and hashes; _for any_ valid snapshot built from reachable states, a host `restore_board` SHALL still be accepted and applied as before; rejected actions SHALL stay out of the log.

**Validates: Requirements 3.1, 3.3, 3.4, 3.9, 3.10**

Property 14: Preservation - Observer and editor roles

_For any_ registered room, a connection joined with the viewer key SHALL get role `observer`, and every action it submits SHALL be rejected with `FORBIDDEN` and not logged; a connection joined with the editor key SHALL get role `editor` with actor = trimmed name and SHALL keep every editor permission. With the test-only `prefixAuthenticator`, the existing tests SHALL see the same roles they saw before the fix.

**Validates: Requirements 3.1, 3.5, 3.6**

Property 15: Preservation - Drag, create, connector, label and navigation flows

_For any_ press that is still held when the claim is granted and then moves, the drag lifecycle SHALL be unchanged (claim, preview, `drag_end`, one `move_shape`, release); _for any_ create-tool click, connector draw, rectangle/ellipse label edit, wheel/middle/alt pan or zoom, and keyboard shortcut outside text fields, the fixed UI SHALL behave as before for hosts and editors; presence pings SHALL still go out on start, every 2.5 s, and `presence_leave` on unload.

**Validates: Requirements 3.7, 3.8, 3.12, 3.13, 3.14, 3.15, 3.16, 3.17**

Property 16: Preservation - Transport and build

_For any_ set of WebSocket connections, the server transport SHALL keep distinct IDs, heartbeat and backpressure behaviour; `pnpm build`, `vite build` and lint for packages outside `whiteboard` SHALL succeed; `game2` SHALL be unchanged.

**Validates: Requirements 3.2, 3.11, 3.18**

## Fix Implementation

### Changes Required

Assuming the root cause analysis is correct:

**File**: `packages/transport/src/ws-server.ts`

**Function**: `createWsServerTransport`

**Specific Changes**:
1. **Bug 1, drop the `node:crypto` import**: Delete line 1 and change line 75 to `const conn: ConnectionId = globalThis.crypto.randomUUID();`.
   - Node ≥ 20 (root `engines`) provides `globalThis.crypto`; `@types/node` 20.17 declares it (`crypto.d.ts:4510`), and `@types/ws` already pulls Node types into this package.
   - Same library call, same uniqueness; no behaviour change for the server (D12).

**File**: `whiteboard/src/server/room-auth.ts` (new)

**Function**: `createRoomAuthenticator`

**Specific Changes**:
2. **Bug 5, room authenticator**:
   - `export function createRoomAuthenticator(): Authenticator`. State lives in the closure: `const rooms = new Map<RoomId, { hostKey: string; editorKey: string; viewerKey: string }>()`. No module-level state.
   - `authenticate(_conn, { roomId, credentials })`:
     - Parse: `JSON.parse` inside `try`; require a plain object with `name: string` and `key: string`; `name = name.trim()` with length 1 to 32; `key` matches `KEY_RE = /^[hev]_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`. If `create` is present it must be an object whose `editorKey` matches `KEY_RE` with prefix `e_` and `viewerKey` with prefix `v_`, and `key` must have prefix `h_`. Any failure throws `new Error("invalid credentials")`.
     - Register: `if (create && !rooms.has(roomId)) rooms.set(roomId, { hostKey: key, editorKey, viewerKey })`. A `create` for a known room is ignored.
     - Look up: no entry → throw `new Error("canvas not found")`.
     - Role: `keysEqual(key, hostKey)` → `"host"`, `keysEqual(key, editorKey)` → `"editor"`, `keysEqual(key, viewerKey)` → `"observer"`, else throw `new Error("invalid invite link")`.
     - Return `{ actor: name, role }`.
   - `keysEqual(a, b)`: `Buffer.from` both; `false` on length mismatch, else `timingSafeEqual` from `node:crypto` (server-only file, never bundled for the browser).
   - It throws instead of returning `undefined` because the gateway turns a thrown error into `reject` with `actionId: "join"` and the error message (`packages/gateway/src/index.ts:93-94`), while `undefined` gives only "unauthenticated" (`:87-88`). Error messages never include the key.
   - Code comment: `shortcut: keys live in memory and are lost on restart with the in-memory log; persist them next to the log when persistence lands.`

**File**: `whiteboard/src/server/run.ts`

**Function**: `defaultAuthenticator`, `startWhiteboardServer`

**Specific Changes**:
3. **Bug 5, use the room authenticator**:
   - Delete `defaultAuthenticator` (its body moves to the test-only `prefixAuthenticator`, item 30) and the now-unused `AuthRequest`, `ConnectionId`, `Identity` type imports.
   - In `startWhiteboardServer`: `const authenticator = options?.authenticator ?? createRoomAuthenticator();`, so each server instance gets its own room map and tests can inject any `Authenticator` through `RunOptions.authenticator`.
   - The start-up log prints only the URL; no key is ever printed.

**File**: `whiteboard/src/ui/types.ts`

**Specific Changes**:
4. **Pure helpers for tests** (a `.ts` file, so `tsconfig.test.json` can type-check test imports; `.tsx` is not in that config):
   - Bug 5: `export function newCanvasKeys(): { hostKey: string; editorKey: string; viewerKey: string }` returning `h_`, `e_`, `v_` plus `crypto.randomUUID()`.
   - Bug 5: `export function roleFromKey(key: string): "host" | "editor" | "observer" | undefined` by prefix `h_`, `e_`, `v_`; display only.
   - Bug 5: `export function inviteLink(base: string, roomId: string, key: string): string` returning `` `${base}?${new URLSearchParams({ room: roomId, invite: key })}` ``.
   - Bug 3: `export function claimOutcome(granted: boolean, released: boolean): "drag" | "release" | "none" { return !granted ? "none" : released ? "release" : "drag"; }`
   - Bug 8: `export const THROTTLE_MS = 120;` and `export function passesThrottle(lastMs: number, nowMs: number, intervalMs = THROTTLE_MS): boolean { return nowMs - lastMs >= intervalMs; }`
   - Bug 10: remove the unused `Shape` import.

**File**: `whiteboard/src/client/whiteboard-client.ts`

**Function**: `createWhiteboardClient`

**Specific Changes**:
5. **Bug 5, expose join refusals**: add `onJoinRefused(listener: (reason: string) => void): () => void` to `WhiteboardClient`. Wrap the resolved `createTransport` so each transport it returns has its `listen` handler wrapped: `onMessage(conn, msg)` decodes `msg` with the existing `decodeMessage` from `@syncengine/transport` and, when the result is a `reject` with `actionId === "join"`, calls each listener with `rejection.message ?? "join refused"`; the message is then forwarded unchanged. The `SyncClient` sees the same messages as before.
6. **Bug 12, action IDs**: delete `counter` and `generateActionId` (`:191-192`); `newActionId: options.newActionId ?? (() => crypto.randomUUID())`.

**File**: `whiteboard/src/ui/App.tsx`

**Function**: `App`

**Specific Changes**:
7. **Bug 2, split the effect**:
   - Add `const colorRef = useRef(activeColor);`.
   - Lifecycle effect keeps `start`, interval, unload, listeners and `close`, with deps `[client]`; the interval sends `client.sendPresencePing(colorRef.current)` and also calls `setEphemeralTick((t) => t + 1)` so expired claims re-render (Bug 4).
   - New effect `[client, activeColor]`: `colorRef.current = activeColor; client.sendPresencePing(activeColor);`. It runs after the lifecycle effect, so the first ping still follows `start()` as today.
8. **Bug 5, session gate**: `App` becomes a small gate; the current body becomes `Board` in the same file, receiving `roomId`, `name`, `key`, `create`, `wsUrl` and `onRefused` as props.
   - Session, resolved once (`useMemo`): read `room`, `invite`, `actor`, `ws` from the URL. With no `room`: `roomId = crypto.randomUUID()`, `keys = newCanvasKeys()`, `localStorage.setItem("wb:host:" + roomId, JSON.stringify(keys))`, and `history.replaceState` to the same URL with `room` set (other parameters kept; keys never written to the URL).
   - Key choice: `invite` if present; else the stored `wb:host:<roomId>` keys → host key plus `create: { editorKey, viewerKey }`; else no key → show the refusal page with "invalid invite link" without connecting (D11).
   - Name: `?actor=` if present, else `localStorage.getItem("wb:name")`, else render a "Your name" form (one text input and a Join button, inline JSX). Submit trims the value, requires 1 to 32 characters, saves it under `wb:name`, and renders `Board`.
   - Refusal: `refusal` state; when set, render a full-page message with the reason and nothing else.
9. **Bug 5, board wiring** (in `Board`):
   - `createWhiteboardClient({ roomId, actor: name, credentials: JSON.stringify({ name, key, ...(create ? { create } : {}) }), url: wsUrl })`. `actor` equals the actor the server stamps, so local echo matching is unchanged.
   - In the lifecycle effect: `const unsubRefused = client.onJoinRefused((reason) => { client.close(); onRefused(reason); });` and unsubscribe in cleanup.
   - `const role = roleFromKey(key); const isViewer = role === "observer";` and `readOnly = isViewer` (bug 6 adds `|| historicalState !== null`).
   - `handleDeleteSelected` starts with `if (readOnly) return;` (covers the Delete/Backspace shortcut and the toolbar button; D9).
   - `Toolbar` gets `canEdit={!isViewer}` and, only when `role === "host"` and stored keys exist, `onCopyEditorLink` / `onCopyViewerLink`: `void navigator.clipboard.writeText(inviteLink(location.origin + location.pathname, roomId, keys.editorKey))` (same for viewer).
   - `Scrubber` gets `canRestore={role === "host"}`.
   - `Canvas` gets `readOnly={readOnly}`.
10. **Bug 6**: `readOnly = isViewer || historicalState !== null`.

**File**: `whiteboard/src/ui/components/Toolbar.tsx`

**Function**: `Toolbar`

**Specific Changes**:
11. **Bug 5, viewer and host controls**: new props `canEdit: boolean`, `onCopyEditorLink?: () => void`, `onCopyViewerLink?: () => void`. When `canEdit` is false, the tool buttons, the colour palette and the delete button are not rendered. "Copy editor link" and "Copy viewer link" buttons render only when their callback is given. History view does not change `canEdit`, so hosts and editors keep the toolbar while scrubbing.

**File**: `whiteboard/src/ui/components/Scrubber.tsx`

**Function**: `Scrubber`

**Specific Changes**:
12. **Bug 5, host-only Restore**: new prop `canRestore: boolean`; the "Restore to This Point" button (`:56-68`) renders only when it is true. The read-only notice stays for everyone.

**File**: `whiteboard/src/ui/components/Canvas.tsx`

**Function**: `Canvas`, `handlePointerDown`, `handlePointerMove`, `handlePointerUp`, `handleSelectShape`, `handleEndConnectorTo`, `handleUpdateLabel`

**Specific Changes**:
13. **Bug 3, release race**:
    - `const pressRef = useRef<{ released: boolean } | null>(null);`
    - In `handleSelectShape`, before the await: `const press = { released: false }; pressRef.current = press;`. After it: `switch (claimOutcome(claimRes.ok, press.released))`: `"drag"` → existing `setDragging`; `"release"` → `void client.releaseElement(shape.id)`; `"none"` → return.
    - In `handlePointerUp` (also bound to pointerleave): `if (pressRef.current) pressRef.current.released = true; pressRef.current = null;` before the existing branches.
14. **Bug 4, server decides**: delete lines 226-230 (the local claim check).
15. **Bug 4, lock display**: line 365 becomes `const isClaimedByPeer = claim !== undefined && claim.actor !== client.actor && isClaimActive(claim, { time: Date.now() });` (import `isClaimActive` from `../../domain/app.js`). `Date.now()` is in the UI, outside reducer rules.
16. **Bug 5 (viewers) and Bug 6 (history view), read-only guard**: new prop `readOnly: boolean`, added in commit 1 for viewers. Return early when `readOnly` in the create branch of `handlePointerDown`, in `handleSelectShape` after `onSelectShape(shape.id)` (selection still allowed), in `handleEndConnectorTo`, and in `handleUpdateLabel`. Pass `readOnly` to each `ShapeItem`. Bug 6 needs no Canvas change, only the App wiring in item 10.
17. **Bug 8, throttle**: `const lastCursorAt = useRef(0); const lastPreviewAt = useRef(0);`. Before `sendDragPreview` (`:186`) and `sendCursor` (`:196`): `const now = Date.now(); if (passesThrottle(ref.current, now)) { ref.current = now; send(); }`. The local `setDragging` update stays unthrottled so the local shape moves smoothly. The dragging branch already returns before the cursor send, so no cursor goes out while dragging. `endDrag` sends `drag_end` unthrottled. Comment: `shortcut: no trailing send, the last cursor position can lag up to 120 ms; add a trailing timer if peers notice.`
18. **Bug 9**: add `pointerEvents="none"` to the grid `<rect>` (`:333`). Presses on empty space then target the `<svg>`.
19. **Bug 12, shape IDs**: `` `rect-${crypto.randomUUID()}` ``, and the same for `ellipse-`, `sticky-`, `conn-` (`:113, 128, 143, 263`). The kind prefix stays for readable logs.

**File**: `whiteboard/src/ui/components/ShapeItem.tsx`

**Function**: `ShapeItem`

**Specific Changes**:
20. **Bug 5 / Bug 6, read-only text**: new prop `readOnly: boolean` (commit 1). The sticky textarea gets `readOnly={readOnly}`; `onDoubleClick` does nothing when `readOnly`.
21. **Bug 7, sticky textarea** (commit 2):
    - `onPointerDown={(e) => e.stopPropagation()}` on the textarea, so no select/claim/drag and no canvas pan.
    - Local draft: reuse `isEditingLabel` and `labelDraft`. `value={isEditingLabel ? labelDraft : shape.label ?? ""}`. `onFocus`: `sentRef.current = shape.label ?? ""; setLabelDraft(sentRef.current); setIsEditingLabel(true)`.
    - `commitSticky(text)`: clear the timer; if `text !== sentRef.current`, set `sentRef.current = text` and call `onUpdateLabel(shape.id, text)`.
    - `onChange`: `setLabelDraft(v)`; restart a 500 ms `setTimeout(() => commitSticky(v))` held in `timerRef`.
    - `onBlur`: `commitSticky(labelDraft); setIsEditingLabel(false)`.
    - `useEffect(() => () => clearTimeout(timerRef.current), [])` for unmount.
    - The rectangle/ellipse input path (`handleLabelBlur`, `handleLabelKeyDown`) is untouched (3.13).

**File**: `whiteboard/src/domain/app.ts`

**Specific Changes**:
22. **Bug 4 support**: `isClaimActive(claim, ctx: Pick<Context, "time">)`. Every existing caller passes a full `Context`, which still type-checks; the body is unchanged.
23. **Bug 10**: `initialState(): WhiteboardState` (drop `_ctx`; a shorter parameter list satisfies the `AppDefinition` signature).

**File**: `whiteboard/src/domain/schemas.ts`

**Function**: `restoreBoardSchema.safeParse`

**Specific Changes**:
24. **Bug 11**: after the container checks, loop:
    ```
    for (const pool of [snapshot.shapes, snapshot.deletedShapes]) {
      for (const [key, shape] of Object.entries(pool)) {
        const r = createShapeSchema.safeParse({ shape });
        if (!r.success) return r;
        if ((shape as { id: string }).id !== key) return fail(`snapshot key '${key}' does not match shape.id`);
      }
    }
    ```
    The loop is pure and integer-only, so determinism holds. A schema failure is rejected before logging, like every other schema failure (3.10).

**Lint and typecheck files (Bug 10)**:
25. `git rm whiteboard/src/index.js whiteboard/test/smoke.test.js` (compiled leftovers; `index.ts` and `smoke.test.ts` stay).
26. `whiteboard/src/domain/summary.ts:1`: drop `Shape` from the import.
27. `whiteboard/test/app.test.ts:69`, `whiteboard/test/server.test.ts:26`: `let` → `const`.
28. `whiteboard/test/client.test.ts:87`, `presence.test.ts:86`, `summary.test.ts:88`: `schedule: () => () => {}`.
29. `whiteboard/test/server.test.ts:207`: `expect((snap2?.state as WhiteboardState | undefined)?.shapes["rect-srv-1"]?.x).toBe(15);` with a type import of `WhiteboardState`.

**Test fixture update (caused by Bug 5 fix)**:
30. New `whiteboard/test/prefix-authenticator.ts` exports `prefixAuthenticator: Authenticator` with the old `defaultAuthenticator` body unchanged (empty → `guest-<n>` editor, `host…` → host, `observer…` → observer, else editor). `client.test.ts:6`, `presence.test.ts:6`, `server.test.ts:8` and `summary.test.ts:6` import it instead of `defaultAuthenticator`; the gateway setups (`client.test.ts:53`, `presence.test.ts:52`, `server.test.ts:73`, `summary.test.ts:54`) pass it. Fix the comment at `summary.test.ts:182` to say the test authenticator grants host by prefix. The file is not named `*.test.ts`, so vitest does not run it; `tsconfig.test.json` and lint cover it through `whiteboard/test/**/*.ts`.
31. New `whiteboard/test/room-auth.test.ts` covers `createRoomAuthenticator` (see Testing Strategy).

### Decisions the user can override

- **D1 Credential format**: join credentials are JSON in the existing `credentials` string: `{"name", "key", "create"?: {"editorKey", "viewerKey"}}`. No change to the join message in `contracts` or `transport`. The server parses it with `JSON.parse` in a `try` and checks each field at the trust boundary.
- **D2 Keys**: each key is a role prefix (`h_`, `e_`, `v_`) plus `crypto.randomUUID()` (122 random bits). The client reads its role from the prefix for display only; the server grants roles only by comparing against the keys it registered.
- **D3 Constant-time compare**: `timingSafeEqual` after a length check. All well-formed keys have the same length, so the length check leaks nothing.
- **D4 First `create` wins**: `create` registers a room only if the server does not know it; later `create` messages for that room are ignored and the presented key is checked normally. Because room IDs are random UUIDs, a stranger cannot guess a live room ID.
- **D5 Throttle interval 120 ms** (requirement says "about 100 ms"): at 100 ms the sustained rate during a drag is 10 previews/s + 0.4 pings/s, which exceeds the 10/s refill and slowly drains the bucket. At 120 ms it is 8.3 + 0.4 = 8.7/s, leaving headroom for `drag_end`.
- **D6 Restore key equals id**: kept, one line, prevents a map entry whose key disagrees with its shape.
- **D7 ID format**: kind prefix + UUID for shapes, bare UUID for action IDs and room IDs; injected `newActionId` still wins.
- **D8 Helpers in `ui/types.ts`**: `passesThrottle`, `claimOutcome`, `newCanvasKeys`, `roleFromKey` and `inviteLink` live in the existing UI `.ts` module so tests can import them without JSX support or React testing libraries.
- **D9 Selection and Delete while read-only**: clicking a shape while `readOnly` (viewer or history view) still selects it, with no action submitted. `handleDeleteSelected` returns early while `readOnly`, so the Delete/Backspace shortcut and the toolbar delete submit nothing. The guard lands in commit 1 for viewers; bug 6 makes it cover history view by widening `readOnly`.
- **D10 Known limits of bug 5**:
  - Keys live in server memory and are lost on restart, together with the in-memory log. After a restart the host's browser re-creates the room on its next reconnect (it still has the keys and sends `create`), but until then invite links get "canvas not found", and whoever re-creates a room ID first becomes its host.
  - Two people who type the same name share one actor ID (presence, claims and log attribution merge).
  - Anyone holding an editor or viewer link can pass it on; there is no revocation.
  - Local use only (`localhost`, `ws://`); cross-machine sharing is a future feature.
- **D11 Host URL carries no key; missing key fails fast**: host keys stay in `localStorage`, so the host's address bar is safe to show or share. A `?room=` URL with no `invite` and no stored host keys shows "invalid invite link" without connecting, because the likely cause is someone copying the host's address bar instead of an invite link.
- **D12 Bug 1 fixed at its source**: the fix is in `packages/transport` with `globalThis.crypto.randomUUID()`, not a Vite alias or a whiteboard-only import path. `game2`'s three transport-dependent packages (`match-server`, `net-client`, `spike/syncengine`) are checked by build and tests but not edited.
- **D13 No new ID dependency**: room IDs, keys, shape IDs and action IDs use the platform's `crypto.randomUUID()` (browser and Node ≥ 20), which meets the "no hand-written ID generation" rule without a new package, since use is local-only for now.
- **D14 Commit grouping**: commit 1 = bugs 1, 2, 3, 4, 5, 10 plus the spec folder; commit 2 = bugs 6, 7, 8, 9, 11, 12. The `readOnly` Canvas and ShapeItem props arrive in commit 1 for viewers; bug 6 in commit 2 also sets `readOnly` while viewing history.
- **D15 Room lease (found while verifying commit 1)**: the rooms package renews a room's lease only on join and submit, and never re-acquires a lapsed one, so a canvas idle for the default 60 s refuses every action with "owned by another node". The shared package is left as is (game2 depends on it); `createWhiteboardServer` sets `leaseTtl` to 7 days, the same workaround game2's match server uses. Several servers sharing rooms would need a timer that renews open rooms' leases.

## Testing Strategy

### Validation Approach

The testing strategy follows a two-phase approach: first, surface counterexamples that demonstrate the bug on unfixed code, then verify the fix works correctly and preserves existing behavior. Tests go into existing files, plus one new file for the room authenticator (`whiteboard/test/room-auth.test.ts`), and use the installed `vitest` 2.1.8 and `fast-check` 4.10.2; no new dependencies. React components have no test harness in this repo, so UI fixes are tested through the pure helpers they call plus a short manual checklist.

### Exploratory Bug Condition Checking

**Goal**: Surface counterexamples that demonstrate the bug BEFORE implementing the fix. Confirm or refute the root cause analysis. If we refute, we will need to re-hypothesize.

**Test Plan**: Write the server, schema and client tests below against the unfixed code and run `pnpm vitest run whiteboard` once. Reproduce the UI bugs by hand under `pnpm dev`.

**Test Cases**:
1. **Host prefix test** (`server.test.ts`): the server's default authenticator (`defaultAuthenticator` on unfixed code) given `{ credentials: "host-evil" }` resolves to role `host` (will fail the "never host" assertion on unfixed code). When bug 5 is fixed, this test moves to `room-auth.test.ts` against `createRoomAuthenticator()` with the same assertion; there it is refused with "invalid credentials".
2. **Invalid restore test** (`schemas.test.ts`): `restoreBoardSchema.safeParse` on a snapshot with `kind: "blob"`, `width: -1`, a missing `id`, a connector without endpoints, or key ≠ id returns success (will fail on unfixed code).
3. **Restore not logged test** (`summary.test.ts` harness): a host (`"host-alice"`) submits an invalid snapshot; it is accepted and the head seq advances (will fail on unfixed code).
4. **Action ID test** (`client.test.ts`): default action IDs match `^${actor}-\d+-\d+$` instead of a UUID (will fail on unfixed code).
5. **Typecheck and lint** : `pnpm lint` reports 29 errors; `pnpm typecheck:tests` fails at `server.test.ts:207` (fails on unfixed code).
6. **Manual UI reproductions** (fail on unfixed code): blank page under `pnpm dev` (Bug 1); colour click then create a shape in a second tab, first tab does not update (Bug 2); quick click leaves shape on cursor (Bug 3); a stale claim blocks a press and shows the badge after 60 s (Bug 4); `?actor=host-evil` can restore an empty board (Bug 5); history-view drag logs entries (Bug 6); fast typing in a sticky drops characters (Bug 7); DevTools WS frames show > 10 ephemeral sends/s (Bug 8); empty-canvas drag does not pan (Bug 9); rapid double-create logs a duplicate rejection (Bug 12).

**Expected Counterexamples**:
- `{ credentials: "host-evil" } → role "host"`; `{ shapes: { a: { kind: "blob" } } } → success`.
- Possible causes: prefix-based role check, shallow schema, `Date.now()` IDs, effect deps, missing release flag. These match the root causes above; if any reproduction disagrees, re-check that cause before fixing.

### Fix Checking

**Goal**: Verify that for all inputs where the bug condition holds, the fixed function produces the expected behavior.

**Pseudocode:**
```
FOR ALL X WHERE isBugCondition(X) DO
  result := F'(X)
  ASSERT expectedBehavior(X, result)
END FOR

FUNCTION expectedBehavior(X, result)
  CASE C1:  NO "node:" import reachable from ui/main.tsx AND board renders
  CASE C2:  client.close NOT called AND ping(newColor) sent AND later pings carry newColor
  CASE C3:  dragging = null AND claimOutcome(granted, released=true) IN {"release","none"}
            AND (granted IMPLIES release_element submitted)
  CASE C4:  press:  claim_element submitted AND (dragging != null IFF server accepted AND NOT released)
            render: lockShown = isClaimActive(claim, { time: now })
  CASE C5:  role = "host" IFF key = hostKey(roomId); "editor" IFF key = editorKey(roomId);
            "observer" IFF key = viewerKey(roomId); otherwise refused with the matching reason
            AND identity.actor = trim(name) AND no key IN identity, log or reject message
  CASE C6:  submittedActions = []
  CASE C7:  no claim AND no drag AND textarea.value = typedText
            AND count(label_shape) = count(bursts WHERE finalText != lastSent)
  CASE C8:  FOR consecutive accepted sends a, b: b.time - a.time >= THROTTLE_MS
  CASE C9:  isPanning = true AND selection = null
  CASE C10: exitCode(pnpm lint) = 0 AND exitCode(pnpm typecheck:tests) = 0
  CASE C11: schema fails AND action rejected AND log length unchanged
  CASE C12: ids pairwise distinct AND (injected newActionId IMPLIES it is used)
END FUNCTION
```

### Preservation Checking

**Goal**: Verify that for all inputs where the bug condition does NOT hold, the fixed function produces the same result as the original function.

**Pseudocode:**
```
FOR ALL X WHERE NOT isBugCondition(X) DO
  ASSERT F(X) = F'(X)
END FOR
```

**Testing Approach**: Property-based testing is recommended for preservation checking because:
- It generates many test cases automatically across the input domain
- It catches edge cases that manual unit tests might miss
- It provides strong guarantees that behavior is unchanged for all non-buggy inputs

**Test Plan**: Run the existing 53 whiteboard tests and all package tests on the unfixed code first and record them green (except the lint/typecheck failures). Then add property tests that compare old and new outputs where the old logic is still expressible, and pin observed behaviour where it is not.

**Test Cases**:
1. **Observer and editor roles preserved**: the existing `server.test.ts` case where `"observer-bob"` submits and gets `FORBIDDEN` keeps passing with `prefixAuthenticator`; in `room-auth.test.ts`, a viewer-key connection gets `observer` and its submission is `FORBIDDEN` and not logged, and an editor-key connection gets `editor` with actor = name.
2. **Valid restore preserved**: snapshots built by applying random valid `create_shape`/`move_shape`/`delete_shape` sequences still pass `restoreBoardSchema`, and a host restore still succeeds (the `summary.test.ts` case with `prefixAuthenticator`, and a host-key restore in `room-auth.test.ts`).
3. **Reducer rules preserved**: existing `app.test.ts` claim and determinism tests pass unchanged; `isClaimActive` returns the same value for full `Context` inputs.
4. **Transport preserved**: existing `packages/transport` tests (`ws.test.ts`, `backpressure.test.ts`, session tests) pass unchanged with the global `crypto`.
5. **Drag lifecycle preserved**: existing `client.test.ts` ghost-preview, `drag_end` and single `move_shape` tests pass unchanged.

### Unit Tests

- `room-auth.test.ts`: host join with `create` → `host` with actor = trimmed name; editor key → `editor`; viewer key → `observer`; a name starting with `host` and an editor key → `editor`; a name starting with `observer` and the host key → `host`; unknown room without `create` → "canvas not found"; well-formed wrong key → "invalid invite link"; second `create` with different keys for a known room → keys unchanged, its host key refused with "invalid invite link"; `""`, `"host-evil"`, `"{"`, a name of 0 or 33 characters after trimming, a key without a valid prefix or UUID, `create` with an `h_` editor key → "invalid credentials"; two authenticator instances do not share rooms.
- `schemas.test.ts`: `restoreBoardSchema` rejects unknown kind, negative or fractional width, missing id, connector without endpoints, key ≠ id, each in both `shapes` and `deletedShapes`; accepts an empty board and a board of valid shapes.
- `ui.test.ts`: `claimOutcome` truth table (4 cases); `passesThrottle(0, 119)` false, `passesThrottle(0, 120)` true; `newCanvasKeys()` returns three keys with `h_`, `e_`, `v_` prefixes that `roleFromKey` maps to `host`, `editor`, `observer`; `roleFromKey("x")` is `undefined`; `inviteLink("http://localhost:3000/", "r1", "e_k")` is `http://localhost:3000/?room=r1&invite=e_k`.
- `client.test.ts`: default action ID is a UUID (`/^[0-9a-f-]{36}$/`); injected `newActionId` is used; a `reject` with `actionId: "join"` from the fake transport reaches `onJoinRefused` with its message, and other rejects do not.
- `app.test.ts`: `isClaimActive(claim, { time })` true at `claim.time + CLAIM_TTL`, false one ms later.

### Property-Based Tests

- **Room keys (Properties 5, 14)**: for arbitrary names (1 to 32 characters after trimming, any prefix) and keys from `newCanvasKeys()`, after a `create` the role is decided by the key alone, the actor is the trimmed name, and no actor contains any key; for arbitrary other well-formed keys the join is refused with "invalid invite link"; for arbitrary strings that are not valid join credentials JSON the join is refused with "invalid credentials".
- **Restore schema (Properties 11, 13)**: arbitrary valid shapes keyed by id pass; applying one random mutation (bad kind, non-positive or non-integer size, deleted id, key ≠ id, connector missing endpoint) to one random entry fails.
- **Throttle (Property 8)**: for an arbitrary sorted array of timestamps, filtering with `passesThrottle` and a running `last` yields accepted times pairwise ≥ 120 ms apart, and the first timestamp ≥ 120 is always accepted.

### Integration Tests

- **Room keys end to end** (`room-auth.test.ts`, FakeTransport + gateway + `createWhiteboardServer`, the same harness style as `server.test.ts`): the host joins with `create`; an editor and a viewer join with their keys; the viewer's `create_shape` is rejected `FORBIDDEN` and not logged; the editor's `restore_board` is rejected and not logged; the host restores a valid snapshot; a wrong key and an unknown room get `reject` with `actionId: "join"` and the messages "invalid invite link" and "canvas not found"; no log entry and no reject message contains any key.
- **Prefix fixtures** (`summary.test.ts` harness with `prefixAuthenticator`): `host-alice` still restores a valid snapshot; an invalid snapshot from `host-alice` is rejected and not logged.
- **Build and checks**: `pnpm build`, `pnpm lint`, `pnpm typecheck:tests`, `pnpm test` at the root, and `vite build` in `whiteboard/`.
- **Manual UI checklist under `pnpm dev`** (window A opens the app with no `?room=` and becomes host; window B uses A's editor link; window C, a private window, uses A's viewer link): page renders with no `node:crypto` error; A's URL shows only `?room=`; first visit asks for a name; refreshing A keeps the host buttons; colour click keeps sync and peers see the new colour; quick click selects and leaves no lock in the other window; a 60 s-old claim shows no badge and can be dragged; C sees no tools, palette, delete or Restore and cannot change the board; a tampered `invite` shows "invalid invite link"; history-view drag/type/connector/Delete submits nothing; sticky typing keeps all characters and logs one entry per pause; WS frames show ≤ ~9 ephemeral sends/s while moving or dragging; empty-canvas drag pans and deselects; two fast rectangle creates both appear.
