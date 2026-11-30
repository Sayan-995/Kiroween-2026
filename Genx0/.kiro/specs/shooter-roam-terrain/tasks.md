# Implementation Plan: Shooter Roam Terrain

## Overview

The shooter roams the unmodified terrain with W, A, S, D and Space and cannot pass through obstacles. The work goes bottom-up in a new pnpm workspace under `game2/`. First comes the scaffold. Then a spike proves that Rapier's character controller works on the real terrain and settles the unknowns (slope and step values, spawn point, build time). Then come the contracts, the collision-file tool, the pure simulation, the Rapier adapter, the input and loop code, and last the browser client and the browser check.

Conventions for all tasks:

- Code lives under `game2/packages/<name>/` as laid out in design.md. Never edit anything in `assets/`. The Prepare_Tool only reads it.
- Do not hand-write general-purpose primitives (glTF parsing, hashing, schema validation, physics, rendering). Use pinned libraries: `three`, `@types/three`, `@gltf-transform/core`, `@noble/hashes`, `zod`, `@dimforge/rapier3d-deterministic-compat`, `vite`, `vitest`, `fast-check`, `typescript`, `eslint`, `typescript-eslint`. Look up each current version with `pnpm view <name> version` and record it exactly, with no `^` or `~`. The sibling `game/` package already pins working versions of most of them and is a good starting point.
- `contracts` and `sim` import no Three.js, Rapier, `@gltf-transform/*` or DOM global. Only `physics-rapier` imports Rapier.
- Dependencies are injected. No module-level mutable state.
- No wall-clock time or unseeded randomness inside the simulation.
- Defaults for movement live only in `DEFAULT_MOVEMENT_CONFIG` (see the table in requirements.md). Do not copy numbers into other modules.
- The terrain is never rescaled or recentred. The shooter is scaled by 0.01 in the client only.
- Property tests use `fast-check` with `vitest`, at least 100 runs, with a comment tag `Feature: shooter-roam-terrain, Property N: ...`.
- Do not use `cd` in shell commands. Use the working-directory parameter instead.
- Do not start the dev server from a blocking shell call. Start it as a background process.

## Tasks

- [x] 1. Scaffold the workspace and pin dependencies
  - [x] 1.1 Create the pnpm workspace and the five packages with exact pinned dependency versions
    - Create `game2/package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`), `eslint.config.js`, `.gitignore` (node_modules, dist, `packages/client-web/public/assets`), and the packages `contracts`, `sim`, `terrain-assets`, `physics-rapier` and `client-web` with their `package.json`, `tsconfig.json`, `src/` and `test/` folders
    - Pin all versions exactly. Declare dependencies only as in design.md (`sim` and `contracts` get no Three.js, Rapier or glTF dependency)
    - Add ESLint rules that forbid top-level `let`, mutable module-scope collections, and imports that break the package direction rules (`sim`, `terrain-assets` and `physics-rapier` may import only `contracts`; only `physics-rapier` may import Rapier)
    - Add scripts `build`, `test` (single run with `--passWithNoTests`) and `lint` to every package and to the root
    - Declare no dependency on any SyncEngine package
    - Run `pnpm install`, `pnpm -r build` and `pnpm -r lint` and confirm they pass on the empty packages
    - _Requirements: 1.1, 1.2, 1.3, 1.5, 1.6, 1.7, 1.8, 1.9, 1.10_
  - [ ]* 1.2 Write smoke tests for the workspace configuration
    - Assert that every dependency version is exact, that no SyncEngine package is a dependency, that `contracts` and `sim` have no forbidden imports, and that `tsc --noEmit` passes in strict mode
    - _Requirements: 1.3, 1.6, 1.7, 1.9_

