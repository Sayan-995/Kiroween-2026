# Implementation Plan: Multiplayer Match

## Overview

Several players join a room by URL and fight each other. Other players look and behave like the NPC. The work goes in this order: first a spike that proves game2 can use the SyncEngine packages (linking, bundling, a working server with a custom authenticator and a transport wrapper), then the pure rules, the config and spawn points, the server, the network adapter, the game changes and the HUD, and last a check in a real browser with two tabs.

Conventions for all tasks:

- Code lives under `game2/` as laid out in design.md. Never edit anything in `assets/`, and never edit a SyncEngine package (`../packages/*`, `../modules/*`). If a SyncEngine change looks necessary, stop and ask the project owner.
- Use exact pinned versions (no `^` or `~`) for every new third-party dependency. Look each one up with `pnpm view <name> version` and prefer the version the root workspace already pins (`ws` 8.22.1, `@types/ws` 8.18.2). Use the `zod` version that `sim` and `terrain-assets` already use.
- Do not hand-write general-purpose primitives: ids come from `crypto.randomUUID()`, hashing and canonical JSON from `@syncengine/canonical`, WebSocket from the platform and `ws`.
- Rules (`@game2/match-app`) use integers only, `ctx.time` and `ctx.rng` only, no wall clock, no floats, no I/O. Everything else (stores, clocks, transports, schedulers) is injected. No module-level mutable state.
- Log and message formats are versioned. Pose and Shot messages carry `v: 1`. The Match_App has `version` 1.
- Names of design patterns appear in docs only, never in code comments.
- Tests are few and optional (marked `*`). Verification is a manual list plus a run in a real browser with Playwright.
- Do not use `cd` in shell commands; use the working-directory parameter. Start the servers as background processes, never from a blocking call. After editing `packages/contracts` or `packages/sim`, run `pnpm --filter @game2/contracts --filter @game2/sim build` so the client sees the change.
- Playwright notes: headless rendering is slow, so hold keys for 10 s or more; use `?player=alice` and `?player=bob` so ids are stable; open the second tab with the tabs tool (same browser, separate `sessionStorage`); screenshots can be one frame old; if the frame rate falls to about 1, close the browser and reopen it.
- Do not commit or push unless the project owner asks.

## Tasks

- [x] 1. Spike: SyncEngine inside game2
  - [x] 1.1 Prove linking, the server and the transport wrapper in Node
    - Build the SyncEngine packages (`pnpm --dir .. build`, which runs `tsc -b` at the repository root). Create `game2/spike/syncengine/` as a small workspace package with `link:` dependencies on `@syncengine/contracts`, `canonical`, `client`, `transport`, `rooms`, `gateway`, `engine` and an exact `ws`
    - Write a script modelled on `../packages/gateway/src/ws.e2e.test.ts` with a tiny counter app: a `WebSocketServer` on a free port, `createWsServerTransport`, a custom `Authenticator` that parses a JSON credential and records connection to player, a transport wrapper that rewrites `payload.p` of inbound `ephemeral-send` messages with `decodeMessage` and `encodeMessage`, `createGateway`, and `createServer(app)` with `ephemeralRateLimit` raised
    - Connect two `createSyncClient` instances (Node `ws` as the socket) and show: both join, an action by one reaches both, an ephemeral message is relayed with the stamped player id even when the sender wrote another one, the connection close triggers a server-side `server.submit` of a `leave` action, and a rate limit of 40 ephemeral messages per second lets 30 per second pass
    - Print the results. Note the Node version
    - _Done. All checks passed. See `game2/SPIKE-SYNCENGINE.md` for the results and the three corrections to the design (leave through the gateway, join refusals, rejoin self-healing)._
    - _Requirements: 1.2, 1.3, 6.2, 6.4, 6.5, 6.6, 6.7_
  - [x] 1.2 Prove bundling and type checking in the browser build
    - Add a throwaway page to the spike that imports `createSyncClient` from `@syncengine/client`, `createWsClientTransport` from `@syncengine/transport` and `createSha256` from `@syncengine/canonical`, and connects to the spike server from Vite
    - Check that the page loads without errors in Vite dev and in `vite build`. The expected obstacle is `import { randomUUID } from "node:crypto"` in the transport package's `ws-server.js`. Try, in order: a `resolve.alias` for `node:crypto` to a stub that re-exports `crypto.randomUUID`; a small `Transport` adapter over the platform `WebSocket`. Record which one works
    - Check that Vite serves the linked packages (`server.fs.allow` must include the repository root) and that `tsc` (the `typescript` 6 alias and `@typescript/native` 7) reads the `.d.ts` files of the linked packages with `skipLibCheck` on
    - Write the results, the chosen fix and the exact versions to `game2/SPIKE-SYNCENGINE.md`. If neither fix works, or anything needs a SyncEngine change, stop and ask the project owner before going on
    - _Done. The `node:crypto` alias works in dev and build; no SyncEngine change was needed._
    - _Requirements: 1.2, 1.3, 1.9, 1.10_

