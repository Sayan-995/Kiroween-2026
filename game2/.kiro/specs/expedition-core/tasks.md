# Implementation Plan: Expedition Core

## Overview

Build the pure rules engine, place the zones on the existing terrain, and run the engine inside the existing client loop. Keep everything from `shooter-roam-terrain` working.

Conventions for all tasks:

- Follow the conventions of `.kiro/specs/shooter-roam-terrain/tasks.md` (pinned exact versions looked up with `pnpm view <name> version`, no module-level mutable state, no `cd` in shell commands, the dev server only as a background process).
- `@game2/expedition` imports only `@game2/contracts`, `pure-rand`, `@noble/hashes`, `zod` and the canonical JSON library. No DOM, Three.js, Rapier, `Date`, `performance` or `Math.random`.
- Every number in rule state and payloads is a safe integer.
- Property tests use `fast-check` with `vitest`, at least 100 runs, tagged `Feature: expedition-core, Property N: ...`.

## Tasks

- [ ] 1. Rename the game and set up the package
  - [ ] 1.1 Rename user-facing text
    - Change the page title, the HUD title and `game2/README.md` to "Astrolabe Island", a cooperative first-person expedition game. Remove "battle royale" from user-facing text. Link `docs/game-design.md` and `docs/expedition-roadmap.md` from the README
    - _Requirements: 1.1, 1.3_
  - [ ] 1.2 Create `packages/expedition`
    - `package.json`, `tsconfig.json`, `eslint.config.js`, `vitest.config.ts`, `src/index.ts`, `test/`. Copy the conventions of `packages/sim`
    - Pin `pure-rand` (the root already pins 8.4.2), `@noble/hashes` (2.4.0 as in `terrain-assets`), `zod` (4.6.7) and a canonical JSON (RFC 8785) library at their exact versions
    - Extend the ESLint config: `@game2/expedition` and every `packages/mod-*` package may import only `@game2/contracts` among workspace packages, and may not use `Date`, `performance`, `Math.random` or DOM globals
    - Add the package to `client-web` dependencies. Run `pnpm install`, `pnpm -r build`, `pnpm -r lint`
    - _Requirements: 1.4, 2.1, 2.2, 2.4, 2.5, 2.6_

- [ ] 2. Contracts for the expedition
  - [ ] 2.1 Add `packages/contracts/src/expedition/*` and export it
    - Ids, `RuleInt`, `Cm3`, `Mrad`, `PerMille`, `Command`, `Rejection`, `DomainEvent`, `TickRecord`, `LogHeader`, `LOG_FORMAT_VERSION`, `ExpeditionModule`, `ModuleContext`, `TickSystem`, `Observer`, `RuleRng`, `LogStore`, `LogReader`, `Zone`, `PointOfInterest`, `ZoneConfig`, `PoseSample`, `MatchConfig` as in design.md
    - Types only, plus a tiny `isRuleInt` guard
    - _Requirements: 2.3_

- [ ] 3. Engine building blocks
  - [ ] 3.1 Integer maths and pose conversion
    - `int-math.ts`: `cmFromMetres`, `mradFromRadians`, `distSq`, `pointInPolygon`, `clamp`, and `assertRuleInts(value, path)` that finds the first non-integer number in a nested payload
    - `poseFromPlayerState(member, state, frame)` in `contracts`-only terms (the client passes plain numbers)
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 8.3_
  - [ ] 3.2 Seeded RNG adapter
    - `rng.ts`: one pure-rand generator per module stream, seeded from `hash(seed, moduleId)` with `@noble/hashes`, integer draws in `[min, max]`, `serialise` and `restore` of the stream state
    - _Requirements: 9.1, 9.2, 9.3, 9.4_
  - [ ] 3.3 State hash
    - `state-hash.ts`: canonical JSON, then SHA-256 hex
    - _Requirements: 7.8_
  - [ ] 3.4 In-memory Log_Store
    - `log-memory.ts`: `append(header | record)`, `reader()` returning the header and an async iterator of Tick_Records
    - _Requirements: 7.1, 7.2, 7.3_
  - [ ] 3.5 Module registry
    - `registry.ts`: check unique ids, present dependencies, no cycles, unique event types and command types (prefixed by module id); topological order with ties broken by id. Errors name the modules
    - _Requirements: 10.1, 10.2, 10.3_
  - [ ]* 3.6 Property tests for the building blocks
    - **Property 4: Integer state** (the `assertRuleInts` part), **Property 6: Registry checks**, **Property 7: Polygon test**, **Property 8: Stream independence**
    - _Requirements: 4.2, 9.4, 10.2, 14.3, 14.4_