- [x] 2. Spike: Rapier character controller on the real terrain
  - [x] 2.1 Prove walking, slopes, steps, jumping and walls in a headless Node script
    - Write `game2/spike/rapier-terrain.ts` (run with `node --experimental-transform-types`). It reads `assets/terrain/scene.gltf` with `@gltf-transform/core`, bakes the five default node groups into world-space triangles, builds a `@dimforge/rapier3d-deterministic-compat` world with one trimesh collider, and drives a kinematic capsule controller with the algorithm in design.md
    - Measure and record: collider build time and memory for 86,875 triangles in Node; whether `ColliderDesc.trimesh` accepts the internal-edge fix flag in the pinned version; whether two separate Node processes give bit-identical state after 600 scripted steps
    - Find a good default Spawn_Point (open, walkable, not in a building or cliff, for example on a road) by casting rays down a coarse grid and checking the slope at the hit. Print the candidates
    - Test by script: standing still for 2 s stays grounded, walking into the `Haven_3` building (X 14 to 41, Z 18 to 38) is blocked, a scripted jump reaches the expected apex, walking off a high ledge ends grounded below, and a steep cliff face cannot be climbed
    - Tune `maxSlopeClimbAngleDeg`, `minSlopeSlideAngleDeg`, `maxStepHeight`, `minStepWidth` and `snapToGroundDistance` until the walking behaves well
    - List the node groups that `Plane_7`, `Rock_9`, `Tree1_171`, `Tree2_173` and `Trunk_174` cover by size and position, to support the decision that they are visual only
    - Write the chosen spawn to `game2/config/spawn.json`
    - Write the results, the chosen values and the chosen spawn to `game2/SPIKE-RAPIER.md`. If Rapier does not work on this terrain (for example it tunnels or jitters on the cliff mesh), stop and ask the project owner before going on
    - _Requirements: 3.7, 4.2, 4.3, 8.1, 8.3, 8.4, 8.5, 9.1, 14.2_

- [x] 3. Contracts
  - [x] 3.1 Define the types and ports in `packages/contracts`
    - Add `Vec3`, `InputFrame`, `PlayerState`, `MovementConfig`, `CollisionMesh`, `RayHit`, `CharacterBody`, `PhysicsWorld`, `PhysicsWorldFactory`, `InputSource`, `Clock`, `ByteSource` and a `Result` union with the shapes from design.md
    - Export only types and tiny pure helpers (for example `ok`, `err`). No runtime dependency
    - _Requirements: 1.5, 1.6, 4.1, 14.4, 14.5, 14.6_

- [x] 4. Terrain assets: Collision_File tool and reader
  - [x] 4.1 Implement node selection and baking in `packages/terrain-assets`
    - Select mesh nodes whose own name or an ancestor's name is in `include`. Read `POSITION` and `indices` for every triangle primitive, multiply by the node's world matrix, offset the indices and concatenate in document order
    - Fail with an error naming a missing include name, and fail on a non-triangle primitive. Fail when the triangle count is above `maxTriangles`. Write nothing on failure
    - Compute bounds from the baked positions
    - _Requirements: 3.1, 3.2, 3.3, 3.7_
  - [x] 4.2 Implement the Collision_File writer and reader (format version 1)
    - Write the manifest and the binary layout from design.md, hashing with `@noble/hashes` SHA-256. The output must be deterministic (fixed key order, fixed number formatting)
    - Implement `readCollisionFile(bytes: ByteSource, manifestName)`. Check `formatVersion`, byte length and both hashes, and return an error naming the failed field. Reject unknown versions. Keep it free of Node-only and DOM-only APIs
    - _Requirements: 3.4, 3.5, 3.6, 3.8, 3.9, 3.10_
  - [x] 4.3 Implement the Prepare_Tool script and config
    - Add `config/collision-set.json` with the five default included names and `maxTriangles` 500000
    - Add `scripts/prepare.ts`: copy `assets/terrain/*` and the shooter GLB (with its textures) to `packages/client-web/public/assets/`, run the builder, write `terrain.collision.json` and `.bin` next to the copies, and verify that the copied glTF hash equals the hash of the source. Do not modify anything under `assets/`
    - Run it and check that the manifest reports 86,875 triangles and bounds X and Z within 0.1 m of -200 and 200 and Y within 0.1 m of -17.9 and 39
    - Add a root script `assets:prepare`
    - _Requirements: 2.2, 2.4, 3.2, 3.4, 3.7_
  - [ ]* 4.4 Write property tests for the Collision_File
    - **Property 12: Collision_File round trip and determinism** (random small glTF documents built in memory with `@gltf-transform/core`; two builds equal; read equals written; flipped byte, truncated length and wrong version are rejected with the field name)
    - **Property 13: Collision selection** (random node trees and include lists; membership iff self or ancestor is included; triangle sum; missing name fails with no output)
    - _Requirements: 3.1, 3.3, 3.4, 3.5, 3.6, 3.8, 3.10_

