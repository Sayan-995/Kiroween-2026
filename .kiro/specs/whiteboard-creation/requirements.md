# Requirements Document

## Introduction

The Whiteboard is a collaborative, real-time diagram and sketching application built as an application on top of SyncEngine, in the `whiteboard` workspace package. Several people share one canvas in a room. They draw shapes, connect them with arrows, write text, move and style elements, and see each other's cursors and in-progress drags. Every change is an action appended to the room's tamper-evident log, so the board can be replayed, scrubbed through time, restored to an earlier point, and cryptographically verified.

The application consists of three parts:

- A pure domain module (state, action schemas and rules) implementing the SyncEngine `AppDefinition` contract.
- A Node WebSocket server that hosts rooms, enforces roles, and authenticates joins by secret room keys.
- A React and Vite browser client with an SVG canvas, a history scrubber, a diagram outline export, and an optional hand-gesture input mode ("Air Mode").

This document specifies the whiteboard as built. It follows the project principles in `.kiro/steering/project-principles.md`: the log is the source of truth, rules are deterministic, rejected actions are never logged, and the whiteboard depends on SyncEngine ports rather than concrete siblings.

## Glossary

- **Whiteboard_App**: The domain module `whiteboardApp` (id `whiteboard`, version 4) that supplies initial state, action schemas, `validate`, `apply` and `describe` to SyncEngine.
- **Whiteboard_State**: The board state with three records: `shapes` (live shapes by ID), `claims` (element claims by shape ID) and `deletedShapes` (deleted shapes by ID, kept so they can be restored).
- **Shape**: A board element with an ID, kind, integer position and size, fill colour, optional label and optional style. Kinds are `rectangle`, `ellipse`, `sticky_note`, `text`, `freedraw` and `connector`.
- **Connector**: A Shape of kind `connector` that links a start Shape to an end Shape, with an optional anchor side (`top`, `right`, `bottom`, `left`) at each end.
- **Style**: The optional fields `strokeColor`, `strokeWidth`, `strokeStyle` and `opacity` of a Shape. The fill is the `color` field.
- **Action**: A request to change the board. Action types are `create_shape`, `move_shape`, `resize_shape`, `label_shape`, `style_shape`, `delete_shape`, `restore_shape`, `claim_element`, `release_element` and `restore_board`.
- **Claim**: A record that one actor is currently holding a Shape, normally while dragging it.
- **CLAIM_TTL**: The logical-time duration, 60 000 ms, after which a Claim no longer blocks other actors.
- **Room**: A SyncEngine room holding one canvas and its log.
- **Log**: The ordered, hash-chained record of every accepted Action in a Room.
- **Host**: The role of the Room creator, permitted to perform every Action.
- **Editor**: The role permitted to create, change, delete and claim Shapes, but not to restore the board.
- **Observer**: The role permitted to view the board and its history but not to submit Actions. The user interface calls this role "viewer".
- **Room_Key**: A secret string with prefix `h_` (host), `e_` (editor) or `v_` (viewer) followed by a UUID.
- **Room_Authenticator**: The server component that maps a join request's credentials to an actor and a role.
- **Whiteboard_Server**: The Node process that hosts Rooms over WebSocket using SyncEngine's rooms and gateway packages.
- **Whiteboard_Client**: The typed browser-side adapter that submits Actions, mirrors the board state, and sends and receives ephemeral messages.
- **Ephemeral_Message**: A short-lived message relayed to peers without being written to the Log: `cursor`, `drag_preview`, `drag_end`, `presence_ping` and `presence_leave`.
- **Canvas**: The interactive SVG drawing surface in the browser.
- **Tool**: A Canvas mode: Hand, Select, Pen, Eraser, Rectangle, Ellipse, Arrow (connector) or Text.
- **Scrubber**: The history control that shows the board at any past sequence number.
- **Restore**: Appending a `restore_board` Action that sets the live board to the state of a past sequence number.
- **Diagram_Outline**: A plain-text summary of the board's shapes, connections, notes and counts.
- **Air_Mode**: An optional input mode that drives the Canvas pointer from webcam hand tracking.
- **Invite_Link**: A URL of the form `?room=<id>&invite=<key>` that grants editor or viewer access to a Room.

