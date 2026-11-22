# Bugfix Requirements Document

## Introduction

The `whiteboard` demo app has twelve "must fix" defects found in review, eight of them reproduced live. One of them lives in `packages/transport`. Together they break local development (blank page under `pnpm dev`), break multi-user editing (a colour click disconnects the tab, quick clicks leave shapes stuck to the cursor, stale claims lock shapes for everyone), let any user take the host role and wipe the board, let the history view change the live board, and leave the repository failing `pnpm lint` and `pnpm typecheck:tests`.

This spec covers only these twelve bugs. Bug 5 is fixed by making the canvas creator the host, who shares editor and viewer links; the viewer read-only mode, host-only Restore, name prompt and join refusal page are part of that fix. The spec does not cover persistence (keys and log stay in server memory), cross-machine sharing (local use only, `localhost` and `ws://`), actor stamping of ephemeral messages, toasts, or other new features, and it does not touch `game2`. Fixes must respect the project rules: TypeScript strict, deterministic reducer rules (no wall clock, randomness or floats inside `validate`/`apply`), no hand-written ID generation, packages depend on `contracts` ports, rejected actions are never logged, smallest complete change, and every non-trivial fix leaves a small test.

| Bug | Severity | Reproduced | Summary | Clauses |
|-----|----------|------------|---------|---------|
| 1 | 9 | yes | Blank page under `pnpm dev` (`node:crypto` in browser bundle) | 1.1 / 2.1 |
| 2 | 9 | yes | Colour change permanently disconnects the tab | 1.2 / 2.2 |
| 3 | 7 | yes | Quick click leaves shape stuck to cursor and claimed | 1.3 / 2.3 |
| 4 | 7 | yes | Stale claim of a departed user locks the shape for everyone | 1.4, 1.5 / 2.4, 2.5 |
| 5 | 7 | yes | Any credential starting with `host` gets the host role | 1.6 / 2.6, 2.18, 2.19, 2.20, 2.21 |
| 6 | 6 | no | History view submits real actions to the live board | 1.7 / 2.7 |
| 7 | 6 | no | Sticky-note editing drags, drops characters, logs every keystroke | 1.8, 1.9, 1.10 / 2.8, 2.9, 2.10 |
| 8 | 5 | no | Ephemeral sends exceed the room rate limit | 1.11 / 2.11 |
| 9 | 5 | yes | Dragging empty canvas neither pans nor deselects | 1.12 / 2.12 |
| 10 | 5 | yes | `pnpm lint` and `pnpm typecheck:tests` fail | 1.13, 1.14 / 2.13, 2.14 |
| 11 | 4 | no | `restore_board` accepts invalid shapes | 1.15 / 2.15 |
| 12 | 4 | no | Hand-rolled shape and action IDs collide | 1.16, 1.17 / 2.16, 2.17 |

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the whiteboard UI is opened through the Vite dev server (`pnpm dev` in `whiteboard/`) THEN the system renders a blank page and the browser console reports `Module "node:crypto" has been externalized for browser compatibility. Cannot access "node:crypto.randomUUID"`, because the browser bundle pulls in the server-side WebSocket transport, which imports `randomUUID` from `node:crypto`

1.2 WHEN a user clicks any colour swatch in the toolbar THEN the system closes the tab's sync connection for good: the tab stops receiving new log entries, its later submissions are never sent, and only a page reload recovers it

1.3 WHEN a user presses and releases the pointer on a shape quickly without moving it THEN the system starts the drag only after the claim round trip completes, which is after the button was released, so the shape keeps following the mouse until the next click and the user's claim stays held the whole time

1.4 WHEN a shape carries a claim by another actor (including an actor who has disconnected, a claim older than `CLAIM_TTL`, or any claim while the local user is the host) and the local user presses on that shape to drag it THEN the system refuses the drag in the browser without asking the server, even though the server rules would allow it

1.5 WHEN a shape carries a claim by another actor that is older than `CLAIM_TTL` THEN the system keeps showing the red lock badge and "not allowed" cursor on that shape indefinitely

1.6 WHEN a user opens the app with `?actor=` set to any value starting with `host` (for example `?actor=host-evil`) THEN the system grants that connection the host role, and that user can submit `restore_board` and wipe the board; the role comes only from the self-chosen name (`observer…` gives observer, an empty credential gives a guest editor), any connection can join any room ID, and there is no way for the person who started a canvas to hand out editor or viewer access