- [x] 5. Simulation: config, accumulator, Player_Sim
  - [x] 5.1 Implement `validateMovementConfig` and `DEFAULT_MOVEMENT_CONFIG` in `packages/sim`
    - Use `zod`. Apply the defaults from the table in requirements.md, with the values tuned in task 2 where it changed them. Define allowed ranges (for example `moveSpeed` > 0, `fixedStepHz` between 10 and 240, angles between 0 and 89)
    - Return errors that name the key. Make the config serialisable to JSON and back without change
    - _Requirements: 5.7, 5.8_
  - [x] 5.2 Implement the Step_Accumulator
    - `createStepAccumulator(stepSeconds, maxStepsPerFrame)` with `advance(frameSeconds)` returning `{ steps, alpha }`. Carry the remainder, cap the steps and discard the excess time. Reject negative or non-finite frame times with an error
    - _Requirements: 5.2, 5.3, 5.4_
  - [x] 5.3 Implement `resolveSpawn`
    - Cast a ray straight down from above the bounds at the Spawn_Point, add the 0.05 m clearance, check the capsule overlap, and return a `Result` with a clear error for a miss or an overlap
    - _Requirements: 9.2, 9.3_
  - [x] 5.4 Implement `createPlayerSim` with the step algorithm
    - Follow design.md: wish direction from `yaw` and axes, normalisation, acceleration toward the target velocity, jump on grounded plus request, gravity with terminal speed, snap-to-ground only while `vy <= 0`, velocity replaced by the accepted translation, head-bump zeroing, respawn on the Kill_Height or horizontal bounds
    - Return a new frozen `Player_State` every step. Use no `Date.now`, `performance.now` or `Math.random`
    - _Requirements: 5.1, 6.1, 6.2, 6.4, 6.5, 6.6, 7.1, 7.2, 7.4, 7.6, 7.7, 7.8, 9.5, 9.6, 14.5_
  - [ ]* 5.5 Write tests for the simulation against a fake flat-ground Physics_World
    - **Property 3: Speed bound and direction**
    - **Property 4: Acceleration bound**
    - **Property 5: Jump only from the ground**
    - **Property 6: Fall speed limit**
    - **Property 9: Out-of-bounds recovery**
    - **Property 10: Step accumulator**
    - **Property 14: Movement_Config validation**
    - _Requirements: 5.2, 5.3, 5.4, 5.7, 5.8, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.8, 7.1, 7.2, 7.4, 7.5, 9.5, 9.6_

