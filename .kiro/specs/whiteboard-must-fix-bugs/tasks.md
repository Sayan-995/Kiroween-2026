# Implementation Plan

## Overview

Bug numbers, bug conditions (C1 to C12) and design properties follow the table in `bugfix.md`; design.md uses the same numbering.

| Bug | Summary | Design property | Commit | Tasks |
|-----|---------|-----------------|--------|-------|
| 1 | dev server `node:crypto` | 1, 16 | 1 | 3 |
| 2 | colour disconnects | 2 | 1 | 5 |
| 3 | quick click | 3 | 1 | 6 |
| 4 | stale claim lock | 4 | 1 | 7 |
| 5 | creator is host, editor/viewer links | 5, 14 | 1 | 8 |
| 6 | history view submits | 6 | 2 | 11 |
| 7 | sticky editing | 7 | 2 | 12 |
| 8 | ephemeral rate | 8 | 2 | 13 |
| 9 | empty-canvas pan | 9 | 2 | 14 |
| 10 | lint / typecheck | 10 | 1 | 4 |
| 11 | restore schema | 11, 13 | 2 | 15 |
| 12 | IDs | 12 | 2 | 16 |

Work lands in two commits, agreed with the user (design D14). Commit 1 = bugs 1, 2, 3, 4, 5, 10 plus the spec folder (tasks 1 to 9). Commit 2 = bugs 6, 7, 8, 9, 11, 12 (tasks 10 to 18). The `readOnly` Canvas and ShapeItem props are added in commit 1 for viewers (task 8.11); bug 6 later also sets `readOnly` while viewing history (task 11). Exploration tests for commit-2 bugs are written at the start of commit 2 (task 10), so commit 1 contains no failing tests.

Fix order inside commit 1: bug 1 first (manual UI checks need the dev server), bug 10 next (later tasks use `pnpm lint` and `pnpm typecheck:tests` as checks), then bugs 2, 3, 4, 5. Rules for every task: no new dependencies (`vitest` 2.1.8 and `fast-check` 4.10.2 are already installed), do not touch `game2`, no log or hash format change, new tests go into existing test files except `whiteboard/test/room-auth.test.ts` and the test-only `whiteboard/test/prefix-authenticator.ts`.

## Tasks

- [x] 1. Write bug condition exploration tests (commit 1 bugs)
  - **Property 1: Bug Condition** - Automatable bug conditions for commit 1 (host prefix, lint and test typecheck)
  - **CRITICAL**: These tests MUST FAIL on unfixed code. Failure confirms the bugs exist
  - **DO NOT attempt to fix the test or the code when it fails**
  - **NOTE**: These tests encode the expected behavior. They validate the fixes when they pass after implementation
  - **GOAL**: Surface counterexamples that demonstrate the bugs exist
  - **Scoped PBT Approach**: The bugs are deterministic, so scope each property to the concrete failing cases below
  - Write tests only against APIs that exist today (`defaultAuthenticator`), so they fail on behaviour, not on a missing import
  - Bug 5 (C5: `X.kind = "join" AND X.name STARTS WITH "host"`, among others), in `whiteboard/test/server.test.ts`: assert that the server's default authenticator (`defaultAuthenticator` on unfixed code) given `{ credentials: "host-evil" }` never resolves to role `"host"`: `const r = await auth.authenticate(conn, { roomId, credentials: "host-evil" }).catch(() => undefined); expect(r?.role).not.toBe("host")`. Task 8.1 moves this test to `room-auth.test.ts` against `createRoomAuthenticator()` with the same assertion
  - Bug 10 (C10): run `pnpm lint` and `pnpm typecheck:tests` at the repo root and record the output (expected: 29 lint errors, all in `whiteboard`; typecheck error at `whiteboard/test/server.test.ts:207`)
  - Bugs 1, 2, 3, 4, 6, 7, 8, 9 and the UI half of 5 and 12 have no React test harness. Record their counterexamples by reading the code at the lines cited in the design ("Examples" and "Hypothesized Root Cause"); for bug 1 also run `grep -rn '"node:' packages/transport/src` and record `ws-server.ts:1`. Do not start `pnpm dev` here; manual checks run in tasks 9 and 18
  - Run `pnpm vitest run whiteboard` on UNFIXED code
  - **EXPECTED OUTCOME**: The bug 5 test FAILS (this proves the bug exists); `pnpm lint` and `pnpm typecheck:tests` fail
  - Document counterexamples found (for example `{ credentials: "host-evil" } → role "host"`) and confirm they match the root causes in the design; if one disagrees, re-check that cause before fixing
  - Mark task complete when the tests are written, run, and the failures are documented
  - _Requirements: 1.6, 1.13, 1.14, 2.6, 2.13, 2.14_