1.7 WHEN a user is viewing a past sequence in the history scrubber and drags a shape, draws a connector, or types into a sticky note on the canvas THEN the system submits real `claim_element`, `move_shape`, `release_element`, `create_shape` or `label_shape` actions to the live board

1.8 WHEN a user presses the pointer inside a sticky note's text area to start typing THEN the system also starts a drag on the sticky note and submits a claim for it

1.9 WHEN a user types quickly into a sticky note THEN the system drops or reorders characters, because the text area shows the last server-confirmed label and each keystroke overwrites from that stale value until the round trip completes

1.10 WHEN a user types into a sticky note THEN the system submits one `label_shape` action, and writes one log entry, per keystroke

1.11 WHEN a user moves the pointer over the canvas or drags a shape THEN the system sends a cursor message on every pointer-move event and a drag-preview message on every move, exceeding the room's ephemeral rate limit (bucket of 20, refilled one per 100 ms), so later ephemeral messages including `drag_end` and `presence_leave` are dropped by the server

1.12 WHEN a user with the select tool presses on empty canvas and drags THEN the system neither pans the view nor clears the current selection, because the press lands on the grid background instead of the canvas itself

1.13 WHEN `pnpm lint` is run at the repository root THEN the system reports 29 errors, all in `whiteboard`: stray tracked compiled CommonJS files (`whiteboard/src/index.js`, `whiteboard/test/smoke.test.js`), unused `Shape` imports in `whiteboard/src/ui/types.ts` and `whiteboard/src/domain/summary.ts`, an unused `_ctx` parameter in `initialState` in `whiteboard/src/domain/app.ts`, `let` that should be `const` at `whiteboard/test/app.test.ts:69` and `whiteboard/test/server.test.ts:26`, and unused `_delay`/`_cb` parameters at `whiteboard/test/client.test.ts:87`, `whiteboard/test/presence.test.ts:86` and `whiteboard/test/summary.test.ts:88`

1.14 WHEN `pnpm typecheck:tests` is run at the repository root THEN the system fails at `whiteboard/test/server.test.ts:207` because `snap2.state` is typed `unknown`

1.15 WHEN a host submits `restore_board` whose `snapshotState.shapes` or `snapshotState.deletedShapes` contains an invalid shape (for example an unknown `kind`, a negative or non-integer `width`, a missing `id`, or a connector without endpoints) THEN the system accepts the action, logs it, and puts the invalid shape on the board

1.16 WHEN two shapes are created within the same millisecond (for example two quick clicks, or two users at once) THEN the system can give both the same ID (`rect-<ms>`, `ellipse-<ms>`, `sticky-<ms>`, `conn-<ms>`), so the second `create_shape` is rejected as a duplicate

1.17 WHEN the whiteboard client generates action IDs without an injected `newActionId` THEN the system builds them by hand from actor, `Date.now()` and a counter, which breaks the "no hand-written ID generation" rule and can repeat across page reloads within the same millisecond

### Expected Behavior (Correct)

2.1 WHEN the whiteboard UI is opened through the Vite dev server THEN the system SHALL render the board and connect, with no `node:crypto` error in the browser console, while server connection IDs stay unique per WebSocket connection

2.2 WHEN a user clicks a colour swatch THEN the system SHALL keep the existing sync connection open (still receiving entries and sending submissions), SHALL use the new colour for new shapes and cursor messages, and SHALL send a presence ping carrying the new colour, with later periodic pings also carrying it

2.3 WHEN a user presses and releases the pointer on a shape without moving it THEN the system SHALL select the shape, SHALL leave no drag active after release, and SHALL leave no claim held by that user once the claim request settles; if the claim is granted after release, or is refused, the system SHALL release or cancel it and SHALL NOT start a drag

2.4 WHEN a shape carries a claim by another actor and the local user presses on it to drag THEN the system SHALL NOT block the attempt in the browser and SHALL let the server's rules decide (active peer claim blocks editors, a claim older than `CLAIM_TTL` does not block, the host may override); if the server refuses the claim, the system SHALL leave no drag active