- [x] 6. Rapier adapter
  - [x] 6.1 Implement `createRapierWorldFactory` in `packages/physics-rapier`
    - Validate the Collision_Mesh (non-empty, finite). Initialise Rapier once per factory instance (cache the promise inside the factory, not at module scope). Build the world with zero gravity, one fixed trimesh collider (with the internal-edge fix flag if the spike showed it works), and one `world.step()`
    - Implement `raycast` (nearest hit with normal), `overlapsCapsule` and `dispose` (later use throws a clear error)
    - _Requirements: 1.5, 4.1, 4.2, 4.3, 4.6, 4.7, 4.8_
  - [x] 6.2 Implement `createCharacter` with the kinematic character controller
    - Capsule from the config, feet-based position, `setUp`, slope angles, autostep, snap-to-ground that can be turned off per move, a 0.01 m offset, and `teleport`
    - Return the accepted translation and the grounded flag from `move`
    - _Requirements: 4.4, 4.5, 7.8, 8.2, 8.3, 8.4, 8.5_
  - [ ]* 6.3 Write integration tests on the real Collision_File (Node)
    - Run the Prepare_Tool in test setup. Spawn grounded and stay put for 2 s (Requirement 9.4). Walk into the `Haven_3` building from several sides and assert that the character does not enter it (Requirement 8.8). A steep slope is not climbed and is slid down. A flat-ground jump reaches `jumpHeight` within 5 percent. Falling below the Kill_Height respawns
    - **Property 7: No penetration** (random input sequences of at least 600 steps, capsule shrunk by 0.02 m, `overlapsCapsule` false after every step)
    - **Property 8: No crossing** (segment between consecutive capsule centres does not hit a triangle)
    - _Requirements: 7.5, 8.1, 8.2, 8.3, 8.6, 8.7, 8.8, 9.4, 9.5, 16.1_
  - [ ]* 6.4 Write determinism and isolation tests
    - **Property 1: Replay determinism** (two instances in one process, and two child Node processes comparing a hash of the state sequence)
    - **Property 2: Instance isolation** (at least 8 instances stepped in an interleaved order equal the same instances stepped alone)
    - _Requirements: 4.7, 5.1, 14.2, 14.3_

- [x] 7. Browser input and loop
  - [x] 7.1 Implement `createKeyboardInput` in `packages/client-web`
    - Use `KeyboardEvent.code` (`KeyW`, `KeyA`, `KeyS`, `KeyD`, `Space`), held state per key, ignore auto-repeat, a pending jump latch cleared on read, `preventDefault` for the five keys while the canvas has focus, and clearing of all keys and the latch on window blur and on the page becoming hidden
    - `sample(yaw)` returns an `Input_Frame` with opposite keys cancelling. Provide `attach` and `dispose`, and leave no listeners after `dispose`. Keep state in a closure
    - _Requirements: 6.3, 6.7, 7.3, 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7, 14.4_
  - [ ]* 7.2 Write tests for the keyboard input with synthetic events
    - **Property 11: Input latching and clearing**
    - _Requirements: 6.3, 7.3, 12.2, 12.3, 12.4, 12.6_

- [x] 8. Browser client
  - [x] 8.1 Create the Vite app and load the terrain
    - Add `index.html`, `src/main.ts`, a canvas, a Three.js scene with a light and a sky colour, and `createTerrainView` that loads `assets/scene.gltf` with the Three.js glTF loader and adds it without changing any transform
    - On a load failure, show the file name and stop (Requirement 2.5)
    - _Requirements: 2.1, 2.3, 2.5_
  - [x] 8.2 Create the shooter view
    - Load the Shooter_Asset, apply the scale from the client options (default 0.01), place the lowest bind-pose point at the feet, apply the yaw and the yaw offset, and measure and warn if the height is not 1.76 m within 0.15 m
    - Add the `Animation_Map` and the animation mixer. All states map to `sto_aim_shooting_loop1`, with the fallbacks from Requirement 10.6. On a load failure, show a capsule mesh and put the error on the HUD
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 10.8_
  - [x] 8.3 Create the camera rig with mouse look
    - Pointer lock on canvas click, yaw and pitch from mouse movement times the sensitivity, pitch limits of -20 and 60 degrees, orbit around the pivot at the given distance, ray pull-in through `Physics_World.raycast` (0.2 m in front of the hit, at least 0.5 m from the pivot), and the "Click the game to look around" message when the lock is unavailable
    - _Requirements: 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.8_
  - [x] 8.4 Wire the game loop
    - In `startGame`: read the Collision_File through an HTTP `ByteSource`, create the Rapier world and the Player_Sim, resolve the spawn, and create the Step_Accumulator, Keyboard_Input and Camera_Rig
    - Each animation frame: advance the accumulator, run the steps with `Keyboard_Input.sample(camera.yaw)`, interpolate the position by `alpha`, update the views and the camera, render. Stop stepping while the tab is hidden and reset the timer when it is visible again
    - Show a clear startup error if the spawn cannot be resolved
    - _Requirements: 5.5, 5.6, 9.2, 9.3, 11.7, 14.5, 14.6_
  - [x] 8.5 Create the HUD, the collision overlay and the credits panel
    - HUD with the values from Requirement 13.1 (F3 toggles it), the wireframe overlay built from the Collision_Mesh arrays (F4 toggles it), and a credits panel that shows the terrain credit text copied word for word from `assets/terrain/license.txt` (read at prepare time into a generated text file, not retyped)
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 15.1_
  - [x] 8.6 Write `CREDITS.md` and `README.md`
    - `CREDITS.md`: the terrain credit text and a shooter model section marked "unknown, to be filled in before the game is shared". `README.md`: how to run `assets:prepare`, the dev server and the tests, the controls (W, A, S, D, Space, mouse, F3, F4) and the assumption that terrain units are metres
    - Ask the project owner for the shooter model's author, source and license
    - _Requirements: 15.2, 15.3_