## Requirements

### Requirement 1: Create and Store Shapes

**User Story:** As a participant, I want to add shapes, text and freehand drawings to the board, so that I can build a diagram with my team.

#### Acceptance Criteria

1. WHEN a `create_shape` Action with a valid Shape is accepted, THE Whiteboard_App SHALL add the Shape to `shapes` under the Shape's ID.
2. WHEN a `create_shape` Action is accepted, THE Whiteboard_App SHALL record the Action's logical time and actor as the Shape's `createdAt` and `createdBy`.
3. IF a `create_shape` Action names an ID that already exists in `shapes`, THEN THE Whiteboard_App SHALL reject the Action with a message naming the duplicate ID.
4. IF a `create_shape` Action creates a Connector whose start or end Shape does not exist in `shapes`, THEN THE Whiteboard_App SHALL reject the Action with a message naming the missing Shape.
5. WHEN a `create_shape` Action names an ID that is in `deletedShapes`, THE Whiteboard_App SHALL remove that ID from `deletedShapes`.
6. THE Whiteboard_App SHALL provide the initial state with empty `shapes`, `claims` and `deletedShapes`.

### Requirement 2: Validate Action Payloads

**User Story:** As a room owner, I want malformed or unsafe actions refused at the boundary, so that no participant can corrupt the shared board.

#### Acceptance Criteria

1. IF a `create_shape` payload has a Shape `x`, `y`, `width` or `height` that is not a safe integer, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
2. IF a `create_shape` payload has a Shape `width` or `height` that is not greater than zero, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
3. IF a `create_shape` payload has an empty ID, an unknown kind, or an empty `color`, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
4. IF a Connector `create_shape` payload lacks `fromShapeId` or `toShapeId`, or names an anchor side other than `top`, `right`, `bottom` or `left`, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
5. IF a `freedraw` Shape has a point whose `x` or `y` is not a safe integer, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
6. IF a `move_shape` payload has a `dx` or `dy` that is not a safe integer, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
7. IF a `resize_shape` payload has a `width` or `height` that is not a positive safe integer, or an `x` or `y` that is present and not a safe integer, THEN THE Whiteboard_App SHALL reject the Action with a descriptive message.
8. IF a style field is outside its allowed range, THEN THE Whiteboard_App SHALL reject the Action. The allowed ranges are: colours as `#rrggbb` or `transparent`, `strokeWidth` as an integer from 1 to 20, `strokeStyle` as `solid`, `dashed` or `dotted`, and `opacity` as an integer from 0 to 100.
9. IF a `style_shape` payload contains none of `color`, `strokeColor`, `strokeWidth`, `strokeStyle` and `opacity`, THEN THE Whiteboard_App SHALL reject the Action.
10. IF a `restore_board` payload contains a Shape in `snapshotState.shapes` or `snapshotState.deletedShapes` that fails the `create_shape` rules, or whose record key differs from the Shape's ID, THEN THE Whiteboard_App SHALL reject the Action naming the offending entry.
11. WHEN a rejected Action is submitted, THE Whiteboard_Server SHALL leave the Action out of the Log.

### Requirement 3: Move, Resize, Label and Style Shapes

**User Story:** As a participant, I want to change existing shapes, so that I can refine the diagram as ideas develop.

#### Acceptance Criteria

