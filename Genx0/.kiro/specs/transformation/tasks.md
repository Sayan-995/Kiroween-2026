# Implementation Plan: Transformation (soldier and eagle)

## Overview

The player changes between the soldier and the eagle with one key. The eagle walks, takes off, flies, dives (left click, 10 s cooldown), and lands, in third person, using the animations of `game2/creatures`. Health is shared. Only Offline_Mode is in scope. The work goes in this order: configuration and assets, contracts and small sim changes, the simulation of forms and flight, the dive, the view (bodies, local body, effect), cameras and the game loop, the HUD, and a run in a real browser.

Conventions for all tasks:

- Code lives under `game2/` as laid out in design.md. Never edit anything in `assets/`, `creatures` poses beyond what a task says, or any SyncEngine package. Do not touch `match-app`, `net-client` or `match-server`.
- No new third-party dependency is expected. If one is needed, use an exact pinned version (look it up with `pnpm view <name> version`).
- Simulation code (`sim`, `contracts`) uses no wall-clock time, no unseeded randomness and no DOM. Time is counted in Fixed_Steps. State lives in closures or injected objects; no module-level mutable state (the shared ESLint base config enforces this).
- Dependencies point inward: only `client-web` imports `three` and `@game2/creatures`.
- Names of design patterns appear in docs only, never in code comments.
- Tests are few and optional (marked `*`). Verification is a manual list plus a run in a real browser with Playwright.
- After editing `packages/contracts` or `packages/sim`, run `pnpm --filter @game2/contracts --filter @game2/sim build` so the client sees the change. Run `pnpm build` and `pnpm lint` for each changed package before a checkpoint.
- Do not use `cd` in shell commands; use the working-directory parameter. Start dev servers as background processes. Do not commit or push unless the project owner asks.
- Playwright notes: headless rendering is slow, so hold keys for 10 s or more; screenshots can be one frame old, and the first screenshot after a navigation can be blank (take a second one); if the frame rate falls to about 1, close the browser and reopen it. To bring the NPC close for tests, temporarily edit `engageMin` and `engageMax` in `config/npc.json` and restore them afterwards (write files with `WriteAllText`, not `Set-Content`, to avoid a BOM).

## Tasks

- [x] 1. Configuration, assets and the eagle package
  - [x] 1.1 Add `config/forms.json` and its schema
    - Create `config/forms.json` with the `transform` section and the `eagle` entry from design.md (values from the Defaults table of requirements.md)
    - In `sim/src/forms/form-spec.ts` add the `FormSpec` types and `resolveFormsConfig(raw)`: a strict zod schema that returns a `Result` with a list of bad keys, like `resolveNpcConfig`. The ground movement of a form is built with `resolveMovementConfig(overrides)`
    - Export the soldier's built-in Form_Spec (from `DEFAULT_MOVEMENT_CONFIG` and `DEFAULT_ACTOR_HITBOX`) so the game works without the file
    - _Requirements: 1.1, 1.3, 14.3_
  - [x] 1.2 Eagle assets in the normal asset flow
    - Add an animals step to `packages/terrain-assets/scripts/prepare.ts`: read the `asset` sections of `config/forms.json` with a small zod schema, check that the glTF, its `.bin`, its textures and the license exist, replace `public/assets/animals/<name>`, copy the files, and print the result. Fail with the missing path before writing anything
    - Add `!/assets/animals/` to the root `.gitignore` (do not stage or commit)
    - Check that `CREDITS.md` has the eagle entry (it does) and that the Credits panel shows the copied license
    - Run `pnpm assets:prepare` and confirm the files are in `public/assets/animals/Eagle`
    - _Requirements: 16.1, 16.2, 16.3_
  - [x] 1.3 Small changes in `creatures`
    - Add `EagleAnimator.setState(state)`: forces a state with the cross-fade of that state, from any current state, and works for one-shot clips
    - Add the package to `client-web`'s dependencies (`"@game2/creatures": "workspace:*"`), then `pnpm install`
    - _Requirements: 10.2, 15.2_

- [x] 2. Contracts and small simulation changes
  - [x] 2.1 Contracts
    - Add `contracts/src/form.ts` (`FormId`, `SOLDIER_FORM`), the `form` and `motion` fields of `ActorSnapshot`, the `transformed` event, and `pitch` and `transform` in `InputFrame`. Export them from `index.ts`
    - Update every place that builds a snapshot or an input frame so the packages compile: the NPC actor (`form: 'soldier'`, `motion: ''`, idle frame with `pitch: 0, transform: false`), `remote-actor.ts`, `game.ts` (the neutral frame), `player-input.ts` (see 7.1), and any test doubles
    - _Requirements: 11.4, 14.2_
  - [x] 2.2 Sim additions
    - `PlayerSim.placeAt(state)`: teleports the body and sets the state without counting a respawn
    - `HitTarget.hitbox?`; `findActorHit` uses it when present
    - `NpcActorDeps.target` returns an `NpcTarget` (`position`, `aimHeight`, `height`, `hitbox`); the NPC uses them for its aim point and for the volumes it tests its bullets against. Update `npc-factory.ts` and `offline-mode.ts` callers so the soldier's values equal today's constants and the NPC behaves as before
    - _Requirements: 12.1, 12.3_
  - [x] 2.3 Checkpoint
    - Build and lint `contracts`, `sim` and `client-web`. Start the game in Offline_Mode and confirm that nothing changed: walking, shooting and the NPC behave as before
    - _Requirements: 15.3_