- [x] 9. Checkpoint: build, lint and tests
  - Run `pnpm -r build`, `pnpm -r lint` and `pnpm -r test`. Fix every failure. Ask the user if a question comes up

- [x] 10. Browser verification
  - [x] 10.1 Run the browser smoke procedure
    - Start the Vite dev server as a background process. Use the Playwright MCP server if it is configured (otherwise ask the user to check by hand) to: open the page, wait for the load, read the console (no errors), take a screenshot (terrain and character visible), hold W for 2 s and check that the HUD position changed, press Space and check that the HUD Y value rises, then press F4 and take a second screenshot of the collision overlay
    - Compare the overlay with the visual terrain by eye. If `Plane_7` or the tree nodes look like solid obstacles, or a solid building is missing from the overlay, change `config/collision-set.json` and rerun `assets:prepare`
    - Tune `modelYawOffset` so the character faces away from the camera, and note the final value
    - Record the result in the notes of this task and in `game2/README.md`
    - _Requirements: 2.3, 8.7, 10.4, 13.3, 16.2, 16.3, 16.4_

- [x] 11. Final checkpoint
  - Run all tests again, check that `assets/terrain` is unchanged (`git status` shows no change in that folder, and the hash in the manifest equals the hash of the source), and report to the user

## Notes

- The terrain is used as it is. Only the character is scaled (0.01), and only in the client.
- If task 2 shows that Rapier does not work on the terrain, the Physics_World port lets another adapter (for example one based on a bounding-volume-hierarchy library) replace it. Ask the project owner before changing the plan.
- Each property test carries the tag `Feature: shooter-roam-terrain, Property N: ...`.
- Optional tasks (marked with `*`) are the test tasks. They are how Properties 1 to 14 are checked, so run them before the final checkpoint unless you decide to skip them.
- Wave check: every leaf task is in exactly one wave, and no two tasks in a wave edit the same file.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1"] },
    { "id": 2, "tasks": ["4.1", "5.1", "5.2", "6.1"] },
    { "id": 3, "tasks": ["4.2", "5.3", "6.2", "7.1"] },
    { "id": 4, "tasks": ["4.3", "5.4", "7.2"] },
    { "id": 5, "tasks": ["4.4", "5.5", "6.3", "6.4", "8.1"] },
    { "id": 6, "tasks": ["8.2", "8.3"] },
    { "id": 7, "tasks": ["8.4"] },
    { "id": 8, "tasks": ["8.5", "8.6"] },
    { "id": 9, "tasks": ["9"] },
    { "id": 10, "tasks": ["10.1"] },
    { "id": 11, "tasks": ["11"] }
  ]
}
```