- [x] 2. Write preservation property tests (BEFORE implementing fix)
  - **Status after commit 1**: done except the valid-restore property and the injected `newActionId` test, which move to tasks 15 and 16 (bugs 11 and 12, commit 2). The claim TTL boundary test is in `app.test.ts` and the distinct connection ID test is in `packages/transport/src/ws.test.ts`
  - **Property 2: Preservation** - Reducer rules, observer role, valid restore, claim TTL, injected action IDs, transport IDs
  - **IMPORTANT**: Follow observation-first methodology: run the UNFIXED code on non-buggy inputs, record what it returns, then assert that
  - Observe: `pnpm test` at the root on unfixed code; record the 53 whiteboard tests and all package tests (including `packages/transport`) as green, apart from the new task 1 test
  - Observer role (3.5, design Property 14): confirm the existing `server.test.ts` case where `"observer-bob"` submits and gets `FORBIDDEN` passes. It keeps running with the test-only `prefixAuthenticator` (task 8.4), and task 8.1 mirrors it for viewer keys
  - Valid restore (¬C11, design Property 13), in `schemas.test.ts`: `fast-check` property that applies a random sequence of valid `create_shape`, `move_shape` and `delete_shape` actions through `whiteboardApp.apply`, then asserts `restoreBoardSchema.safeParse` succeeds on `{ snapshotState: state }` (use the payload field names the schema expects). Include the empty board
  - Claim TTL (3.4), in `whiteboard/test/app.test.ts`: `isClaimActive(claim, ctx)` with a full `Context` is true at `ctx.time = claim.time + CLAIM_TTL` and false one ms later
  - Injected action IDs (2.17 second half), in `client.test.ts`: a client built with `newActionId: () => "fixed-<n>"` logs that ID
  - Transport (3.11): confirm the existing `packages/transport` tests assert distinct connection IDs; if none does, add one test in the existing transport test file that opens a few connections and asserts their IDs are pairwise distinct
  - Run tests on UNFIXED code
  - **EXPECTED OUTCOME**: Tests PASS (this confirms the baseline behaviour to preserve)
  - Mark task complete when tests are written, run, and passing on unfixed code
  - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.9, 3.10, 3.11_

- [x] 3. Bug 1 - Blank page under `pnpm dev` (`node:crypto` in the browser bundle)

  - [x] 3.1 Use the global `crypto` in the WebSocket server transport
    - In `packages/transport/src/ws-server.ts`, delete line 1 (`import { randomUUID } from "node:crypto"`) and change line 75 to `const conn: ConnectionId = globalThis.crypto.randomUUID();`
    - Node ≥ 20 provides `globalThis.crypto`; `@types/node` 20.17 types it. No other change in the package (design D12)
    - _Bug_Condition: C1, `X.kind = "load_ui" AND moduleGraph("@syncengine/transport") CONTAINS import("node:crypto")`_
    - _Expected_Behavior: no `node:` import reachable from `whiteboard/src/ui/main.tsx`; board renders; connection IDs stay pairwise distinct (design Property 1)_
    - _Preservation: distinct IDs, heartbeat and backpressure unchanged (3.11)_
    - _Requirements: 1.1, 2.1, 3.11_

  - [x] 3.2 Verify bug 1 fix
    - `grep -rn '"node:' packages/transport/src packages/client/src packages/canonical/src packages/contracts/src whiteboard/src/client whiteboard/src/domain whiteboard/src/ui` returns nothing
    - `pnpm vitest run packages/transport` passes, including the distinct-ID check from task 2
    - `pnpm build` passes, including `game2`'s transport-dependent packages (`match-server`, `net-client`, `spike/syncengine`), which are checked but not edited
    - Browser check is in task 9
    - _Requirements: 2.1, 3.2, 3.11, 3.18_

- [x] 4. Bug 10 - `pnpm lint` and `pnpm typecheck:tests` fail

  - [x] 4.1 Remove the stray compiled files
    - `git rm whiteboard/src/index.js whiteboard/test/smoke.test.js` (compiled leftovers; `index.ts` and `smoke.test.ts` stay). Confirm first that each `.js` is a compiled copy of its `.ts` sibling
    - _Bug_Condition: C10, `X.kind IN {"pnpm lint", "pnpm typecheck:tests"}`_
    - _Requirements: 1.13, 2.13_

  - [x] 4.2 Fix the unused imports and parameter in source
    - `whiteboard/src/ui/types.ts:1` and `whiteboard/src/domain/summary.ts:1`: drop the unused `Shape` import
    - `whiteboard/src/domain/app.ts:79`: `initialState(): WhiteboardState` (drop `_ctx`; a shorter parameter list still satisfies `AppDefinition`)
    - _Preservation: `initialState` returns the same state, so hashes are unchanged (3.3)_
    - _Requirements: 1.13, 2.13, 3.3_

  - [x] 4.3 Fix the test files
    - `whiteboard/test/app.test.ts:69` and `whiteboard/test/server.test.ts:26`: `let` → `const`
    - `whiteboard/test/client.test.ts:87`, `whiteboard/test/presence.test.ts:86`, `whiteboard/test/summary.test.ts:88`: `schedule: () => () => {}`
    - `whiteboard/test/server.test.ts:207`: `expect((snap2?.state as WhiteboardState | undefined)?.shapes["rect-srv-1"]?.x).toBe(15);` with `import type { WhiteboardState }` from the domain module
    - Make sure the tests added in tasks 1 and 2 are lint-clean too
    - _Requirements: 1.13, 1.14, 2.13, 2.14_

  - [x] 4.4 Verify bug 10 fix
    - `pnpm lint` at the root reports zero errors, and packages outside `whiteboard` stay clean
    - `pnpm typecheck:tests` at the root passes
    - `pnpm test`: everything green except the task 1 bug 5 test
    - From here on, every task ends with `pnpm lint` and `pnpm typecheck:tests` passing
    - _Requirements: 2.13, 2.14, 3.1, 3.18_

- [x] 5. Bug 2 - Colour change permanently disconnects the tab

  - [x] 5.1 Split the client lifecycle effect from the colour effect in `whiteboard/src/ui/App.tsx`
    - Add `const colorRef = useRef(activeColor);`
    - The lifecycle effect (`App.tsx:53-91`) keeps `start`, the 2.5 s interval, the unload handler, the listeners and `close`, with deps `[client]`. The interval sends `client.sendPresencePing(colorRef.current)` and calls `setEphemeralTick((t) => t + 1)` so expired claims re-render (used by bug 4)
    - New effect with deps `[client, activeColor]`: `colorRef.current = activeColor; client.sendPresencePing(activeColor);`. It is declared after the lifecycle effect, so the first ping still follows `start()`
    - _Bug_Condition: C2, `X.kind = "select_color" AND X.newColor != X.prevColor`_
    - _Expected_Behavior: same client stays started, no `close()` call, one ping with the new colour per change, later pings and cursors carry it (design Property 2)_
    - _Preservation: ping on start, every 2.5 s, `presence_leave` on unload (3.12)_
    - _Requirements: 1.2, 2.2, 3.12_

  - [x] 5.2 Verify bug 2 fix
    - `pnpm lint`, `pnpm typecheck:tests`, `pnpm build`; existing `presence.test.ts` passes
    - Browser check is in task 9
    - _Requirements: 2.2, 3.12_