1. WHEN a `move_shape` Action is accepted, THE Whiteboard_App SHALL add `dx` and `dy` to the Shape's `x` and `y`.
2. WHEN a `resize_shape` Action is accepted, THE Whiteboard_App SHALL set the Shape's `width` and `height`, and SHALL set `x` and `y` when the payload carries them.
3. WHEN a `label_shape` Action is accepted, THE Whiteboard_App SHALL set the Shape's `label` to the payload's text.
4. WHEN a `style_shape` Action is accepted, THE Whiteboard_App SHALL change only the fields present in the payload.
5. IF a `move_shape`, `resize_shape`, `label_shape`, `style_shape` or `delete_shape` Action names a Shape that does not exist, THEN THE Whiteboard_App SHALL reject the Action with a message naming the missing Shape.

### Requirement 4: Delete and Restore Shapes

**User Story:** As a participant, I want to delete shapes and bring them back, so that a mistaken deletion is not permanent.

#### Acceptance Criteria

1. WHEN a `delete_shape` Action is accepted, THE Whiteboard_App SHALL move the Shape from `shapes` to `deletedShapes` and remove the Shape's Claim.
2. WHEN a `restore_shape` Action is accepted, THE Whiteboard_App SHALL move the Shape from `deletedShapes` back to `shapes`.
3. IF a `restore_shape` Action names an ID that is not in `deletedShapes`, THEN THE Whiteboard_App SHALL reject the Action with a message naming the ID.
4. WHEN the user deletes a selection that contains a Shape, THE Canvas SHALL also delete each Connector attached to that Shape.

### Requirement 5: Cooperative Element Claims

**User Story:** As a participant, I want a shape that someone else is dragging to be protected from conflicting edits, so that two people do not fight over the same element.

#### Acceptance Criteria

1. WHEN a `claim_element` Action is accepted, THE Whiteboard_App SHALL record the acting user's ID, the sequence number and the logical time as the Claim on that Shape.
2. IF a `claim_element` Action names a Shape that does not exist, THEN THE Whiteboard_App SHALL reject the Action with a message naming the Shape.
3. IF a Shape holds a Claim by another actor that is no older than CLAIM_TTL and the acting user is not the Host, THEN THE Whiteboard_App SHALL reject `claim_element`, `move_shape`, `resize_shape`, `label_shape`, `style_shape` and `delete_shape` Actions on that Shape with a message naming the claimant.
4. WHILE the acting user is the Host, THE Whiteboard_App SHALL accept Actions on a Shape that another actor has claimed.
5. WHEN a Claim is older than CLAIM_TTL, THE Whiteboard_App SHALL treat the Claim as absent for validation.
6. WHEN a `move_shape` Action is accepted from the Claim's holder, THE Whiteboard_App SHALL renew the Claim's sequence number and time.
7. WHEN a `release_element` Action is accepted, THE Whiteboard_App SHALL remove the Claim from that Shape.
8. WHEN a `release_element` Action names a Shape with no Claim, THE Whiteboard_App SHALL accept the Action without changing the state.
9. IF a `release_element` Action names a Claim held by another actor and the acting user is not the Host, THEN THE Whiteboard_App SHALL reject the Action with a message naming the holder.
10. WHEN the Canvas shows a Claim older than CLAIM_TTL, THE Canvas SHALL omit the lock badge and the "not allowed" cursor for that Shape.

### Requirement 6: Roles and Permissions

**User Story:** As a canvas creator, I want to control who can edit and who can only watch, so that I can share the board safely.

#### Acceptance Criteria

1. THE Whiteboard_Server SHALL permit the Host role to submit every Action type.
2. THE Whiteboard_Server SHALL permit the Editor role to submit `create_shape`, `move_shape`, `resize_shape`, `label_shape`, `style_shape`, `delete_shape`, `restore_shape`, `claim_element` and `release_element`.
3. THE Whiteboard_Server SHALL permit the Observer role to submit no Actions.
4. IF a user other than the Host submits `restore_board`, THEN THE Whiteboard_Server SHALL reject the Action.
5. IF a Host submits `restore_board`, THEN THE Whiteboard_App SHALL accept the Action when its snapshot passes the rules in Requirement 2.
6. WHEN a `restore_board` Action is accepted, THE Whiteboard_App SHALL replace `shapes` and `deletedShapes` with the snapshot's records and clear every Claim.