- [x] 2. Scaffold the new packages and scripts
  - [x] 2.1 Create `match-app`, `net-client` and `match-server`
    - Create the three packages with `package.json` (exact pins; `link:` paths for SyncEngine packages as proven by the spike), `tsconfig.json` extending `../../tsconfig.base.json`, `eslint.config.js`, `src/index.ts`, and the scripts `build`, `test` (`vitest run --passWithNoTests`) and `lint`
    - Add ESLint `no-restricted-imports` rules: `match-app` may import only `@syncengine/contracts`, `@syncengine/canonical` and `zod`; `net-client` may import `@game2/contracts`, `@game2/match-app` and the browser-safe `@syncengine/*` packages, never `ws`, `rooms`, `gateway` or `engine`; `client-web` may not import `@syncengine/*` except `main.ts`
    - Add the new packages to the game2 root `package.json` dependencies and run `pnpm install`
    - Add game2 root scripts: `dev:syncengine` (run `tsc -b` for only the packages we use, in the repository root: `contracts canonical transport client ephemeral engine rooms gateway store log`; the root `pnpm build` fails because the root tsconfig references a missing `pokemon/` folder), `dev:server`, `dev:client`, and `dev` that runs `dev:syncengine`, builds the game2 libraries, then runs `dev:server` and `dev:client` in parallel (`pnpm --parallel`). Add `spawn-points` (task 5.2)
    - Run `pnpm build` and `pnpm lint` and confirm they pass on the empty packages
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8_
  - [x] 2.2 Update the Vite config
    - Allow the repository root in `server.fs.allow`; add the `node:crypto` alias (and its stub file under `client-web/src/shims/`) if the spike needed it
    - _Requirements: 1.3, 1.9_

- [x] 3. Contracts
  - [x] 3.1 Add the match port and the small `ActorFeed` changes
    - Add `packages/contracts/src/match.ts` with `ConnectionStatus`, `ActionOutcome`, `MatchPlayerView`, `MatchView`, `MatchRulesView`, `PoseSample`, `ShotNotice` and `MatchSession` exactly as in design.md, and export them
    - Change `ActorFeed.reportHit` to return `HitResult | Promise<HitResult>` with `HitResult = { readonly accepted: boolean }`, and add the optional `hidden?: boolean` to `ActorUpdate`
    - Update `createNpcActor` (`packages/sim`) to return `{ accepted: true }`, and `fireShot` in `game.ts` to flash the hit marker when the result is accepted (await the promise when there is one)
    - Build `contracts` and `sim`, then run `pnpm lint` and the client type check
    - _Requirements: 8.1, 9.2, 9.6_