- [x] 6. Bug 3 - Quick click leaves the shape stuck to the cursor and claimed

  - [x] 6.1 Write the `claimOutcome` fix-check test first
    - In `whiteboard/test/ui.test.ts`: truth table for `claimOutcome(granted, released)`: `(true, false) → "drag"`, `(true, true) → "release"`, `(false, false) → "none"`, `(false, true) → "none"`
    - Run it; it fails because the helper does not exist yet
    - _Requirements: 2.3_

  - [x] 6.2 Add the helper to `whiteboard/src/ui/types.ts`
    - `export function claimOutcome(granted: boolean, released: boolean): "drag" | "release" | "none" { return !granted ? "none" : released ? "release" : "drag"; }`
    - _Requirements: 2.3_

  - [x] 6.3 Track release during the claim round trip in `whiteboard/src/ui/components/Canvas.tsx`
    - `const pressRef = useRef<{ released: boolean } | null>(null);`
    - In `handleSelectShape`, before the await: `const press = { released: false }; pressRef.current = press;`. After it, switch on `claimOutcome(claimRes.ok, press.released)`: `"drag"` → existing `setDragging`; `"release"` → `void client.releaseElement(shape.id)`; `"none"` → return
    - In `handlePointerUp` (also bound to pointerleave), before the existing branches: `if (pressRef.current) pressRef.current.released = true; pressRef.current = null;`
    - _Bug_Condition: C3, `X.kind = "press_shape" AND X.tool = "select" AND X.shape.kind != "connector" AND X.releasedAt <= X.claimSettledAt`_
    - _Expected_Behavior: no drag active after release; granted-after-release claim is released; refused claim leaves nothing (design Property 3)_
    - _Preservation: a press still held when the claim is granted drags as before; granted-then-release-without-move still calls `endDrag(id, 0, 0)` (3.7)_
    - _Requirements: 1.3, 2.3, 3.7_

  - [x] 6.4 Verify bug 3 fix
    - `ui.test.ts` `claimOutcome` test passes; existing `client.test.ts` drag lifecycle tests (ghost preview, `drag_end`, one `move_shape`) pass
    - Browser check is in task 9
    - _Requirements: 2.3, 3.7_

- [x] 7. Bug 4 - Stale claim of a departed user locks the shape for everyone

  - [x] 7.1 Write the `isClaimActive` time-only fix-check test first
    - In `whiteboard/test/app.test.ts`: `isClaimActive(claim, { time: claim.time + CLAIM_TTL })` is true and `isClaimActive(claim, { time: claim.time + CLAIM_TTL + 1 })` is false
    - It fails `pnpm typecheck:tests` on unfixed code because the parameter requires a full `Context`
    - _Requirements: 2.5_

  - [x] 7.2 Widen the `isClaimActive` parameter in `whiteboard/src/domain/app.ts:11`
    - `isClaimActive(claim, ctx: Pick<Context, "time">)`; body unchanged. Existing callers pass a full `Context`, which still type-checks
    - _Preservation: same result for every existing call, so claim rules are unchanged (3.4)_
    - _Requirements: 2.5, 3.4_

  - [x] 7.3 Delete the browser-side claim check
    - In `Canvas.tsx` `handleSelectShape`, delete lines 226-230 that return early on any foreign claim. The server decides; a refused claim yields `"none"` from `claimOutcome` (task 6.3), so no drag starts
    - _Bug_Condition: C4, press case: press on a shape where `claim != undefined AND claim.actor != X.localActor`_
    - _Expected_Behavior: `claim_element` submitted; drag starts iff the server accepts (design Property 4)_
    - _Requirements: 1.4, 2.4_

  - [x] 7.4 Show the lock only for an active peer claim
    - `Canvas.tsx:365`: `const isClaimedByPeer = claim !== undefined && claim.actor !== client.actor && isClaimActive(claim, { time: Date.now() });`, importing `isClaimActive` from `../../domain/app.js`. `Date.now()` is in the UI, outside reducer rules
    - The 2.5 s tick added in task 5.1 re-renders when a claim expires with no new events
    - _Bug_Condition: C4, render case: foreign claim with `X.nowMs - claim.time > CLAIM_TTL`_
    - _Expected_Behavior: badge and `not-allowed` cursor shown iff `claim.actor != localActor AND isClaimActive(claim, { time: now })` (design Property 4)_
    - _Requirements: 1.5, 2.5_

  - [x] 7.5 Verify bug 4 fix
    - `app.test.ts` passes, including the existing claim tests and the task 2 TTL boundary test; `pnpm typecheck:tests` passes
    - _Requirements: 2.4, 2.5, 3.4_