### Requirement 7: Room Access by Secret Keys

**User Story:** As a canvas creator, I want to share editor and viewer links without exposing host control, so that guests get only the access I intend.

#### Acceptance Criteria

1. WHEN a user opens the application with no `room` query parameter, THE Whiteboard_Client SHALL generate a room ID and three Room_Keys, save them in `localStorage` under `wb:host:<roomId>`, and rewrite the URL to `?room=<id>` without any key.
2. WHEN a Host joins a Room the Whiteboard_Server does not yet know, THE Room_Authenticator SHALL register the Room's host, editor and viewer keys from the join credentials.
3. WHEN a join request presents a key that matches the Room's host, editor or viewer key, THE Room_Authenticator SHALL grant the Host, Editor or Observer role respectively, with the trimmed name as the actor ID.
4. THE Room_Authenticator SHALL compare keys in constant time.
5. IF a join request names a Room the Whiteboard_Server does not know and carries no creation keys, THEN THE Room_Authenticator SHALL refuse the join with the reason "canvas not found".
6. IF a join request presents a key that matches none of the Room's keys, THEN THE Room_Authenticator SHALL refuse the join with the reason "invalid invite link".
7. IF a join request has malformed JSON credentials, a name that is empty or longer than 32 characters after trimming, or a malformed key, THEN THE Room_Authenticator SHALL refuse the join with the reason "invalid credentials".
8. IF a join request supplies creation keys for a Room that already exists, THEN THE Room_Authenticator SHALL ignore the creation keys.
9. THE Room_Authenticator SHALL derive the role only from the key, so that a name beginning with `host` or `observer` has no effect on the role.
10. THE Whiteboard_Server SHALL keep Room_Keys out of actor IDs, Log entries and server output.
11. WHEN a user opens a URL with `invite=<key>`, THE Whiteboard_Client SHALL join with that key even when host keys for the Room exist in `localStorage`.
12. IF a URL has `room` and neither `invite` nor stored host keys, THEN THE Whiteboard_Client SHALL show a "Can't open this canvas" page without connecting.
13. IF the Whiteboard_Server refuses a join, THEN THE Whiteboard_Client SHALL close its connection and show the server's reason on a full-page message.
14. WHEN a user opens the application for the first time in a browser, THE Whiteboard_Client SHALL ask for a name, save the name in `localStorage` under `wb:name`, and reuse the saved name on later visits.

### Requirement 8: Sharing

**User Story:** As a Host, I want to copy editor and viewer links, so that I can invite people with the access level I choose.

#### Acceptance Criteria

1. WHILE the user is the Host, THE Canvas SHALL show a Share button.
2. WHEN the Host opens the Share dialog, THE Whiteboard_Client SHALL offer an editor Invite_Link and a viewer Invite_Link on the application's own origin and path.
3. WHILE the user holds the Observer role, THE Canvas SHALL hide the editing tools, the colour palette and the delete button, and SHALL show a "View only" label.
4. WHILE the user holds the Observer role, THE Canvas SHALL submit no Actions, including from keyboard shortcuts, the clipboard and text editing.

### Requirement 9: Server Hosting and Persistence

**User Story:** As an operator, I want to run the whiteboard server with one command, so that teams can collaborate over WebSocket.

#### Acceptance Criteria