- [ ] 4. Engine, pipeline and replay
  - [ ] 4.1 Core module and engine factory
    - `core-module.ts`: core slice (tick, nextEntity, party, poses, zoneOf, rng), the `core/weapon-action` command, the `core/zone-entered`, `core/zone-left` and `core/tick-closed` events
    - `engine.ts`: validate Match_Config with zod (party size, unique ids, seed range), build the registry, write the header, expose `submit`, `tick`, `state`, `stateHash`
    - _Requirements: 3.1, 3.2, 3.3, 3.5, 10.5, 11.6, 12.2, 13.2_
  - [ ] 4.2 Tick pipeline
    - `pipeline.ts`: the tick order from design.md, the validation chain (core then owner), revalidation at tick start, systems by (order, id, name) with period and phase, the integer check before apply, observer rounds capped at 8, frozen state views, `core/tick-closed` when RNG or ids changed
    - Rejections are returned and never appended
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 8.1, 8.2, 8.4, 10.4_
  - [ ] 4.3 Replay and verify
    - `replay.ts`: `replay` applies reducers only; `verify` re-runs from header, poses and commands and reports the first differing tick. Both refuse unknown log versions, module version mismatches and a different Zone_Config hash
    - _Requirements: 7.4, 7.5, 7.6, 7.7_
  - [ ]* 4.4 Property and benchmark tests for the engine
    - **Property 1: Replay equality**, **Property 2: Verify equality**, **Property 3: Rejections are not logged**, **Property 4: Integer state**, **Property 5: Isolation**
    - Benchmark: 3,600 ticks, four members, no modules, report the average (target under 0.5 ms)
    - _Requirements: 13.1, 13.3, 14.1, 14.2_

- [ ] 5. Zones on the terrain
  - [ ] 5.1 Zone_Config schema and checks
    - `zone-config.ts`: zod schema (formatVersion 1, 3 to 64 corners, unique ids), no overlap between Zones, every point inside its Zone, `spawn` and `camp` in `shipwreck-cove`, SHA-256 of the file bytes
    - _Requirements: 11.1, 11.2, 11.4, 11.5_
  - [ ] 5.2 Zone chooser script
    - `game2/tools/choose-zones.ts` with a root script `zones:choose`, run the same way as the existing `spike` script. It reuses `readCollisionFile`, `createRapierWorldFactory` and `resolveSpawn` through the root package's dependencies, so `@game2/expedition` itself never imports them. Grid raycasts, walkable filter, candidate clusters, and a `--check <file>` mode that runs the checks and `resolveSpawn` for every point
    - Pick polygons for the six Zones as described in design.md, with `Haven_3` inside `cliff-settlement`. Write `config/expedition/zones.json`
    - Show the owner the candidates (a top-down image from the F6 overlay in task 6.3 or a printed table) and ask them to confirm before going on
    - _Requirements: 11.1, 11.2, 11.3_
  - [ ] 5.3 Replace `spawn.json` with the `spawn` point
    - The client reads the spawn from `zones.json`. Remove `config/spawn.json` and its prepare-tool copy step, and update the README
    - _Requirements: 11.7_
  - [ ]* 5.4 Real-terrain zone test
    - Load the real `zones.json` and Collision_File; every point resolves with `resolveSpawn` or is marked `elevated`
    - _Requirements: 14.5_

- [ ] 6. Client bridge
  - [ ] 6.1 Match bridge in the loop
    - `client-web/src/expedition/match-bridge.ts` as in design.md. Call it inside the existing Fixed_Step loop in `game.ts`, after `sim.step` and `weapon.step`. Submit weapon events as `core/weapon-action`. Seed from `crypto.getRandomValues` or `?seed=`
    - _Requirements: 3.4, 8.1, 12.1, 12.2_
  - [ ] 6.2 Presentation observers and expedition HUD
    - `presentation.ts` registry; `expedition-hud.ts` with match time and current zone name; rejection toast for 2 seconds; extra F3 lines (tick, State_Hash every 60 ticks, event count, last 10 event types)
    - _Requirements: 12.3, 12.4, 12.5, 12.7_
  - [ ] 6.3 Zone overlay on F6
    - `zone-overlay.ts`: line loops for the polygons draped at the ground height under each corner, and small markers for the points
    - _Requirements: 12.6_

- [ ] 7. Checkpoint
  - Run `pnpm -r build`, `pnpm -r lint` and `pnpm -r test`. Fix every failure. Ask the user if a question comes up

- [ ] 8. Browser check
  - Start the dev server as a background process. Check: no console errors; the title reads "Astrolabe Island"; the player spawns at the `shipwreck-cove` spawn point; walking into another Zone changes the HUD zone name; F6 shows the Zones; F3 shows the tick and State_Hash; firing still works. Record the result in this task's notes and in `game2/README.md`
  - _Requirements: 1.2, 12.4, 12.5, 12.6_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1"] },
    { "id": 2, "tasks": ["3.1", "3.2", "3.3", "3.4", "3.5", "5.1"] },
    { "id": 3, "tasks": ["3.6", "4.1", "5.2"] },
    { "id": 4, "tasks": ["4.2", "5.3"] },
    { "id": 5, "tasks": ["4.3", "5.4"] },
    { "id": 6, "tasks": ["4.4", "6.1"] },
    { "id": 7, "tasks": ["6.2", "6.3"] },
    { "id": 8, "tasks": ["7"] },
    { "id": 9, "tasks": ["8"] }
  ]
}
```
