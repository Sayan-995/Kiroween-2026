# Whiteboard

A real-time collaborative whiteboard built on SyncEngine. Several people draw on one canvas, see each other's cursors and drags live, scrub back through the board's history, and restore any earlier moment. Every change is an action in a hash-chained log, so the session can be replayed and checked for tampering. You can also draw without a mouse: Air Mode follows your hand through the webcam.

This is the first of the two apps that prove the SyncEngine template. The second is the game in [`../Genx0`](../Genx0/README.md).


**Try Online at:** https://aeroboard.pages.dev

## Features

- **Shapes:** rectangles, ellipses, text, freehand pen strokes and arrows that stay attached to the shapes they connect. Move, resize, label, style and delete them; deleted shapes can be brought back from history.
- **Live collaboration:** everyone's cursor, plus a faint preview of a shape while someone else drags it. A shape is claimed while someone holds it, so two people cannot move it at once.
- **Roles by invite link:** the creator is the host. The Share dialog gives a "Can edit" link and a "Can view" link. A viewer sees changes live but cannot edit. The server checks the role on every action.
- **Time travel:** the history scrubber shows the board at any past step. The host can restore the board to that step; the restore is itself a new action, so nothing is lost.
- **Per-shape history:** select a shape to see who created it and every change since, with the step number of each.
- **Outline export:** a plain-text summary of the shapes, connections and notes, ready to copy.
- **Air Mode (Alt+A):** hand tracking with MediaPipe, running in the browser. No video leaves the machine.

### Air Mode gestures

| Gesture | Action |
|---|---|
| Index finger up | Move the cursor |
| Raise the middle finger too | Click or select |
| Pinch and hold | Draw, drag or erase |
| Open palm | Pan the canvas |
| Fist | Pause |
| Hold still on a button | Click it |

### Keyboard shortcuts

| Key | Tool |
|---|---|
| H | Hand (pan) |
| V or 1 | Select |
| R or 2 | Rectangle |
| P or 3 | Pen |
| O or 4 | Ellipse |
| A or 5 | Arrow |
| T or 8 | Text |
| E or 0 | Eraser |
| Ctrl + / Ctrl − / Ctrl 0 | Zoom in, zoom out, reset zoom |

## Run it locally

You need Node.js 20 or newer and pnpm 12 (`corepack enable` turns it on). Run everything from the repository root.

```sh
pnpm install
pnpm build                                     # SyncEngine packages and the whiteboard server
node whiteboard/dist/server/run.js             # WebSocket server on ws://0.0.0.0:8080
pnpm --filter @syncengine/whiteboard dev       # in a second terminal: the UI on http://localhost:3000
```

Open http://localhost:3000, enter a name, and a new board opens with you as host. Press **Share** to copy an edit or view link, and open it in a second browser window to collaborate with yourself.

Rooms live in memory. Restarting the server clears every board.

### Settings

| Setting | Where | Default |
|---|---|---|
| `PORT` | server environment | `8080` |
| `HOST` | server environment | `0.0.0.0` |
| `VITE_WS_URL` | UI build environment | `ws://<page host>:8080`, or `wss://<page host>` on https |
| `?ws=` | page address | overrides the server URL for one tab |

## Checks

From the repository root:

```sh
pnpm test             # includes whiteboard/test
pnpm lint
pnpm typecheck:tests
```

`whiteboard/test/verify.test.ts` records a real session, verifies the exported log, then changes one byte and checks that verification fails.

## Code layout

```
src/domain/    the rules: state, action schemas, validate and apply (the SyncEngine AppDefinition)
src/server/    the WebSocket server, room creation and invite-key authentication
src/client/    the typed browser client and the history index
src/ui/        React UI: canvas, toolbar, scrubber, share dialog, Air Mode
test/          unit, integration and end-to-end tests
infra/         Terraform and a deploy script for AWS EC2
```

The rules in `src/domain/` are about 700 lines. Everything else that makes the board collaborative (rooms, reconnect, the log, replay, roles, rate limits, presence) comes from the SyncEngine packages in `../packages`.

## Deploy

`infra/` deploys the server and the UI to one EC2 instance with HTTPS. See [`infra/README.md`](infra/README.md).


## How it was built

Planned and built with Kiro. The spec is [`.kiro/specs/whiteboard-creation/`](../.kiro/specs/whiteboard-creation/), and the bug fixes after code review are in [`.kiro/specs/whiteboard-must-fix-bugs/`](../.kiro/specs/whiteboard-must-fix-bugs/).
