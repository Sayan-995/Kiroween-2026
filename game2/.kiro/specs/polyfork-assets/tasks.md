# Implementation Plan: Polyfork Assets

## Overview

Pin, download and place Polyfork models on the island; bake prop collision; add movable colliders; draw and animate the models. `expedition-core` must be done first (it supplies `zones.json`).

Conventions: as in `.kiro/specs/expedition-core/tasks.md`. Also:

- Never ship Polyfork `.mjs` files. Only GLBs and collider JSON under CC BY 4.0.
- Never print `POLYFORK_API_KEY`. Never read or edit `.env` files from code other than through `process.env`.
- Never rescale an asset. Use another asset or a Proxy instead.
- Property tests are tagged `Feature: polyfork-assets, Property N: ...`.

## Tasks

- [ ] 1. Package and contracts
  - [ ] 1.1 Create `packages/polyfork-assets`
    - Same layout as `terrain-assets`. Dependencies: `@game2/contracts`, `zod`, `@noble/hashes`, `@gltf-transform/core`, `pure-rand` at the versions already pinned in the workspace
    - Git-ignore `.cache/` and `packages/client-web/public/assets/polyfork/` (the second is already covered by `public/assets/`)
    - Add the root scripts `assets:polyfork` and make `assets:prepare` run the terrain step and then this one
    - _Requirements: 2.8_
  - [ ] 1.2 Add the asset types and the PhysicsWorld additions to `contracts`
    - `assets.ts` and the `addStaticMesh`, `createMovableCollider`, `MovableCollider` and `ConvexHull` additions from design.md
    - _Requirements: 5.3, 6.1_

- [ ] 2. Lock and placement data
  - [ ] 2.1 Asset_Lock schema and first lock file
    - `src/asset-lock.ts` (zod). Write `config/polyfork-assets.json` from the design's asset table with empty hashes. Proxies for monkey, snake and Astrolabe with their reasons and search terms
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 3.1, 3.3_
  - [ ] 2.2 Placement_File schema and scatter expansion
    - `src/placements.ts` (zod), containment and Binding_Key checks against `zones.json`, deterministic scatter with `pure-rand`
    - _Requirements: 4.1, 4.4, 4.5, 4.6_
  - [ ]* 2.3 Property tests for placement data
    - **Property 2: Deterministic outputs** (scatter), **Property 3: Containment**
    - _Requirements: 10.2, 10.3_