1. WHEN the Whiteboard_Server starts, THE Whiteboard_Server SHALL listen for WebSocket connections on the port from the `PORT` environment variable, defaulting to 8080, and on the host from `HOST`, defaulting to `0.0.0.0`.
2. THE Whiteboard_Server SHALL accept an injected clock, Log store, snapshot store, snapshot policy, permissions and authenticator.
3. WHERE no store is injected, THE Whiteboard_Server SHALL keep the Log and snapshots in memory.
4. THE Whiteboard_Server SHALL take a snapshot after every 50 Log entries unless another snapshot policy is injected.
5. THE Whiteboard_Server SHALL hash the Log with SHA-256.
6. THE Whiteboard_Server SHALL hold a Room's ownership lease for 7 days, so that an idle canvas still accepts later Actions.
7. WHEN the Whiteboard_Server is closed, THE Whiteboard_Server SHALL stop the gateway, close the WebSocket server and close the SyncEngine server.
8. THE Whiteboard_Server SHALL ship as a Docker image built from the repository root with `whiteboard/Dockerfile`.
9. THE whiteboard package SHALL provide Terraform configuration in `whiteboard/infra` that deploys the server and the built web client to an AWS EC2 instance with HTTPS and secure WebSocket access.

### Requirement 10: Live Collaboration and Presence

**User Story:** As a participant, I want to see my teammates' cursors and in-progress drags, so that the board feels live.

#### Acceptance Criteria

1. WHEN a user moves the pointer over the Canvas, THE Whiteboard_Client SHALL send a `cursor` Ephemeral_Message carrying integer coordinates and the user's colour.
2. WHEN a peer's `cursor` message arrives, THE Canvas SHALL draw that peer's cursor with the peer's name and colour.
3. WHEN a user starts the Whiteboard_Client, THE Whiteboard_Client SHALL send a `presence_ping`, and SHALL send another every 2.5 seconds.
4. WHEN the page unloads or the Whiteboard_Client closes, THE Whiteboard_Client SHALL send a `presence_leave`.
5. WHEN a `presence_leave` arrives, THE Whiteboard_Client SHALL remove that peer's cursor and presence entry.
6. THE Canvas SHALL show a participant list with each connected peer's name and colour, and the connection state.
7. WHILE a peer is dragging a Shape, THE Canvas SHALL show a ghost preview of the Shape at the peer's drag position.
8. WHEN a `drag_end` arrives or the Shape's Claim is released, THE Whiteboard_Client SHALL remove the ghost preview for that Shape.
9. THE Whiteboard_Client SHALL send Ephemeral_Messages without writing them to the Log.
10. THE Whiteboard_Client SHALL send at most one cursor message and at most one drag-preview message per 120 ms.
11. WHEN a user changes colour, THE Whiteboard_Client SHALL keep the existing connection open and SHALL send a `presence_ping` carrying the new colour.
12. IF an Ephemeral_Message has an unrecognised shape, THEN THE Whiteboard_Client SHALL ignore the message.

### Requirement 11: Drag Lifecycle

**User Story:** As a participant, I want dragging a shape to be smooth for everyone and settle as one change, so that the history stays readable.

#### Acceptance Criteria

1. WHEN a user presses on a Shape with the Select tool and moves the pointer, THE Whiteboard_Client SHALL submit a `claim_element` Action for that Shape.
2. WHILE a user drags a Shape, THE Whiteboard_Client SHALL send `drag_preview` messages and SHALL write nothing to the Log.
3. WHEN a user releases a dragged Shape after moving it, THE Whiteboard_Client SHALL send `drag_end`, submit one `move_shape` Action with the total offset, and then submit `release_element`.
4. WHEN a user releases a dragged Shape without having moved it, THE Whiteboard_Client SHALL submit `release_element` without a `move_shape` Action.
5. WHEN a user cancels a drag, THE Whiteboard_Client SHALL send `drag_end` and submit `release_element`.
6. IF the server refuses a `claim_element` Action, THEN THE Canvas SHALL leave no drag active.
7. WHEN a claim is granted after the user released the pointer, THE Canvas SHALL release the claim and SHALL NOT start a drag.
8. THE Whiteboard_Client SHALL round every coordinate and offset to an integer before sending it.

### Requirement 12: Drawing Tools and Canvas Navigation

**User Story:** As a participant, I want familiar drawing tools and navigation, so that I can sketch quickly.

#### Acceptance Criteria

