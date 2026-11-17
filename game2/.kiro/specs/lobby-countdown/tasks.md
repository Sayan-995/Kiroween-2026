# Implementation Plan: Lobby and Countdown

## Overview

Players create a room, share a 6 character code, wait in a lobby for 60 seconds, then all spawn at once at distinct spawn points at least 20 m apart. The order: rules first (they decide everything), then the port and the net client, the server and the smoke script, then the client screens and the match mode, then LAN play, docs and a browser check.

Conventions for all tasks:

- Work on branch `feature/lobby-countdown` in `game2/`. Never edit `assets/`, a SyncEngine package (`../packages/*`, `../modules/*`), or the `forms`, `creatures` and transformation code.
- Run pnpm through `npx pnpm` on this machine. After editing `contracts`, `sim`, `match-app` or `net-client`, run `npx pnpm dev:libs` so the client sees the change.
- Rules (`match-app`) use integers, `ctx.time` and `ctx.rng` only; no wall clock, no floats, no I/O, no mutation.
- New dependency: `nanoid` `6.0.2`, exact pin, in `client-web` only.
- Pattern names appear in docs only, never in code comments. Outside text is set as text, never as HTML.
- Offline mode (with T to transform) must work after every task that touches `client-web`.
- Commit after each finished task group once its checks pass (see `.kiro/steering/commit-per-feature.md`), with a message such as `feat(lobby): ...`. Stage files by name. Do not push unless the project owner asks.

## Tasks

- [ ] 0. Clear the lint blocker
  - [ ] 0.1 Ask the project owner whether to delete `packages/client-web/src/render-capacity.ts` and `render-capacity.html` (untracked, from earlier work) or move them to `game2/spike/`. Do what they choose, then confirm `npx pnpm lint` passes on the unchanged branch
    - _Requirements: 8.7_

- [ ] 1. Match_App rules version 2
  - [ ] 1.1 Rules and config
    - `rules.ts`: add `lobbyDurationMs` (1000..600000, default 60000) and `minSpawnDistanceCm` (0..100000, default 2000); default `maxPlayers` 16; the two spawn list checks (count at least `maxPlayers`, pairwise integer squared distance); both keys in `rulesFingerprint`
    - `config.ts`: `server.host` (default `0.0.0.0`). `config/match.json`: `maxPlayers` 16, `lobbyDurationMs` 60000, `minSpawnDistanceCm` 2000, `host` `0.0.0.0`
    - _Requirements: 5.3, 5.8, 7.1_
  - [ ] 1.2 State, schemas, refusals and the rules
    - `refusals.ts` with `REFUSALS`; `state.ts` with `MatchRoom`, `name`, `order`, `lastJoinAt`; `actions.ts` with the join schema (`mode`, `name`, `DISPLAY_NAME_PATTERN` exported)
    - `app.ts`: the join order of checks, create and join, free spawn index from `ctx.rng`, `spawnedAt = startsAt`, `notStarted` for `hit` and `respawn`, `initialState` with `room: null`, `MATCH_APP_VERSION = 2`, `describe` for create
    - Export the new names from `index.ts`. Build and lint
    - _Requirements: 2.2, 2.3, 3.2, 3.3, 3.4, 3.5, 3.6, 5.1, 5.2, 5.5, 5.6, 5.7, 5.8, 8.1, 8.2_
  - [ ]* 1.3 Property tests: distinct spawn indices under random join and leave sequences; replay gives the same state
    - _Requirements: 5.1, 5.7_

- [ ] 2. Port and Net_Client
  - [ ] 2.1 Contracts
    - `match.ts`: `MatchRoomView`, `name` and `order` on `MatchPlayerView`, `room` on `MatchView`, `maxPlayers` and `lobbyDurationMs` on `MatchRulesView`, `serverNow()` on `MatchSession`. Update every implementer and test double so the packages compile
    - _Requirements: 4.1, 4.3, 8.3_
  - [ ] 2.2 Net_Client
    - Deps `intent` and `name`; intent becomes `join` after the first accepted join; idempotent `start()`; server clock offset from this page's `lastJoinAt`; `viewOf` and `rulesView` additions
    - _Requirements: 2.1, 3.1, 4.3_

- [ ] 3. Server and smoke script
  - [ ] 3.1 Listen on `server.host` and print the LAN addresses at start
    - _Requirements: 7.1_
  - [ ] 3.2 Smoke script checks
    - Add the checks listed under Testing in design.md, with an injected clock the script moves past `startsAt`. Keep the existing checks passing (update them for the new join payload and `startsAt`). Run `npx pnpm match-smoke` and print pass or fail per check
    - _Requirements: 8.7_