- [x] 8. Bug 5 - Creator is host; host shares editor and viewer links

  - [x] 8.1 Write the room authenticator tests first in new `whiteboard/test/room-auth.test.ts`
    - Move the task 1 bug 5 test here, now against `createRoomAuthenticator()`: `"host-evil"` never resolves to host (it is refused with "invalid credentials"); remove it from `server.test.ts`
    - Unit cases (design "Unit Tests"): host join with `create` → `host`, actor = trimmed name; editor key → `editor`; viewer key → `observer`; name `host-x` with the editor key → `editor`; name `observer-x` with the host key → `host`; unknown room without `create` → "canvas not found"; well-formed wrong key → "invalid invite link"; a second `create` with other keys for a known room leaves the keys unchanged and its host key is refused with "invalid invite link"; `""`, `"{"`, a name of 0 or 33 characters after trimming, a key without a valid prefix or UUID, and `create` with a wrong-prefix key → "invalid credentials"; two authenticator instances do not share rooms
    - `fast-check` property (design Properties 5, 14): for arbitrary names (1 to 32 characters after trimming, any prefix) and keys from `newCanvasKeys()` (or a local copy until task 8.6), after a `create` the role depends only on the key, the actor is the trimmed name, and no actor contains a key; arbitrary other well-formed keys → "invalid invite link"; arbitrary non-credential strings → "invalid credentials"
    - Integration (FakeTransport + `createGateway` + `createWhiteboardServer`, same harness style as `server.test.ts`): host joins with `create`, editor and viewer join with their keys; the viewer's `create_shape` is rejected `FORBIDDEN` and not logged; the editor's `restore_board` is rejected and not logged; the host restores a valid snapshot; a wrong key and an unknown room get `reject` with `actionId: "join"` and the messages "invalid invite link" and "canvas not found"; no log entry and no reject message contains any key
    - Run it; it fails because `room-auth.ts` does not exist yet
    - _Requirements: 2.6, 3.5, 3.6, 3.9, 3.10_

  - [x] 8.2 Add the room authenticator in new `whiteboard/src/server/room-auth.ts`
    - `export function createRoomAuthenticator(): Authenticator` with a `Map<RoomId, { hostKey, editorKey, viewerKey }>` inside the factory (no module-level state)
    - Parse `credentials` with `JSON.parse` in a `try`; require `name: string` (trimmed, 1 to 32 characters) and `key: string` matching `/^[hev]_<uuid>$/`; if `create` is present, `key` must start with `h_`, `create.editorKey` with `e_`, `create.viewerKey` with `v_`, all well-formed. Any failure throws `new Error("invalid credentials")`
    - `create` for an unknown room registers `{ hostKey: key, editorKey, viewerKey }`; for a known room it is ignored
    - Unknown room → throw `new Error("canvas not found")`. Role: host key → `"host"`, editor key → `"editor"`, viewer key → `"observer"`, else throw `new Error("invalid invite link")`. Return `{ actor: name, role }`
    - `keysEqual`: `Buffer.from` both, `false` on length mismatch, else `timingSafeEqual` from `node:crypto` (server-only file)
    - Throw rather than return `undefined`, so the gateway sends the reason in `reject` with `actionId: "join"` (`packages/gateway/src/index.ts:93-94`). Never put a key in an error message or a log line
    - Code comment: `shortcut: keys live in memory and are lost on restart with the in-memory log; persist them next to the log when persistence lands.`
    - _Bug_Condition: C5, a join whose role comes from the name or whose key is not registered for the room_
    - _Expected_Behavior: role from the key only; refusals with the three reasons; actor = trimmed name; keys absent from identity, log and output (design Property 5)_
    - _Requirements: 1.6, 2.6_

  - [x] 8.3 Use the room authenticator in `whiteboard/src/server/run.ts`
    - Delete `defaultAuthenticator` and the now-unused `AuthRequest`, `ConnectionId`, `Identity` type imports
    - `const authenticator = options?.authenticator ?? createRoomAuthenticator();` inside `startWhiteboardServer`, so each server instance has its own rooms; `RunOptions.authenticator` stays the injection point
    - The start-up log keeps printing only the URL
    - _Requirements: 2.6_

  - [x] 8.4 Move the old prefix rules into a test-only authenticator
    - New `whiteboard/test/prefix-authenticator.ts`: `export const prefixAuthenticator: Authenticator` with the old `defaultAuthenticator` body unchanged
    - `client.test.ts:6`, `presence.test.ts:6`, `server.test.ts:8`, `summary.test.ts:6` import it; the gateway setups (`client.test.ts:53`, `presence.test.ts:52`, `server.test.ts:73`, `summary.test.ts:54`) pass it. Fix the comment at `summary.test.ts:182` to say the test authenticator grants host by name prefix
    - _Preservation: the 53 existing tests see the same roles as before (3.1; design Property 14); `host-alice` still restores in `summary.test.ts` (3.9)_
    - _Requirements: 3.1, 3.5, 3.9_

  - [x] 8.5 Run the server-side checks
    - `room-auth.test.ts` passes; all whiteboard tests pass; `pnpm lint` and `pnpm typecheck:tests` pass
    - _Requirements: 2.6, 3.1, 3.5, 3.6, 3.9, 3.10_

  - [x] 8.6 Add the client key and link helpers to `whiteboard/src/ui/types.ts`, test first
    - In `whiteboard/test/ui.test.ts` first: `newCanvasKeys()` returns three keys with `h_`, `e_`, `v_` prefixes and UUID bodies; `roleFromKey` maps them to `"host"`, `"editor"`, `"observer"` and `roleFromKey("x")` to `undefined`; `inviteLink("http://localhost:3000/", "r1", "e_k")` is `http://localhost:3000/?room=r1&invite=e_k`. Run; it fails
    - Then add `newCanvasKeys()` (prefix + `crypto.randomUUID()`), `roleFromKey(key)` (prefix only, display only) and `inviteLink(base, roomId, key)` (`URLSearchParams`). If task 8.1 used a local key helper, switch it to `newCanvasKeys()`
    - _Requirements: 2.6, 2.18, 2.20_

  - [x] 8.7 Expose join refusals from the whiteboard client, test first
    - In `client.test.ts` first: a `reject` with `actionId: "join"` and a message, delivered by the fake transport, reaches an `onJoinRefused` listener with that message; a `reject` for another action ID does not. Run; it fails
    - In `whiteboard/src/client/whiteboard-client.ts`: add `onJoinRefused(listener: (reason: string) => void): () => void` to `WhiteboardClient`. Wrap the resolved `createTransport` so each transport's `listen` handler is wrapped: `onMessage` decodes with `decodeMessage` from `@syncengine/transport`, calls the listeners with `rejection.message ?? "join refused"` for a join `reject`, then forwards the message unchanged
    - _Requirements: 2.21_

  - [x] 8.8 Add the session gate to `whiteboard/src/ui/App.tsx`
    - Rename the current body to `Board` (same file) with props `roomId`, `name`, `key`, `create`, `wsUrl`, `onRefused`; `App` becomes the gate
    - No `room` in the URL: `roomId = crypto.randomUUID()`, `keys = newCanvasKeys()`, `localStorage.setItem("wb:host:" + roomId, JSON.stringify(keys))`, and `history.replaceState` to the same URL with `room` set and other parameters kept. Keys never go into the URL
    - Key: `invite` from the URL if present; else stored `wb:host:<roomId>` keys → host key plus `create: { editorKey, viewerKey }`; else render the refusal page with "invalid invite link" without connecting (design D11)
    - Name: `?actor=` if present, else `localStorage.getItem("wb:name")`, else a "Your name" form (text input + Join button); submit trims, requires 1 to 32 characters, saves to `wb:name`
    - `refusal` state: when set, render a full-page message with the reason and nothing else
    - _Requirements: 2.6, 2.18, 2.19, 2.21_

  - [x] 8.9 Wire the board to the session in `App.tsx`
    - `createWhiteboardClient({ roomId, actor: name, credentials: JSON.stringify({ name, key, ...(create ? { create } : {}) }), url: wsUrl })`
    - In the lifecycle effect: `client.onJoinRefused((reason) => { client.close(); onRefused(reason); })`, unsubscribed in cleanup
    - `const role = roleFromKey(key); const isViewer = role === "observer"; const readOnly = isViewer;` (task 11 adds history view)
    - `handleDeleteSelected` starts with `if (readOnly) return;`, covering the Delete/Backspace shortcut and the toolbar delete (design D9)
    - Pass `canEdit={!isViewer}` to `Toolbar`; when `role === "host"` and stored keys exist, also `onCopyEditorLink` / `onCopyViewerLink` that call `navigator.clipboard.writeText(inviteLink(location.origin + location.pathname, roomId, key))` with the editor or viewer key
    - Pass `canRestore={role === "host"}` to `Scrubber` and `readOnly={readOnly}` to `Canvas`
    - _Preservation: presence ping on start, every 2.5 s, `presence_leave` on unload (3.12); text-field focus still suppresses shortcuts (3.14)_
    - _Requirements: 2.6, 2.18, 2.20, 2.21, 3.12, 3.14_

  - [x] 8.10 Viewer and host controls in `Toolbar.tsx` and `Scrubber.tsx`
    - `Toolbar`: new props `canEdit: boolean`, `onCopyEditorLink?: () => void`, `onCopyViewerLink?: () => void`. Hide tool buttons, colour palette and delete when `canEdit` is false; render "Copy editor link" and "Copy viewer link" only when their callback is given
    - `Scrubber`: new prop `canRestore: boolean`; render the "Restore to This Point" button (`Scrubber.tsx:56-68`) only when true; the read-only notice stays
    - _Requirements: 2.18, 2.20_

  - [x] 8.11 Add the `readOnly` prop to Canvas and ShapeItem
    - `Canvas.tsx`: new prop `readOnly: boolean`. Return early when `readOnly` in the create branch of `handlePointerDown`, in `handleSelectShape` after `onSelectShape(shape.id)` (selection still allowed, nothing submitted), in `handleEndConnectorTo`, and in `handleUpdateLabel`. Pass `readOnly` to each `ShapeItem`
    - `ShapeItem.tsx`: new prop `readOnly: boolean`; the sticky `<textarea>` gets `readOnly={readOnly}`; `onDoubleClick` does nothing when `readOnly`
    - _Expected_Behavior: a viewer submits nothing from the canvas (design Property 6)_
    - _Preservation: hosts and editors (`readOnly` false) behave as before (3.13, 3.15, 3.16, 3.17)_
    - _Requirements: 2.20, 3.13, 3.15, 3.16, 3.17_

  - [x] 8.12 Verify bug 5 fix
    - `room-auth.test.ts`, the `ui.test.ts` helper tests, the `client.test.ts` join-refusal test and the task 2 preservation tests pass
    - `pnpm lint`, `pnpm typecheck:tests`, `pnpm build` and `pnpm exec vite build` in `whiteboard/` pass
    - Browser check is in task 9
    - _Requirements: 2.6, 2.18, 2.19, 2.20, 2.21, 3.5, 3.6, 3.9_