- [x] 3. Forms in the simulation
  - [x] 3.1 Registry and Formed_Player_Sim
    - `form-registry.ts`: `createFormRegistry(config)` with `ids`, `has`, `spec`, `next`, `hitboxFor`, and the factory tables for Locomotions (`walker`, `flier`) and abilities (`dive`)
    - `walker.ts`: wraps `createPlayerSim`; the soldier's facing is the aim, the eagle's facing turns toward its horizontal velocity at up to 540 degrees per second
    - `formed-player-sim.ts`: implements `PlayerSim`, owns one Locomotion per form (the physics body of a form is created on first use), the lock, `transform()` with the `overlapsCapsule` check for the soldier, the cooldown tick, and the outputs listed in design.md (`form`, `motion`, `facing`, `transforming`, `cooldowns`, `diveActive`, `diveDirection`)
    - `enabledForms` option so that a mode can turn forms off
    - Export everything from `sim/src/index.ts`
    - _Requirements: 1.2, 1.3, 1.4, 1.5, 2.1, 2.2, 2.3, 2.5, 2.8, 2.9, 4.1, 4.2, 4.3, 4.4, 14.1_
  - [ ]* 3.2 Unit tests for transform and the schema
    - A table test for `transform()`: ok both ways, `locked`, `no-room`, `disabled`, position and heading kept, velocity zero
    - A test for `resolveFormsConfig` with a valid file and with bad keys
    - _Requirements: 1.1, 2.1, 2.5_

- [x] 4. Eagle flight
  - [x] 4.1 The flier Locomotion
    - `flier.ts` with the phases of design.md: ground (walker, `jump` removed from its frame), `takeoff` (scripted, with collisions), `flap` (WASD movement relative to the camera, hover when no key is held; flapping is automatic and has no key) and `glide` (Shift held: forward momentum steered by the aim, sinking), and `land` (two entries: descending below `landStartHeight`, or a ground touch; no key)
    - One downward `raycast` per step for the height above ground; ceiling and soft bounds as in design.md; flight `move` calls use `snapToGround: false`
    - The Motion_Phase is exposed by the Formed_Player_Sim; a change of form in the air hands the state to the soldier with zero velocity
    - Add the `flight` numbers to the Form_Spec schema and to `forms.json`
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 7.1, 7.2, 7.3, 7.4, 7.5, 2.4_
  - [ ]* 4.2 Unit tests for the flier
    - A small table of (state, input) to state: takeoff length and exit speed, WASD directions while flapping, hover with no key, Shift switching to glide without a jump in speed or direction, glide sink and boost/brake, soft bounds, landing conditions (descending and low lands, level low flight does not). Use a fake `PhysicsWorld` (flat ground)
    - _Requirements: 5.2, 6.3, 6.6, 7.1_

- [x] 5. Dive attack
  - [x] 5.1 Dive ability in the simulation
    - `dive-ability.ts`: start conditions (air mode, cooldown 0, not already diving, height >= `minHeightAboveGround`), the dive step (acceleration, limited turn, direction bent to at least 15 degrees down), end conditions (max ticks, 1 m above ground, terrain block, `endDive`), the pull-out into `flap` at 60 percent speed, the cooldown in ticks that keeps running through a Transformation
    - Add the `dive` numbers to the schema and to `forms.json`
    - _Requirements: 8.1, 8.2, 8.5, 8.6, 8.7, 8.9, 2.6_
  - [x] 5.2 Client-side hit sweep
    - `client-web/src/forms/dive-attack.ts`: each Fixed_Step while `sim.diveActive`, test the path with `findActorHit` against the snapshots without the local id and with per-form hitboxes; on a hit report `damage` with part `body`, flash the hit marker when accepted, and call `sim.endDive('hit')`
    - _Requirements: 8.3, 8.4, 12.2, 12.4, 12.5_
  - [ ]* 5.3 Unit tests for the dive
    - Cooldown counting, refused starts, and the end reasons
    - _Requirements: 8.1, 8.5, 8.6_
  - [x] 5.4 Checkpoint
    - Build and lint the changed packages. Use a temporary debug hook (removed before the end) to put the sim in the eagle form and check in the browser console that the numbers move as expected: takeoff gains height, glide sinks, a dive reaches 30 m/s and ends
    - _Requirements: 15.3_