- [ ] 4. Client screens
  - [ ] 4.1 Room code
    - Add `nanoid` 6.0.2 to `client-web`. `start/room-code.ts`: alphabet, `ROOM_CODE_PATTERN`, `normalizeRoomCode`, `newRoomCode`
    - _Requirements: 2.1, 1.5, 8.4_
  - [ ] 4.2 Start_Screen
    - `start/start-screen.ts` as in design.md: name field (remembered in `localStorage`), code field, Create, Join, Practice offline, inline messages, buttons disabled while busy
    - _Requirements: 1.1 to 1.6, 4.7_
  - [ ] 4.3 `joinRoom` and the new `main.ts` flow
    - `start/join-room.ts` (start, wait for joined, refused or 10 s timeout, retry create on `codeInUse` up to 5 times, close on failure). `main.ts`: the flow in design.md, `history.replaceState` to `?room=CODE`, direct join from `?room=` with a remembered name, default server `ws://${location.hostname}:port`
    - _Requirements: 1.7, 1.8, 2.1, 2.3, 3.1, 3.2, 3.3, 3.4, 7.3_
  - [ ] 4.4 Lobby_Screen
    - `hud/lobby-screen.ts`: code, copy button, list by `order` with host and you marked, count, countdown from `serverNow()`, "Loading the island…", Leave. Created in `main.ts` before `startGame`
    - _Requirements: 4.1, 4.2, 4.4, 4.6, 4.7_

- [ ] 5. Match_Mode and names
  - [ ] 5.1 Lobby phase in Match_Mode
    - `phaseOf`; locked controls and no poses in the lobby; spawn applied in the lobby and again at the start; hide the Lobby_Screen at the start; no lobby after a refresh during the match; `formsEnabled` stays false
    - _Requirements: 4.5, 5.4, 6.1, 6.2, 6.4, 8.6a_
  - [ ] 5.2 Display names over remote players
    - Optional `label` on `ActorFeed`; `ActorRegistry` and `createActorView` pass it on; `createNameplate` draws the label above the bar and shows it when the bar is hidden; `createRemoteActor` returns the player's name. NPC and local feed unchanged
    - _Requirements: 6.3_

- [ ] 6. LAN and documentation
  - [ ] 6.1 `vite.config.ts` `server.host: true`. README section "Lobby and rooms" (create, share the code, 60 s, refused cases) and "Play on your network" (Network address, firewall for ports 5173 and 8787, server restart clears rooms). Update the multiplayer manual test list
    - _Requirements: 7.2, 7.4_

- [ ] 7. Verification
  - [ ] 7.1 Browser check with two tabs (Playwright)
    - Start `npx pnpm dev` as a background process. Tab A: enter a name, Create, read the code. Tab B: enter a name and the code, Join. Check both lists show both names, the countdowns match within one second, both leave the lobby, spawn at different places, see each other move and see the name over the other player. After the start, a third tab with the code gets "The match has already started." Refresh tab B during the match and check it comes back without the lobby. Open `/` → Practice offline and check the NPC and T still work
    - A temporary `lobbyDurationMs` of 15000 is allowed for this check; restore 60000 afterwards
    - _Requirements: 8.6, 8.8_
  - [ ] 7.2 Final checkpoint
    - `npx pnpm build`, `npx pnpm lint`, `npx pnpm match-smoke`; `git status` shows no change under `assets/`, `../packages/`, `../modules/` or the transformation code. Report results and the known limits from design.md to the project owner
    - _Requirements: 8.5, 8.7_

## Notes

- The respawn after death stays as it is in this piece. Elimination and last-player-standing are the next piece; syncing the eagle form in a match is a separate piece after that.
- Tasks marked `*` are optional.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["0.1"] },
    { "id": 1, "tasks": ["1.1", "4.1"] },
    { "id": 2, "tasks": ["1.2"] },
    { "id": 3, "tasks": ["1.3", "2.1", "3.1"] },
    { "id": 4, "tasks": ["2.2", "4.2"] },
    { "id": 5, "tasks": ["3.2", "4.3", "5.2"] },
    { "id": 6, "tasks": ["4.4"] },
    { "id": 7, "tasks": ["5.1", "6.1"] },
    { "id": 8, "tasks": ["7.1"] },
    { "id": 9, "tasks": ["7.2"] }
  ]
}
```