- [x] 9. Checkpoint and commit 1 (bugs 1, 2, 3, 4, 5, 10)
  - **Found during the browser check**: after about 60 s with no joins or submits, the room lease lapsed and every later action was refused with "room … is owned by another node". `createWhiteboardServer` now sets a 7-day lease, as game2's match server does (design D15), with a regression test in `server.test.ts`. A tab left open across a server restart is refused with "lastSeq N is beyond head 0"; the refusal page now says the server restarted and offers "Try again" (the host's browser re-creates the canvas)
  - From the repo root: `pnpm build`, `pnpm lint`, `pnpm typecheck:tests` and `pnpm test` all pass; in `whiteboard/`, `pnpm exec vite build` succeeds
  - `git status` shows no change under `game2/` and no change to `package.json` dependencies or the lockfile
  - Manual checklist. The user runs the server and `pnpm dev` in their own terminal. Window A opens `http://localhost:3000/` with no `?room=`; window B (a private window) opens A's editor link; window C (another browser or profile) opens A's viewer link
    - Bug 1: all windows render the board; the console shows no `node:crypto` error
    - Bug 5: A asks for a name on first visit, its URL shows only `?room=<id>`, and it shows "Copy editor link" and "Copy viewer link"; refreshing A keeps the host buttons; B can edit and has no copy buttons or Restore; C sees no tools, colour palette or delete button and no Restore, and cannot change the board by dragging, typing or Delete; changing one character of `invite` shows "invalid invite link"; opening `?room=<id>` with no `invite` in B shows "invalid invite link"; `?actor=host-evil` with the editor link is still only an editor
    - Bug 2: in A, click a different colour swatch, then create a shape in B; A still shows B's new shape, and A's next shape and cursor use the new colour
    - Bug 3: in A, click a rectangle quickly without moving; it is selected, does not follow the mouse, and B shows no lock badge on it
    - Bug 4, if time allows: a claim left by a closed window loses its badge after 60 s and can be dragged
  - Commit on the current branch, staging files by name only: `packages/transport/src/ws-server.ts`, any transport test file changed in task 2, `whiteboard/src/server/run.ts`, `whiteboard/src/server/room-auth.ts`, `whiteboard/src/client/whiteboard-client.ts`, `whiteboard/src/ui/App.tsx`, `whiteboard/src/ui/types.ts`, `whiteboard/src/ui/components/Canvas.tsx`, `whiteboard/src/ui/components/ShapeItem.tsx`, `whiteboard/src/ui/components/Toolbar.tsx`, `whiteboard/src/ui/components/Scrubber.tsx`, `whiteboard/src/domain/app.ts`, `whiteboard/src/domain/summary.ts`, the changed and new files under `whiteboard/test/`, the `git rm` of the two `.js` files, and `.kiro/specs/whiteboard-must-fix-bugs/`. Never stage `.env`, `.tmp/`, `.worktrees/`, `public/assets/` or build output
  - Message: `fix(whiteboard-must-fix-bugs): bugs 1-5 and 10, creator is host with editor and viewer links`. Do not push
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.13, 2.14, 2.18, 2.19, 2.20, 2.21, 3.1, 3.2, 3.18_