- [ ] 3. Asset_Tool
  - [ ] 3.1 Download, cache and verify
    - `scripts/prepare.ts`: HTTPS only, 30 s timeout, 4 in parallel, 2 retries, cache in `.cache/polyfork`, hash and length check, copy only when every file passed, optional bearer header from `POLYFORK_API_KEY`
    - `--relock <logical>` prints old and new values and asks for confirmation on the terminal
    - Run `--relock` for every entry once, and check that each downloaded size and triangle count matches the catalogue
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7_
  - [ ] 3.2 Clip, rig and triangle checks
    - Read each GLB with `@gltf-transform/core`: animation names, rigged node names, triangle count. Fail when a character lacks `Idle`, `Walk` or `Run`. Print the placed-triangle total and fail above `maxPlacedTriangles`
    - Replace any character that fails with another Characters v2 model found with the Polyfork MCP server, and record the change in this task's notes
    - _Requirements: 3.2, 3.4, 3.5_
  - [ ] 3.3 Resolve placements
    - Read the terrain Collision_File, build a world with the Rapier factory, raycast every `ground` Placement, subtract `origin_y`, write `placements.resolved.json` next to the copied GLBs
    - _Requirements: 4.2, 4.3_
  - [ ] 3.4 Bake the Prop_Collision_File
    - Transform the hulls of `static` Placements (box fallback with a warning), triangulate each convex hull with `ConvexGeometry` from `three/addons` run in Node (add `three` at the workspace's pinned 0.187.0 as a dependency of the tool; do not hand-write a hull triangulator), and write `props.collision.json` and `.bin` with the existing Collision_File writer
    - _Requirements: 5.1, 5.2, 5.5_
  - [ ] 3.5 Credits
    - Generate `CREDITS.polyfork.md` and `public/assets/polyfork/credits.txt`; link it from `CREDITS.md`
    - _Requirements: 9.1, 9.3_
  - [ ]* 3.6 Tool tests
    - **Property 1: Lock integrity** with a local fake HTTP server; offline cache; deterministic resolved files (**Property 2**); **Property 4: Grounding**
    - _Requirements: 10.1, 10.2_

- [ ] 4. Physics additions
  - [ ] 4.1 Extra static mesh and Movable_Colliders in `physics-rapier`
    - `addStaticMesh` as a second fixed trimesh; `createMovableCollider` as a kinematic body with convex hull colliders; `setPose`, `setEnabled`, `dispose`; one `world.step()` per Fixed_Step before the character moves
    - _Requirements: 5.3, 6.1, 6.2, 6.4_
  - [ ]* 4.2 Headless tests on the real files
    - **Property 5: Solid props**: walking into `wreck.hull` is blocked; a closed door blocks and an open door lets the player through; the existing terrain integration tests still pass
    - _Requirements: 10.4_

- [ ] 5. Client
  - [ ] 5.1 Asset_View and Proxies
    - `asset-view.ts` (load once per Logical_Asset, instancing above 4 Placements, handles by Binding_Key) and `proxies.ts`. Load the Prop_Collision_File and call `addStaticMesh`. Fallback to the Proxy or a grey box with a HUD warning
    - _Requirements: 2.7, 5.3, 7.1, 7.2, 7.5_
  - [ ] 5.2 Animation
    - `character-animator.ts` (Idle, Walk, Run by speed with a cross-fade) and `gait-animator.ts` (rigged parts of boar and crocodile, using the gait data in the lock)
    - _Requirements: 8.1, 8.2, 8.3, 8.4_
  - [ ] 5.3 Movable sync, overlays and HUD
    - `movable-sync.ts` runs before each Player_Sim step. F4 draws prop collision in a second colour. F3 shows object, draw call and triangle counts. The credits panel shows the Polyfork lines
    - _Requirements: 5.4, 6.3, 7.4, 9.2_
  - [ ] 5.4 Tone mapping
    - Add the `toneMapping` client option, switch to `NeutralToneMapping`, take before and after screenshots of the terrain and of a placed model, and ask the owner to choose
    - _Requirements: 7.3_

- [ ] 6. First placements
  - [ ] 6.1 Dress the six Zones
    - Write `config/expedition/placements.json`: the wreck, longboat, driftwood, sea stacks and camp at `shipwreck-cove`; ahu, basin, reeds and cave mouth at `tidal-shrine`; tower, moai, petroglyph, broadleaf trees and ferns at `jungle-observatory`; walls, paving and tablet around `Haven_3` at `cliff-settlement`; navel stone, door and stair at `true-vault`; sarcophagus and chest at `decoy-vault`; palm and fern scatter on `island`
    - Give a Binding_Key to every object a later spec needs (doors, levers, clue stones, the altar, trap parts)
    - _Requirements: 3.1, 4.1, 4.5_

- [ ] 7. Checkpoint
  - Run `pnpm assets:prepare`, `pnpm -r build`, `pnpm -r lint` and `pnpm -r test`. Fix every failure. Ask the user if a question comes up

- [ ] 8. Browser check
  - Start the dev server as a background process. One screenshot per Zone; models stand on the ground (not floating, not sunk more than 0.1 m); characters idle; the boar and crocodile Proxies or models are visible where placed; F3 shows the counts; F4 shows prop collision; the credits panel lists the Polyfork models; frame rate on the development machine is recorded in the README
  - _Requirements: 7.4, 10.5_

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2"] },
    { "id": 1, "tasks": ["2.1", "2.2", "4.1"] },
    { "id": 2, "tasks": ["2.3", "3.1", "4.2"] },
    { "id": 3, "tasks": ["3.2", "3.3"] },
    { "id": 4, "tasks": ["3.4", "3.5", "6.1"] },
    { "id": 5, "tasks": ["3.6", "5.1"] },
    { "id": 6, "tasks": ["5.2", "5.3", "5.4"] },
    { "id": 7, "tasks": ["7"] },
    { "id": 8, "tasks": ["8"] }
  ]
}
```