- [x] 4. Match_App (rules)
  - [x] 4.1 Rules schema, config parsing and fingerprint
    - In `packages/match-app/src/rules.ts` add `MatchRules`, `DEFAULT_MATCH_RULES`, `validateMatchRules` (every key named in errors; positive integers; `maxPlayers` 1 to 32; at least one spawn point) and `rulesFingerprint(rules, hash)` (hex SHA-256 of the canonical JSON)
    - Add `parseMatchConfig(raw)` for `config/match.json` (sections `rules`, `net`, `server`, `ui`; strict keys) and `parseSpawnPoints(raw)` for `config/spawn-points.json` (`formatVersion` 1, integer centimetres), returning `Result` values
    - _Requirements: 3.13, 13.1, 13.2, 13.4, 13.5, 13.7_
  - [x] 4.2 State, action schemas and the `AppDefinition`
    - Implement `MatchState`, the four action schemas (`zod`, wrapped into SyncEngine's `{ success, message }` result), `createMatchApp({ rules, hash })`, `validate` and `apply` as specified in design.md (join, leave, hit, respawn; spawn protection; respawn delay; spawn index from `ctx.rng` that differs from the previous one)
    - Compute the fingerprint once when the app is created. No `paths` on any action
    - Keep `validate` and `apply` free of wall clock, floats, I/O and mutation
    - _Requirements: 3.1 to 3.13, 4.1 to 4.6, 5.3, 5.4, 5.5_
  - [ ]* 4.3 Property tests for the rules
    - With `fast-check` and `vitest`: replay determinism, health bounds, kill accounting, refusals and the respawn spawn point (Properties 1 to 5), at least 100 runs each, tagged `Feature: multiplayer-match, Property N: ...`
    - _Requirements: 3.2, 4.1 to 4.6, 5.3 to 5.5_

- [x] 5. Config files and spawn points
  - [x] 5.1 Write `config/match.json` and `config/weapons.json`
    - Use the defaults from requirements.md. Weapons file as in design.md
    - _Requirements: 13.1, 13.3, 13.8_
  - [x] 5.2 Spawn point generator
    - Write `tools/generate-spawn-points.ts` (run with `node --experimental-transform-types --import ./tools/register-ts-hooks.mjs`, script `pnpm spawn-points`) using the Collision_File reader and the Rapier adapter, with the steps in design.md. Write `config/spawn-points.json` (24 points, integer cm, sorted, identical on repeated runs)
    - Run it twice and check the outputs are byte-identical. Spot check a few points by plotting their height and slope in the script output
    - _Requirements: 5.9, 13.2_

- [x] 6. Match_Server
  - [x] 6.1 Authenticator, connection registry and the transport wrapper
    - `connections.ts` (per-instance map of connection to `{ room, player, session }`), `authenticator.ts` (parse and validate the JSON credentials and the room id pattern; role `member`), `edges.ts` (wrapper around a `Transport` that stamps `payload.p` on inbound `ephemeral-send` and calls an `onClosed` callback on close)
    - _Requirements: 6.4, 6.5, 6.6, 15.2_
  - [x] 6.2 `createMatchServer` and `main.ts`
    - Compose the server as in design.md: `createServer(app)` with the memory store, the epoch-millisecond clock, SHA-256, permissions, the action rate limit (30 burst, 15 per second), the ephemeral rate limit (60 burst, one token per 25 ms) and `maxRooms`; `WebSocketServer` on `127.0.0.1:<port>`; `createWsServerTransport`; the wrapper; `createGateway`
    - `submitLeave` reads the room head from the store and submits `leave` with the recorded session; errors are logged and swallowed
    - `main.ts` reads and validates `config/match.json` and `config/spawn-points.json` (print every wrong key and exit 1), starts the server, logs room open, join, leave and refusal lines, and stops cleanly on `SIGINT`
    - _Requirements: 6.1, 6.2, 6.3, 6.7 to 6.10, 14.1, 14.2, 14.4_
  - [x] 6.3 Server smoke script
    - Write `tools/match-smoke.ts` (`pnpm match-smoke`): start the server in-process on a free port, connect two fake players with `ws` and `createNetClient`-free raw SyncEngine clients, and check: both join; a rules mismatch is refused; a ninth player is refused when `maxPlayers` is 8; five body hits kill a player and `deaths` and `kills` update; a respawn before the delay is refused and one after it is accepted with a different spawn index; a forged `p` in an ephemeral message arrives with the real id; closing a connection removes the player; a second room is isolated
    - Run it and print a pass or fail line per check
    - _Requirements: 3.5, 3.6, 4.2 to 4.5, 5.3, 5.4, 6.5, 6.6, 6.8, 15.2, 15.3_

- [x] 7. Net_Client
  - [x] 7.1 Wire formats and validation
    - `wire.ts`: encode and decode Pose and Shot (version 1, short keys as in design.md, three-decimal rounding), a strict validator (known version and kind, finite numbers, size at most 512 bytes, position inside the map bounds plus a margin) that returns nothing for bad input
    - _Requirements: 7.2, 7.3, 14.5, 15.5_
  - [x] 7.2 `createNetClient`
    - Implement `MatchSession` on `createSyncClient`: credentials, status mapping, auto `join` when connected and the local player is missing or has another session, the `MatchView` with `self`, throttled `sendPose` (newest value wins), `sendShot`, `onPose` and `onShot` using the stamped `p`, `reportHit`, `requestRespawn`, refusal handling (rules mismatch, room full, server restarted) and `pagehide` close
    - Inject the scheduler, `now`, action id source, hash and socket factory. No module-level state
    - _Requirements: 2.8, 3.5, 7.1, 7.2, 8.3, 9.2, 11.1 to 11.6, 14.2_

- [x] 8. Small additions to the simulation and the camera
  - [x] 8.1 `respawnAt`, `reset` and `setYaw`
    - `PlayerSim.respawnAt(feet)`: teleport, remember the point as the new spawn, return the state. `WeaponSim.reset()`: full magazine, ready, no cooldown. `FppCamera.setYaw(yaw)` and `setPitch(pitch)`
    - Build `contracts` and `sim`, run lint and the type check
    - _Requirements: 5.6, 5.8_

- [x] 9. Client modes and the URL
  - [x] 9.1 Move the NPC code behind `GameMode`
    - Define `GameMode`, `ModeContext` and `ModeStep` in `client-web/src/modes/`. Move the NPC creation, the NPC panel, the `N` key and the hit counter from `game.ts` into `offline-mode.ts`. `game.ts` keeps the loop, the input, the camera, the weapon, the registry, the impact marks and the tracers, and calls the mode at the points in design.md
    - Check offline mode behaves exactly as before (open `/`, the NPC fights, `N` respawns it)
    - _Requirements: 12.1, 12.2, 12.3, 12.4_
  - [x] 9.2 URL parameters and the composition root
    - `url-params.ts`: read and validate `room`, `player`, `server`; per-tab Player_Id in `sessionStorage`; Session_Id per page load; default server `ws://127.0.0.1:8787`; errors shown on screen
    - `main.ts`: choose the mode; in match mode load and validate `config/match.json` and `config/spawn-points.json`, build the Net_Client (hash from `createSha256`, scheduler from `setTimeout`, `crypto.randomUUID`) and pass the `MatchSession` to `startGame`
    - _Requirements: 2.1 to 2.5, 13.4_

- [x] 10. Remote players
  - [x] 10.1 `PoseBuffer`
    - Implement `pose-buffer.ts` as in design.md (sorted by sequence, drop stale, offset by the smallest observed arrival difference, interpolation, 100 ms extrapolation, no mixing across respawns)
    - _Requirements: 7.4, 7.5, 7.6, 7.9_
  - [ ]* 10.2 Property test for the buffer
    - Property 6 with `fast-check`: monotonic, no overshoot, at most 100 ms extrapolation, no mixing of respawn counts
    - _Requirements: 7.4 to 7.6_
  - [x] 10.3 `createRemoteActor` and registry support
    - Implement `remote-actor.ts` (pose and shot subscriptions, snapshot from pose and view, pose gating on respawn, `damaged` `died` `respawned` events from view changes, `reportHit` through the session, `dispose`). Add `hidden` handling and the `showHealthBar` option to `ActorRegistry`, `createActorView` and the nameplate
    - _Requirements: 4.7, 5.2, 5.7, 7.7, 7.8, 8.1 to 8.7, 14.3_

- [x] 11. Match mode
  - [x] 11.1 Lifecycle, spawn, poses and shots
    - `match-mode.ts`: create and remove Remote_Actors from the view (cap at `maxPlayers`), spawn the local player from `rules.spawnPoints[spawnIndex]` on first appearance and on every respawn (ground by `resolveSpawn`, try the next points when blocked, `respawnAt`, `weapon.reset`, face the map centre), send a Pose every fixed step while alive, send a Shot_Notice for every local shot with the origin, end point and normal
    - _Requirements: 5.6, 5.7, 7.1, 8.3, 9.1, 9.3, 9.4_
  - [x] 11.2 Damage, death, respawn and connection handling
    - Return `controls: 'locked'` while dead; drive the death overlay and the countdown from the time the death was observed; call `requestRespawn` when it ends and retry every 250 ms; trigger the damage flash on health drops; react to `status` (chip, refusal screen, rejoin after reconnect)
    - _Requirements: 4.7, 5.1, 5.3, 9.6, 9.7, 10.5, 10.8, 11.2 to 11.6_

- [x] 12. HUD
  - [x] 12.1 Weapon registry and icon
    - `weapon-registry.ts` reads and validates `config/weapons.json` and maps model ids to loaders; `weapon-icon.ts` renders the M16 once from the side to a transparent canvas with a small offscreen renderer, returns a data URL and disposes the renderer, with a text fallback
    - _Requirements: 10.2, 10.3, 13.3_
  - [x] 12.2 Player panel, room chip, death overlay, damage flash and layout
    - `player-panel.ts` (weapon image, health number and bar, colour by health), `room-chip.ts`, `death-overlay.ts`, `damage-flash.ts`; move the debug stats panel below the Player_Panel; hide the NPC panel in match mode; set all received strings as text, never as HTML
    - _Requirements: 10.1, 10.4 to 10.8, 15.6_

- [x] 13. Documentation
  - [x] 13.1 README and the manual test list
    - Add a "Multiplayer" section to `game2/README.md`: how to start (`pnpm dev`), the URLs for two tabs, the config files and what needs a restart, the ports, the trust model and its limits, and the manual test list from design.md
    - Update `CREDITS.md` only if a new asset was added (none is expected)
    - _Requirements: 15.1, 16.1_

- [x] 14. Verification in a real browser
  - [x] 14.1 Run the manual list with two tabs
    - Start `pnpm dev` as a background process. With Playwright open `/?room=arena1&player=alice` and a second tab `/?room=arena1&player=bob`, and run steps 1 to 11 of the manual list. Use screenshots and the HUD text (`#hud-*` elements) as evidence. Fake the pointer lock as in earlier checks; hold keys for 10 s or more
    - Fix every defect found and run the affected steps again. Report which steps passed and which could not be checked
    - _Done with two tabs (Playwright). Passed: join and see each other, hit then death then respawn at a different spawn point, close a tab (leave), refresh and rejoin, offline mode, weapon icon and health panel. Not checked by eye: the bullet streak and muzzle flash on the other screen (the shot notice arrives, see the smoke script), and a head hit in the browser (checked in the smoke script)._
    - _Requirements: 16.1, 16.2_

- [x] 15. Final checkpoint
  - [x] 15.1 Build, lint, smoke script and unchanged inputs
    - Run `pnpm build`, `pnpm lint` and `pnpm match-smoke` in game2, the SyncEngine build at the root, and the optional tests if they were written. Check that `git status` shows no change under `assets/`, `../packages/` or `../modules/`
    - Report the results to the project owner, with the remaining risks from design.md
    - _Requirements: 16.3, 16.4_

## Notes

- If the spike (task 1) shows that the linked SyncEngine packages cannot be used from game2 without changing them, stop and ask the project owner. Options to discuss then: a small `@syncengine/transport` export split, moving game2 into the root workspace, or a transport adapter written in game2.
- The memory log means a server restart empties every room. That is expected in this phase.
- Offline mode must keep working at every checkpoint. After tasks 3, 9 and 11, open `/` and check the NPC still fights.
- Optional tasks (marked `*`) are the property tests. They are cheap and run fast; do them if time allows, and skip them without asking if the project owner prefers manual checks only.
- Wave check: every leaf task is in exactly one wave, and no two tasks in a wave edit the same file.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2"] },
    { "id": 2, "tasks": ["2.1"] },
    { "id": 3, "tasks": ["2.2", "3.1", "4.1", "8.1"] },
    { "id": 4, "tasks": ["4.2", "5.1", "9.1"] },
    { "id": 5, "tasks": ["4.3", "5.2", "6.1", "7.1", "10.1"] },
    { "id": 6, "tasks": ["6.2", "7.2", "10.2", "10.3", "12.1"] },
    { "id": 7, "tasks": ["6.3", "9.2", "11.1", "12.2"] },
    { "id": 8, "tasks": ["11.2"] },
    { "id": 9, "tasks": ["13.1"] },
    { "id": 10, "tasks": ["14.1"] },
    { "id": 11, "tasks": ["15.1"] }
  ]
}
```