- [x] 10. Write bug condition exploration tests (commit 2 bugs)
  - **Property 1: Bug Condition** - Automatable bug conditions for commit 2 (invalid restore snapshot, hand-built action IDs)
  - **CRITICAL**: These tests MUST FAIL on code without the commit 2 fixes. Failure confirms the bugs exist
  - **DO NOT attempt to fix the test or the code when it fails**
  - **Scoped PBT Approach**: use `fast-check` only where the design asks for generated inputs (bug 11)
  - Bug 11 (C11: some entry in `snapshotState.shapes` or `snapshotState.deletedShapes` fails `createShapeSchema` or has key ≠ `id`), in `whiteboard/test/schemas.test.ts`: `fast-check` property that builds a map of valid shapes keyed by id, applies one random mutation to one random entry in `shapes` or `deletedShapes` (unknown `kind` such as `"blob"`, `width` of `-1` or `1.5`, missing `id`, connector without endpoints, key ≠ `id`), and asserts `restoreBoardSchema.safeParse` fails. Add one concrete example per mutation so counterexamples are readable
  - Bug 11 integration, in the `summary.test.ts` harness (`prefixAuthenticator`): the host client (`"host-alice"`) submits `restore_board` with `shapes: { a: { id: "a", kind: "blob", width: -1 } }`; assert rejected and head seq unchanged (not logged)
  - Bug 12 (C12: `X.kind = "new_action_id" AND X.injectedNewActionId = undefined`), in `whiteboard/test/client.test.ts`: build a client without `newActionId`, create a shape, read the logged entry's action ID from the harness store (or the submit message from the fake transport), and assert it matches `/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/`
  - Run `pnpm vitest run whiteboard`
  - **EXPECTED OUTCOME**: The bug 11 and 12 tests FAIL; document the counterexamples (for example `{ shapes: { a: { kind: "blob" } } } → success`, action ID `alice-1767000000000-1`)
  - _Requirements: 1.15, 1.17, 2.15, 2.17_

- [x] 11. Bug 6 - History view submits real actions to the live board

  - [x] 11.1 Set `readOnly` while viewing history in `App.tsx`
    - `const readOnly = isViewer || historicalState !== null;` The Canvas and ShapeItem guards (task 8.11) and the `handleDeleteSelected` guard (task 8.9, design D9) then cover history view too
    - _Bug_Condition: C6, `X.historyView = true AND X.kind IN {"press_shape", "end_connector", "edit_sticky", "commit_label", "click_create"}`_
    - _Expected_Behavior: no action submitted from the canvas, sticky text read-only, Delete submits nothing in history view (design Property 6)_
    - _Preservation: leaving history shows the live board (3.8); hosts and editors keep the toolbar while scrubbing; text-field focus still suppresses shortcuts (3.14)_
    - _Requirements: 1.7, 2.7, 3.8, 3.14_

  - [x] 11.2 Verify bug 6 fix
    - `pnpm lint`, `pnpm typecheck:tests`, `pnpm build` pass
    - Browser spot check is in task 18
    - _Requirements: 2.7_