- [x] 6. View: bodies, the local player and the effect
  - [x] 6.1 Actor_Body split
    - Add `actor-body.ts` (the port) and move the soldier code of `createActorView` into `soldier-body.ts` without a change of behavior. Turn `createActorView` into the shell: interpolation, heading, name plate, one body per used form, the swap, the `transformed` event handling
    - `ActorRegistry` takes a map of body factories; the NPC and remote feeds only ever use the soldier entry. Choose hit volumes per snapshot form in the registry's `snapshots()` consumers through `registry.hitboxFor`
    - _Requirements: 1.2, 13.5, 13.6, 12.2_
  - [x] 6.2 Eagle body
    - A cached glTF loader (one parse per page, `SkeletonUtils.clone` per body), `eagle-body.ts` with the animator, the table from Motion_Phase to `EagleState`, `request` then `setState`, pitch and bank on a pivot, scale from `modelHeightMeters`
    - Call `makeEagleOpaque(clone)` from `@game2/creatures` on every eagle clone: the exported material is alpha-blended, which makes the bird look see-through
    - Measure `modelHeightMeters` and `pivotHeightMeters` once in the creatures viewer and put them in `forms.json`
    - On a load error show a HUD warning and remove the eagle from the enabled forms
    - _Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 16.4_
  - [x] 6.3 Local_Player_Feed and the effect
    - `local-player-feed.ts` as described in design.md, registered in `offline-mode.ts`; no name plate or health bar; `hidden` in first-person views; the `transformed` event
    - `transform-effect.ts`: one pooled `Points` burst and the scale blend, driven by `effectSeconds`
    - _Requirements: 13.1, 13.2, 13.3, 13.4, 13.5, 2.7_

- [x] 7. Input, cameras and the game loop
  - [x] 7.1 Input and loop
    - `player-input.ts`: `KeyT` latch; `sample(yaw, pitch)` fills `pitch` and `transform`
    - `game.ts`: create the Formed_Player_Sim in place of the plain `PlayerSim` (with `enabledForms` from `mode.formsEnabled`); the loop order from design.md; the weapon only steps when the form can fire; `fireShot` filters the local id; `controlsLocked` also while `sim.transforming`
    - `GameMode`: `formsEnabled` and `onTransformResult`; `offline-mode` true, `match-mode` false
    - The aim direction for the eagle: ray from the camera through the screen centre with a 150 m range, then the unit vector from the eagle's centre; its pitch goes into the input frame
    - _Requirements: 11.1, 11.4, 11.6, 14.1, 9.6, 2.3, 12.4_
  - [x] 7.2 Chase camera and the blend
    - `chase-camera.ts` (position behind and above, terrain pull-in with `world.raycast`, easing), `view-blend.ts` (0.5 s blend of position and field of view when the view type changes), the field-of-view widening in a dive, the viewmodel hidden in the chase view, the crosshair kept
    - _Requirements: 9.1, 9.2, 9.3, 9.4, 9.5, 9.7_
  - [x] 7.3 Checkpoint
    - In the browser: T makes an eagle appear in third person; the soldier returns on the next T; WASD moves the eagle and it flaps by itself; Shift glides; Space takes off; the NPC still shoots. Build and lint
    - _Requirements: 2.1, 4.1, 5.1, 9.1_

- [x] 8. HUD and messages
  - [x] 8.1 Dive indicator and form-dependent HUD
    - `dive-indicator.ts`; `hud.setAmmoVisible`; the key hint text per form; `hud.showNotice(text, seconds)` for "No room to change back here"
    - _Requirements: 8.8, 11.2, 11.3, 11.5, 2.5_

- [x] 9. Verification and documentation
  - [x] 9.1 Run it in a real browser
    - With Playwright (see the conventions): both transformations, the effect, a takeoff, flapping while moving and hovering, WASD in the air, gliding with Shift and back, banking, a dive that hits the NPC and lowers its health, the cooldown indicator counting 10 s, a landing, a change of form in the air, a refused change back in a narrow place (or note why it could not be tested), the NPC aiming at the flying eagle, and the shadows of the eagle. Save the screenshots under `shots/` (ignored by git)
    - Compare the frame time in the same place as the soldier and as the eagle
    - Tune the first-guess numbers (height, hitbox, turn rate, camera distance, dive reach) and record the final values in `forms.json`
    - _Requirements: 15.4, 15.5, 4.3, 7.1, 8.4_
  - [x] 9.2 Documentation and cleanup
    - Add a "Transformation" section to `game2/README.md` (keys, forms, how to add a form, where the numbers are). Add the new package notes to `creatures/README.md` for `setState`. Remove temporary debug hooks and any temporary edits to `config/npc.json`
    - Run `pnpm build` and `pnpm lint` for the whole workspace
    - _Requirements: 1.4, 15.3_