1. THE Canvas SHALL offer the Hand, Select, Pen, Eraser, Rectangle, Ellipse, Arrow and Text Tools, each with a keyboard shortcut shown in its tooltip.
2. WHEN a user drags with the Rectangle or Ellipse Tool, THE Canvas SHALL submit one `create_shape` Action for a Shape spanning the dragged box, and SHALL square the box while Shift is held.
3. WHEN a user clicks with the Rectangle or Ellipse Tool without dragging, THE Canvas SHALL submit one `create_shape` Action at that position with the active style.
4. WHEN a user draws with the Pen Tool, THE Canvas SHALL submit one `create_shape` Action of kind `freedraw` holding the stroke's integer points.
5. WHEN a user drags with the Arrow Tool from one Shape to a different Shape, THE Canvas SHALL submit one Connector `create_shape` Action that links the two Shapes.
6. WHEN a user clicks with the Text Tool, THE Canvas SHALL open a text editor at that position, and SHALL submit a `create_shape` Action of kind `text` when the user commits non-empty text.
7. WHEN a user passes the pointer over a Shape with the Eraser Tool pressed, THE Canvas SHALL submit a `delete_shape` Action for that Shape.
8. WHEN a user double-clicks a rectangle, ellipse or text Shape, THE Canvas SHALL open a text editor for its label, add a new line on Enter, and commit the label on blur, on Escape, or on Ctrl or Cmd with Enter.
9. WHEN a user presses on empty Canvas with the Select tool and drags, THE Canvas SHALL clear the current selection unless Shift is held, SHALL draw a selection box, and WHEN the user releases, THE Canvas SHALL select the Shapes fully inside the box.
10. WHEN a user presses on the Canvas with the Hand Tool, with the middle mouse button, with Alt held, or with Space held, and drags, THE Canvas SHALL pan the view.
11. WHEN a user scrolls with Ctrl or Cmd held, THE Canvas SHALL zoom between 20% and 300%.
12. WHEN a user selects a single Shape, THE Canvas SHALL show eight resize handles, and WHEN the user drags a handle, THE Canvas SHALL keep the opposite side fixed and SHALL stop at a minimum size of 20.
13. WHILE Shift is held during a corner-handle resize, THE Canvas SHALL keep the Shape's proportions.
14. WHEN a resize ends, THE Canvas SHALL submit one `resize_shape` Action that carries the new position when the top or left edge moved.
15. WHEN a Connector's end Shape moves or resizes, THE Canvas SHALL redraw the Connector to the nearest anchor sides, unless the Connector names an anchor side.
16. WHEN a press lands on a sticky note's text area, THE Canvas SHALL place the text cursor and SHALL NOT start a drag or submit a claim.
17. THE Canvas SHALL render every Shape from the Whiteboard_Client's mirrored state.

### Requirement 13: Properties and Selection Editing

**User Story:** As a participant, I want to restyle, duplicate and delete selections with shortcuts, so that I can edit quickly.

#### Acceptance Criteria

1. WHEN one or more Shapes are selected or a drawing Tool is active, THE Canvas SHALL show a properties panel with stroke colour, background colour, stroke width, stroke style and opacity.
2. WHEN the user changes a property while Shapes are selected, THE Canvas SHALL submit one `style_shape` Action per selected Shape and SHALL use the value for Shapes drawn next.
3. WHEN the user presses Delete or Backspace with Shapes selected, THE Canvas SHALL delete the selection as in Requirement 4.
4. WHEN the user duplicates the selection, THE Canvas SHALL create copies offset by 10 pixels, with new UUID-based IDs, and select the copies.
5. WHEN the user copies a selection, THE Canvas SHALL write the Shapes to the system clipboard as JSON of type `syncengine-whiteboard/shapes`.
6. WHEN the user pastes valid whiteboard clipboard data, THE Canvas SHALL create the Shapes with new IDs offset by 20 pixels, point copied Connectors at the copies, and select the copies.
7. IF the clipboard data is not valid whiteboard data, THEN THE Canvas SHALL ignore the paste.
8. WHEN the user presses an arrow key with Shapes selected, THE Canvas SHALL submit `move_shape` Actions of 1 pixel per Shape, or 10 pixels while Shift is held.
9. WHEN the user presses Ctrl or Cmd with A, THE Canvas SHALL select every Shape.
10. WHEN the user presses Escape, THE Canvas SHALL clear the selection.
11. WHILE focus is in a text input or text area, THE Canvas SHALL ignore tool shortcuts and Delete or Backspace shape deletion.
12. WHEN the user edits sticky-note text, THE Canvas SHALL keep every typed character in a local draft, and SHALL submit one `label_shape` Action per edit burst, committed when the field loses focus or after 500 ms without typing, and SHALL submit nothing when the text equals the current label.
13. WHEN the user creates a Shape, THE Whiteboard_Client SHALL give it an ID from `crypto.randomUUID()`.