- [x] 12. Bug 7 - Sticky-note editing drags, drops characters, logs every keystroke

  - [x] 12.1 Stop the textarea press from reaching the shape
    - In `ShapeItem.tsx`, add `onPointerDown={(e) => e.stopPropagation()}` to the sticky `<textarea>`, so the `<g onPointerDown>` at `:116` and the canvas pan never see it
    - _Bug_Condition: C7, `X.kind = "pointerdown" AND X.target = sticky textarea`_
    - _Expected_Behavior: no claim, no drag (design Property 7)_
    - _Requirements: 1.8, 2.8_

  - [x] 12.2 Keep a local draft and commit per edit burst
    - Reuse `isEditingLabel` and `labelDraft`; `value={isEditingLabel ? labelDraft : shape.label ?? ""}`
    - `onFocus`: `sentRef.current = shape.label ?? ""; setLabelDraft(sentRef.current); setIsEditingLabel(true)`
    - `commitSticky(text)`: clear the timer; if `text !== sentRef.current`, set `sentRef.current = text` and call `onUpdateLabel(shape.id, text)`
    - `onChange`: `setLabelDraft(v)` and restart a 500 ms `setTimeout(() => commitSticky(v))` held in `timerRef`
    - `onBlur`: `commitSticky(labelDraft); setIsEditingLabel(false)`
    - `useEffect(() => () => clearTimeout(timerRef.current), [])` for unmount
    - Leave the rectangle/ellipse label path (`handleLabelBlur`, `handleLabelKeyDown`) and the `readOnly` handling from task 8.11 untouched
    - _Bug_Condition: C7, `X.kind = "type_sticky"`_
    - _Expected_Behavior: textarea shows every typed character; `label_shape` count equals the number of bursts whose final text differs from the last sent label (design Property 7)_
    - _Preservation: rectangle/ellipse label editing commits on Enter or blur, Escape discards (3.13)_
    - _Requirements: 1.9, 1.10, 2.9, 2.10, 3.13_

  - [x] 12.3 Verify bug 7 fix
    - `pnpm lint`, `pnpm typecheck:tests`, `pnpm build` pass
    - Browser check is in task 18
    - _Requirements: 2.8, 2.9, 2.10, 3.13_

- [x] 13. Bug 8 - Ephemeral sends exceed the room rate limit

  - [x] 13.1 Write the `passesThrottle` tests first
    - In `whiteboard/test/ui.test.ts`: `passesThrottle(0, 119)` is false and `passesThrottle(0, 120)` is true
    - `fast-check` property: for any sorted array of non-negative integer timestamps, filtering with `passesThrottle` and a running `last` (starting at 0) yields accepted times pairwise ≥ `THROTTLE_MS` apart, and the first timestamp ≥ 120 is always accepted
    - Run it; it fails because the helper does not exist yet
    - _Requirements: 2.11_

  - [x] 13.2 Add the throttle helper to `whiteboard/src/ui/types.ts`
    - `export const THROTTLE_MS = 120;` (design D5: 120 ms keeps the sustained rate under the 10/s bucket refill)
    - `export function passesThrottle(lastMs: number, nowMs: number, intervalMs = THROTTLE_MS): boolean { return nowMs - lastMs >= intervalMs; }`
    - _Requirements: 2.11_

  - [x] 13.3 Throttle cursor and drag-preview sends in `Canvas.tsx`
    - `const lastCursorAt = useRef(0); const lastPreviewAt = useRef(0);`
    - Before `sendDragPreview` (`:186`) and `sendCursor` (`:196`): `const now = Date.now(); if (passesThrottle(ref.current, now)) { ref.current = now; send(); }`. The local `setDragging` update stays unthrottled
    - The dragging branch already returns before the cursor send, so no cursor goes out while dragging; `drag_end` and `presence_leave` stay unthrottled
    - Code comment: `shortcut: no trailing send, the last cursor position can lag up to 120 ms; add a trailing timer if peers notice.`
    - _Bug_Condition: C8, consecutive cursor or drag-preview sends less than `THROTTLE_MS` apart_
    - _Expected_Behavior: accepted sends ≥ 120 ms apart per stream; `drag_end` delivered (design Property 8)_
    - _Preservation: drag lifecycle and ghost preview unchanged (3.7)_
    - _Requirements: 1.11, 2.11, 3.7_

  - [x] 13.4 Verify bug 8 fix
    - `ui.test.ts` throttle tests and existing `client.test.ts` drag tests pass
    - _Requirements: 2.11, 3.7_

- [x] 14. Bug 9 - Dragging empty canvas neither pans nor deselects

  - [x] 14.1 Let presses on empty space reach the `<svg>`
    - In `Canvas.tsx:333`, add `pointerEvents="none"` to the grid background `<rect>`, so `e.target === svgRef.current` holds and the pan branch at `:100` runs and calls `onSelectShape(null)`
    - _Bug_Condition: C9, `X.kind = "pointerdown" AND X.button = 0 AND X.tool = "select" AND X.target = grid background rect`_
    - _Expected_Behavior: panning starts and selection clears (design Property 9)_
    - _Preservation: wheel pan, ctrl/cmd-wheel zoom, middle-click and alt-drag pan unchanged (3.17); create-tool clicks still create (3.15)_
    - _Requirements: 1.12, 2.12, 3.15, 3.17_

  - [x] 14.2 Verify bug 9 fix
    - `pnpm build` passes; browser check is in task 18
    - _Requirements: 2.12, 3.17_

- [x] 15. Bug 11 - `restore_board` accepts invalid shapes

  - [x] 15.1 Validate every snapshot shape in `whiteboard/src/domain/schemas.ts`
    - In `restoreBoardSchema.safeParse` (`:90-100`), after the container checks, loop over `[snapshot.shapes, snapshot.deletedShapes]` and each `Object.entries(pool)`: run `createShapeSchema.safeParse({ shape })` and return its failure; return a failure when `shape.id !== key` (design D6). Use the failure helper the file already has
    - Pure, integer-only and outside `apply`, so determinism and replay are unchanged; schema failures are rejected before logging
    - _Bug_Condition: C11, some entry fails `createShapeSchema` or has key ≠ `id`_
    - _Expected_Behavior: schema fails, action rejected, log length unchanged (design Property 11)_
    - _Preservation: valid snapshots still restore; rejected actions never logged; no format bump (3.3, 3.9, 3.10; design Property 13)_
    - _Requirements: 1.15, 2.15, 3.3, 3.9, 3.10_

  - [x] 15.2 Verify bug 11 fix
    - Task 10 bug 11 property and integration tests pass; task 2 valid-restore property, the summary restore test and the `room-auth.test.ts` host restore pass
    - _Requirements: 2.15, 3.9, 3.10_