2.5 WHEN a shape carries a claim by another actor that is older than `CLAIM_TTL` THEN the system SHALL stop showing the lock badge and "not allowed" cursor for that shape (this is a display-only check against the claim's time, outside the reducer rules)

2.6 WHEN a user opens the app with no `?room=` THEN the system SHALL create a new canvas: the browser SHALL generate a room ID and three secret keys (host `h_<uuid>`, editor `e_<uuid>`, viewer `v_<uuid>`, all from `crypto.randomUUID()`), SHALL save them in `localStorage` under `wb:host:<roomId>`, SHALL rewrite the URL to `?room=<id>` with no key in it, and SHALL join with join credentials `{"name", "key": <host key>, "create": {"editorKey", "viewerKey"}}` sent as a JSON string; that user SHALL stay host after a refresh or reconnect because the keys are in `localStorage`. WHEN a connection joins THEN the server SHALL decide the role only from the key, using a room authenticator created per server instance (injectable through the `startWhiteboardServer` run options): `create` SHALL register the room's three keys only if the room is unknown and SHALL be ignored for a known room; the host key SHALL give `host`, the editor key `editor`, the viewer key `observer`; keys SHALL be compared in constant time; the join SHALL be refused with "canvas not found" for an unknown room, "invalid invite link" for a wrong key, and "invalid credentials" for malformed JSON, a name that is not 1 to 32 characters after trimming, or a malformed key. The trimmed name SHALL become the actor ID. A name starting with `host` or `observer` SHALL NOT change the role, and an empty credential SHALL be refused. Keys SHALL NOT appear in the actor ID, in log entries, or in server output

2.7 WHEN a user is viewing a past sequence in the history scrubber THEN the system SHALL NOT submit any action from the canvas (no claim, move, release, create, connector or label action), and sticky-note text SHALL be read-only

2.8 WHEN a user presses the pointer inside a sticky note's text area THEN the system SHALL place the text cursor for editing and SHALL NOT start a drag or submit a claim

2.9 WHEN a user types quickly into a sticky note THEN the system SHALL keep every character in a local draft shown in the text area, independent of server round trips

2.10 WHEN a user edits a sticky note THEN the system SHALL submit one `label_shape` per edit burst, committed when the text area loses focus or after about 500 ms without typing, and SHALL submit nothing when the text equals the current label

2.11 WHEN a user moves the pointer or drags a shape THEN the system SHALL send at most one cursor message per about 100 ms and at most one drag-preview message per about 100 ms, SHALL send no cursor messages while dragging, and SHALL still deliver `drag_end` at the end of a drag under normal use

2.12 WHEN a user with the select tool presses on empty canvas and drags THEN the system SHALL pan the view with the pointer and SHALL clear the current selection

2.13 WHEN `pnpm lint` is run at the repository root THEN the system SHALL report no errors, with the stray compiled `.js` files removed from the repository and the unused imports, parameters and `let` declarations fixed

2.14 WHEN `pnpm typecheck:tests` is run at the repository root THEN the system SHALL pass, with `snap2.state` in `whiteboard/test/server.test.ts` correctly typed

2.15 WHEN `restore_board` is submitted THEN the system SHALL reject it, without logging it, unless every entry of `snapshotState.shapes` and `snapshotState.deletedShapes` passes the same rules as a `create_shape` shape and each entry's key equals its `shape.id`

2.16 WHEN the UI creates a shape or connector THEN the system SHALL give it an ID from the platform's `crypto.randomUUID()` (optionally with the existing kind prefix), so shapes created in the same millisecond get distinct IDs

2.17 WHEN the whiteboard client needs an action ID and no `newActionId` was injected THEN the system SHALL use the platform's `crypto.randomUUID()`; WHEN `newActionId` is injected THEN the system SHALL use the injected function

2.18 WHEN the host clicks "Copy editor link" or "Copy viewer link" in the toolbar THEN the system SHALL copy `?room=<id>&invite=<key>` (on the app's own origin and path) with the editor or viewer key; WHEN a URL carries `invite` THEN the system SHALL join with that key, even if host keys for the room are in `localStorage`; WHEN a URL has `?room=` but neither `invite` nor stored host keys THEN the system SHALL show the "invalid invite link" refusal page without connecting

2.19 WHEN a user opens the app for the first time in a browser THEN the system SHALL ask for "Your name" before connecting and SHALL save it in `localStorage` under `wb:name`; later visits SHALL reuse the saved name; a `?actor=` query parameter SHALL override the name

2.20 WHEN a user joins with a viewer key THEN the system SHALL hide the tools, the colour palette and the delete button, SHALL make the canvas read-only (the same `readOnly` Canvas prop used for the history view in 2.7, so no action is submitted from the canvas, the Delete key does nothing, and sticky text cannot be edited), and SHALL still show the board, peers and history; the scrubber's Restore button SHALL be shown only to the host. The client SHALL take its role from the key prefix for display only; the server SHALL enforce roles

2.21 WHEN the server refuses a join THEN the system SHALL close the whiteboard client and SHALL show a full-page message with the server's reason ("canvas not found", "invalid invite link" or "invalid credentials"); the whiteboard client SHALL expose join refusals by watching its transport for `reject` messages with `actionId: "join"`

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the test suites run THEN the system SHALL CONTINUE TO pass all 53 existing whiteboard tests and all sync engine package tests, including the transport tests; whiteboard tests that relied on the old name-prefix roles SHALL use a test-only authenticator in `whiteboard/test/` with those old rules

3.2 WHEN `pnpm build` runs at the root, or `vite build` runs in `whiteboard/` THEN the system SHALL CONTINUE TO build cleanly

3.3 WHEN log entries are applied or replayed THEN the system SHALL CONTINUE TO produce the same states and hashes as before: reducer rules stay deterministic and the log and hash formats are unchanged, so no format version bump is needed

3.4 WHEN the server validates `claim_element`, `move_shape`, `resize_shape`, `label_shape`, `delete_shape` or `release_element` THEN the system SHALL CONTINUE TO apply the same rules: an active claim (within `CLAIM_TTL`) by another actor blocks editors, an expired claim does not block, and the host may override

3.5 WHEN a connection joins with a room's viewer key THEN the system SHALL CONTINUE TO grant the existing observer role, and observers SHALL CONTINUE TO be unable to submit actions (every submission rejected and not logged)

3.6 WHEN a connection joins with a room's editor key THEN the system SHALL CONTINUE TO grant the editor role with an actor ID equal to the presented name (trimmed), so editors keep every editing permission they have today

3.7 WHEN a user drags a shape with movement THEN the system SHALL CONTINUE TO claim the shape, show peers a ghost preview during the drag, clear the preview on `drag_end`, commit exactly one `move_shape` with the total offset, and release the claim

3.8 WHEN the board changes THEN the system SHALL CONTINUE TO render shapes from the client's mirror state, and leaving the history view SHALL CONTINUE TO show the live board

3.9 WHEN a host (now the canvas creator, joined with the room's host key) scrubs to a past sequence and restores it with a valid snapshot THEN the system SHALL CONTINUE TO accept the `restore_board`, replace shapes and deleted shapes with the snapshot, and clear claims

3.10 WHEN any action is rejected (for example a `restore_board` by a non-host or with an invalid snapshot) THEN the system SHALL CONTINUE TO leave it out of the log

3.11 WHEN the WebSocket server transport accepts connections THEN the system SHALL CONTINUE TO give each connection a distinct ID and keep its heartbeat and backpressure behaviour unchanged

3.12 WHEN the app is open THEN the system SHALL CONTINUE TO send a presence ping on start and every 2.5 s, and a `presence_leave` on page unload

3.13 WHEN a user double-clicks a rectangle or ellipse and edits its label THEN the system SHALL CONTINUE TO commit the label on Enter or blur and discard the edit on Escape

3.14 WHEN focus is in a text input or text area THEN the system SHALL CONTINUE TO ignore the keyboard tool shortcuts and Delete/Backspace shape deletion

3.15 WHEN a user clicks the canvas with the rectangle, ellipse or sticky-note tool THEN the system SHALL CONTINUE TO submit one `create_shape` at that position with the active colour, select the new shape, and switch back to the select tool

3.16 WHEN a user draws a connector from one shape's anchor to another shape THEN the system SHALL CONTINUE TO submit one connector `create_shape` linking the two shapes

3.17 WHEN a user scrolls, ctrl/cmd-scrolls, middle-clicks or alt-drags on the canvas THEN the system SHALL CONTINUE TO pan and zoom as before

3.18 WHEN `pnpm lint` checks packages outside `whiteboard` THEN the system SHALL CONTINUE TO report them lint-clean, and `game2` SHALL remain untouched