### Requirement 14: History, Scrubbing and Restore

**User Story:** As a participant, I want to scrub back through the board's history and the Host to restore an earlier version, so that mistakes are recoverable without erasing the record.

#### Acceptance Criteria

1. WHEN the user opens the Scrubber, THE Scrubber SHALL offer a slider from sequence 0 to the current head sequence.
2. WHEN the user moves the slider to a sequence below the head, THE Canvas SHALL show the board as it was at that sequence, obtained by replay.
3. WHILE the Canvas shows a past sequence, THE Canvas SHALL be read-only and SHALL submit no Actions.
4. WHEN the user chooses to view the live board or closes the Scrubber, THE Canvas SHALL show the live board.
5. WHILE the Canvas shows a past sequence, THE Scrubber SHALL show a one-line description of the step, such as "Bob moved a rectangle", with its age.
6. WHERE the user is the Host, THE Scrubber SHALL offer a Restore button.
7. WHEN the Host chooses Restore at a past sequence, THE Whiteboard_Client SHALL submit a `restore_board` Action carrying that sequence and the board state at that sequence, and THE Canvas SHALL then show the live board.
8. WHEN a `restore_board` Action is accepted, THE Log SHALL retain every earlier entry, so that the restore appears as a new entry at the head.
9. WHEN a single Shape is selected, THE Canvas SHALL show an info card listing the Shape's edits newest first, each with the actor and the kind of change.
10. THE Whiteboard_Client SHALL omit `claim_element` and `release_element` steps from a Shape's edit history.
11. THE Whiteboard_Client SHALL build the history from the Log entries it applies, using the SyncEngine blame index.

### Requirement 15: Diagram Outline Summary

**User Story:** As a participant, I want a plain-text outline of the diagram, so that I can paste the structure into documents.

#### Acceptance Criteria

1. WHEN the user opens the summary, THE Canvas SHALL show the Diagram_Outline of the board being displayed.
2. THE Diagram_Outline generator SHALL list each non-note, non-text Shape with its label (or "Unnamed <kind>") and position, and SHALL list under it each Connector that starts at that Shape and the label of the Shape it reaches.
3. THE Diagram_Outline generator SHALL list sticky notes, free text and Connectors with a missing end Shape in separate sections.
4. THE Diagram_Outline generator SHALL end with counts of total elements, nodes and boxes, connectors and sticky notes.
5. WHEN the board has no Shapes, THE Diagram_Outline generator SHALL return an outline stating that the canvas is empty.

### Requirement 16: Deterministic, Verifiable Log

**User Story:** As an auditor, I want the whiteboard's log to replay to the same state and to reveal tampering, so that I can trust the recorded history.

#### Acceptance Criteria