- [x] 16. Bug 12 - Hand-rolled shape and action IDs collide

  - [x] 16.1 Use `crypto.randomUUID()` for UI shape IDs
    - In `Canvas.tsx:113, 128, 143, 263`: `` `rect-${crypto.randomUUID()}` ``, and the same for `ellipse-`, `sticky-`, `conn-` (kind prefix kept, design D7)
    - _Bug_Condition: C12, `X.kind = "create_shape_from_ui"`_
    - _Expected_Behavior: IDs pairwise distinct within one millisecond (design Property 12)_
    - _Preservation: one `create_shape` per create-tool click and per connector draw (3.15, 3.16)_
    - _Requirements: 1.16, 2.16, 3.15, 3.16_

  - [x] 16.2 Use `crypto.randomUUID()` for default action IDs
    - In `whiteboard/src/client/whiteboard-client.ts:191-192`, delete `counter` and `generateActionId`; `newActionId: options.newActionId ?? (() => crypto.randomUUID())`
    - _Bug_Condition: C12, `X.kind = "new_action_id" AND X.injectedNewActionId = undefined`_
    - _Expected_Behavior: default IDs are UUIDs; an injected `newActionId` is used (design Property 12)_
    - _Requirements: 1.17, 2.17_

  - [x] 16.3 Verify bug 12 fix
    - Task 10 bug 12 test and task 2 injected-ID test pass
    - `grep -n "Date.now()" whiteboard/src/ui/components/Canvas.tsx` shows no ID construction (throttle and claim-display uses remain)
    - _Requirements: 2.16, 2.17_

- [x] 17. Verify all fixes against the exploration and preservation tests

  - [x] 17.1 Verify bug condition exploration tests now pass
    - **Property 1: Expected Behavior** - Automatable bug conditions (host prefix, invalid restore snapshot, hand-built action IDs, lint and test typecheck)
    - **IMPORTANT**: Re-run the SAME tests from tasks 1 and 10 (the task 1 bug 5 test now lives in `room-auth.test.ts`, task 8.1) - do NOT write new tests
    - Run `pnpm vitest run whiteboard`, `pnpm lint` and `pnpm typecheck:tests`
    - **EXPECTED OUTCOME**: Tests PASS and both commands report zero errors (confirms bugs 5, 10, 11 and 12 are fixed)
    - _Requirements: 2.6, 2.13, 2.14, 2.15, 2.17_

  - [x] 17.2 Verify preservation tests still pass
    - **Property 2: Preservation** - Reducer rules, observer role, valid restore, claim TTL, injected action IDs, transport IDs
    - **IMPORTANT**: Re-run the SAME tests from task 2 - do NOT write new tests
    - Run `pnpm test` at the root
    - **EXPECTED OUTCOME**: Tests PASS (confirms no regressions), including the 53 existing whiteboard tests (with the task 8.4 `prefixAuthenticator` swap) and all package tests
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.9, 3.10, 3.11_

- [x] 18. Checkpoint and commit 2 (bugs 6, 7, 8, 9, 11, 12)
  - **Browser check (Playwright, host + editor tabs)**: two fast rectangles get distinct UUID IDs; empty-canvas drag pans and deselects; about 8 cursor sends per second and none while dragging; a drag sends claim, one move, release and `drag_end`; history view sends no action for drag, Delete, create or sticky typing, and the note is read-only; clicking into a sticky sends no claim; fast typing keeps every character and sends one `label_shape` per pause; the other tab receives the edit. Also: double-click label editing now starts from the current label, not the label at mount
  - From the repo root: `pnpm build`, `pnpm lint`, `pnpm typecheck:tests` and `pnpm test` all pass
  - In `whiteboard/`: `pnpm exec vite build` succeeds
  - `git status` shows no change under `game2/` and no change to `package.json` dependencies or the lockfile
  - Manual checklist for bugs with no automated test. The user runs the server and `pnpm dev` in their own terminal. Window A opens the app with no `?room=` (host); window B opens A's editor link
    - Bug 7: in A, click into a sticky note's text area; the note does not move and B shows no lock. Type "hello world" fast; every character stays, and after a pause B shows the full text with one new log entry
    - Bug 9: in A, with the select tool, drag on empty canvas; the view pans and the selection clears
    - Bug 6: in A, scrub to an earlier point; dragging, typing, drawing a connector and pressing Delete submit nothing; Restore still works for A
  - Also spot-check, if time allows: DevTools WS frames show at most about 9 ephemeral sends per second while moving or dragging (bug 8); two fast rectangle clicks create two shapes (bug 12)
  - Commit on the current branch, staging files by name only: `whiteboard/src/ui/App.tsx`, `whiteboard/src/ui/types.ts`, `whiteboard/src/ui/components/Canvas.tsx`, `whiteboard/src/ui/components/ShapeItem.tsx`, `whiteboard/src/client/whiteboard-client.ts`, `whiteboard/src/domain/schemas.ts`, the changed files under `whiteboard/test/`, and `.kiro/specs/whiteboard-must-fix-bugs/` if it changed. Never stage `.env`, `.tmp/`, `.worktrees/`, `public/assets/` or build output
  - Message: `fix(whiteboard-must-fix-bugs): bugs 6-9, 11 and 12, read-only history, sticky edits, throttle, pan, restore schema, UUIDs`. Do not push
  - Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 2.7, 2.8, 2.9, 2.10, 2.11, 2.12, 2.15, 2.16, 2.17, 3.1, 3.2, 3.18_