1. THE Whiteboard_App SHALL use no wall-clock time, randomness or floating-point values inside `validate` and `apply`.
2. WHEN the same Action sequence is applied to the initial state, THE Whiteboard_App SHALL produce the same Whiteboard_State on every run.
3. THE Whiteboard_App SHALL declare a conflict policy of `rebase` for every Action type except `restore_board`, which SHALL be `strict`, and SHALL declare the state paths each Action touches.
4. THE Whiteboard_App SHALL provide a `describe` text for every Action type.
5. WHEN a Log from a whiteboard session is exported and verified with SyncEngine's `verifyLog`, THE verifier SHALL report the Log as valid.
6. IF any byte of an exported Log entry is altered, THEN THE verifier SHALL report failure at that entry's sequence number.
7. WHEN Log entries written by an earlier app version (1 to 3) are replayed, THE Whiteboard_App SHALL produce the same states as before.
8. FOR ALL valid `WhiteboardAction` values, parsing the JSON serialization of an Action with its schema SHALL accept the Action that was serialized (round-trip property).
9. FOR ALL Shape lists, writing them to the clipboard format and reading them back SHALL produce an equivalent Shape list (round-trip property).

### Requirement 17: Air Mode (Hand-Gesture Input)

**User Story:** As a participant, I want to draw and click with my hand in front of the webcam, so that I can present without a mouse.

#### Acceptance Criteria

1. WHEN the user turns on Air Mode or presses Alt+A, THE Canvas SHALL request camera access and load the hand-landmark model, and SHALL switch to the Pen Tool when the current Tool is not the Eraser.
2. WHILE Air Mode is on, THE Air_Mode dispatcher SHALL turn hand poses into pointer events: moving with the index finger moves the cursor, a pinch presses and drags, a raised middle finger after pointing clicks, a pan pose pans the Canvas, and a pause pose freezes input.
3. WHILE Air Mode is on and the cursor holds still over a button, THE Air_Mode dispatcher SHALL click the button after a dwell period and SHALL show the dwell progress.
4. WHEN the hand is no longer detected or Air Mode is turned off, THE Air_Mode dispatcher SHALL release any press or pan without clicking.
5. THE Air_Mode dispatcher SHALL dispatch pointer events that the Canvas handles in the same way as mouse events.
6. IF camera access is denied or the model fails to load, THEN THE Air_Mode overlay SHALL show an error status and the Canvas SHALL keep working with mouse and keyboard.
7. THE Whiteboard_App SHALL run the hand-tracking model locally from `/models/hand_landmarker.task` and `/wasm/`, falling back to the hosted model only when the local file is unavailable.

### Requirement 18: Client Connectivity

**User Story:** As a participant, I want the board to recover from network interruptions, so that I do not lose my place.

#### Acceptance Criteria

1. THE Whiteboard_Client SHALL connect to the WebSocket URL given by the `ws` query parameter, then `VITE_WS_URL`, then `ws://<hostname>:8080`, or `wss://<host>` on an HTTPS page.
2. THE Whiteboard_Client SHALL show the current connection state in the toolbar.
3. WHEN the connection drops, THE Whiteboard_Client SHALL reconnect with backoff and catch up on missed Log entries.
4. IF the server has restarted and lost its in-memory Log, THEN THE Canvas SHALL tell the user the canvas was lost and that the Host's browser can re-create it.
5. THE Whiteboard_Client SHALL accept an injected transport, scheduler, backoff policy, action-ID generator and signer, so that tests run without a network.
6. WHEN the Whiteboard_Client needs an action ID and none was injected, THE Whiteboard_Client SHALL use `crypto.randomUUID()`.

### Requirement 19: Test Coverage

**User Story:** As a maintainer, I want automated tests for the whiteboard's rules, server, client and interface logic, so that changes can be made safely.

#### Acceptance Criteria

1. THE whiteboard package SHALL include Vitest tests for schemas, reducer rules (including claims, expiry and Host override), the server and role permissions, the client and drag lifecycle, presence, room authentication, board history, the outline summary, interface geometry helpers, Air Mode tracking, and log verification.
2. WHEN `pnpm test` runs in the whiteboard package, THE test suite SHALL pass.
3. WHEN `pnpm lint` and `pnpm typecheck:tests` run at the repository root, THE whiteboard package SHALL produce no errors.
