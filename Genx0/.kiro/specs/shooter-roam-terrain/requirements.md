# Requirements Document

## Introduction

This is the first feature of `game2`, a 3D third-person battle royale shooter. It delivers one thing: the shooter character spawns on the terrain and roams it. The player moves with W, A, S and D and jumps with Space. The character cannot pass through cliffs, buildings or the ground.

The old `game/` package and its `showdown-arena-environment` specs do not apply to `game2`. The terrain is used exactly as it is in `assets/terrain`. It is not rescaled, recentred or edited.

Everything is built as small packages in a new pnpm workspace under `game2/`:

- A pure, headless movement simulation (`Player_Sim`) that turns one `Input_Frame` per fixed step into a new `Player_State`. It has no DOM, no Three.js and no physics library import, so a server can run the same code later.
- A `Physics_World` port with one adapter built on Rapier. The adapter handles collision against the terrain.
- A build-time tool that derives a `Collision_Mesh` from the unmodified terrain glTF.
- A browser client (Vite and Three.js) that renders the terrain and the shooter, reads the keyboard and mouse, and drives the simulation at a fixed step.

Assets inspected in `c:\Users\Sayan\OneDrive\Desktop\Kiroween-2026\assets`:

- `terrain/scene.gltf` plus `scene.bin` and `textures/` (9 PNG files). "Tabletop Terrain" by fangzhangmnm, CC-BY-4.0, from Sketchfab. World extent as authored, with node transforms applied: X and Z from -200 to 200, Y from -17.9 to 39. The scene has 19 meshes, 12 materials and no animations. It uses the `KHR_materials_specular` extension. The mesh nodes are grouped under these named parents:
  - `Terrain_1` (the ground surface, 13,106 triangles)
  - `Cliffs_2` (36,852 triangles)
  - `Haven_3` (a building cluster near X 14 to 41, Z 18 to 38, about 35,979 triangles)
  - `Roads_5` (928 triangles)
  - `TerrainBase_6` (a closed base slab under the map, 10 triangles)
  - `Plane_7` (the scattered trees: `Object_16` and `Object_18` are leaves, `Object_17` and `Object_19` are bark, which means trunks and logs; they span almost the whole map between Y 5 and 26)
  - `Rock_9`, `Tree1_171`, `Tree2_173` and `Trunk_174` (single models near the origin, mostly below the ground surface, so they look like unplaced source models)
- `shooter/source/Stormtrooper shooting 1.glb` plus 6 extracted JPEG textures in `shooter/textures/`. The model has 126 nodes, 3 skinned meshes (95, 33 and 1 joints), one blaster mesh and a single animation named `sto_aim_shooting_loop1` of about 12 seconds. Its mesh coordinates are in centimetres: the body is about 176 units tall, so the model needs a scale of 0.01 to be 1.76 m. There is no idle, run or jump animation and no license file.

The world unit is the metre. The terrain's units are read as metres, so the map is 400 m by 400 m. This is an assumption (see the Open Points in design.md).

Out of scope: weapons and shooting, enemies and other players, networking and SyncEngine integration, the shrinking zone, loot, a game menu, sound, locomotion animations (no assets exist for them), and any change to the terrain files.

## Glossary

- **Game2_Workspace**: The pnpm workspace under `game2/` that holds the packages of this feature.
- **Terrain_Asset**: The files in `assets/terrain` (`scene.gltf`, `scene.bin`, `textures/`, `license.txt`). They are read-only inputs.
- **Shooter_Asset**: The file `assets/shooter/source/Stormtrooper shooting 1.glb` and its textures.
- **Collision_Set**: The list of named terrain node groups whose meshes block movement. The default is `Terrain_1`, `Cliffs_2`, `Haven_3`, `Roads_5`, `TerrainBase_6` and the two tree-trunk meshes `Object_17` and `Object_19`. The default exclusions are the foliage meshes of `Plane_7` (`Object_16`, `Object_18`) and the unplaced source models `Rock_9`, `Tree1_171`, `Tree2_173` and `Trunk_174`.
- **Collision_Mesh**: The triangle soup in world space (float positions and integer indices) derived from the Collision_Set, plus its bounds. It is derived data and can be rebuilt at any time.
- **Collision_File**: The versioned on-disk form of the Collision_Mesh: a JSON manifest and a binary file (format version 1).
- **Prepare_Tool**: The build-time script that copies the assets for the client and writes the Collision_File.
- **Physics_World**: The port (in `contracts`) that owns the static collision geometry and offers character movement, raycast and overlap queries.
- **Rapier_Adapter**: The only module that imports the Rapier library. It implements Physics_World.
- **Character_Body**: The capsule that represents the player in the Physics_World.
- **Input_Frame**: The data for one simulation step: `moveX` (-1, 0 or 1), `moveZ` (-1, 0 or 1), `jump` (boolean) and `yaw` (radians).
- **Player_State**: The data produced by a step: tick number, position (at the feet), velocity, grounded flag and respawn count.
- **Player_Sim**: The pure component that computes the next Player_State from the current one, an Input_Frame, the Movement_Config and a Physics_World.
- **Movement_Config**: The typed, validated, JSON-serialisable settings for movement (defaults in the table below).
- **Fixed_Step**: The simulation time slice, 1 / `fixedStepHz` seconds (default 1/60 s).
- **Step_Accumulator**: The pure component that turns variable frame times into a whole number of Fixed_Steps.
- **Spawn_Point**: The horizontal position (X, Z) where the player starts and respawns. Y comes from a downward raycast.
- **Kill_Height**: The Y value below which the player is respawned. It is the lowest Y of the Collision_Mesh minus `killMargin`.
- **Input_Source**: The port that returns one Input_Frame per Fixed_Step.
- **Keyboard_Input**: The browser adapter of Input_Source. It reads W, A, S, D and Space.
- **Camera_Rig**: The third-person camera with mouse look.
- **Animation_Map**: The mapping from a character state (`idle`, `moving`, `airborne`) to an animation clip name.
- **HUD**: The debug overlay in the browser.
- **Client**: The Vite and Three.js browser app.

### Movement_Config defaults

These values are starting points and live only in the Movement_Config defaults. No other module hard-codes them. Task 2 (the spike) may adjust the slope and step values after testing on the real terrain.

| Key | Default | Meaning |
|---|---|---|
| `fixedStepHz` | 60 | Simulation steps per second |
| `moveSpeed` | 6 m/s | Top horizontal speed |
| `groundAcceleration` | 50 m/s² | Rate at which horizontal velocity approaches the target on the ground |
| `airAcceleration` | 15 m/s² | Same, while airborne |
| `gravity` | 22 m/s² | Downward acceleration |
| `jumpHeight` | 1.25 m | Apex height of a jump on flat ground |
| `terminalFallSpeed` | 50 m/s | Maximum downward speed |
| `capsuleRadius` | 0.35 m | Character_Body radius |
| `capsuleHeight` | 1.76 m | Character_Body total height (feet to top) |
| `maxSlopeClimbAngleDeg` | 50 | Steepest slope the player can walk up |
| `minSlopeSlideAngleDeg` | 55 | Slope angle at which the player starts to slide down |
| `maxStepHeight` | 0.35 m | Highest ledge climbed automatically |
| `minStepWidth` | 0.2 m | Narrowest ledge top that counts as a step |
| `snapToGroundDistance` | 0.3 m | Distance the player is pulled down to stay on the ground when walking downhill |
| `killMargin` | 10 m | Distance below the lowest collision vertex that triggers a respawn |
| `maxStepsPerFrame` | 5 | Most Fixed_Steps run for one rendered frame |

## Requirements

### Requirement 1: Workspace, toolchain and dependency rules

**User Story:** As a developer, I want a clean, strictly typed workspace for game2, so that later features (weapons, networking) can be added without reworking this one.

#### Acceptance Criteria

1. THE Game2_Workspace SHALL be a pnpm workspace under `game2/` with these packages: `contracts`, `sim`, `terrain-assets`, `physics-rapier` and `client-web`.
2. THE Game2_Workspace SHALL use TypeScript in strict mode with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
3. THE Game2_Workspace SHALL pin every dependency to an exact version with no range operator, using versions looked up at implementation time.
4. THE Game2_Workspace SHALL NOT hand-write general-purpose primitives such as glTF parsing, hashing, schema validation, WebGL rendering or physics. It SHALL use maintained libraries for them.
5. THE Rapier library SHALL be wrapped behind the Physics_World port in `contracts`, and only the `physics-rapier` package SHALL import it.
6. THE packages SHALL depend on each other only through `contracts` ports and types. `sim`, `terrain-assets` and `physics-rapier` SHALL depend on `contracts` and on no sibling package. `client-web` SHALL be the only package that depends on several siblings.
7. THE `contracts` and `sim` packages SHALL NOT import Three.js, Rapier, `@gltf-transform/*` or any DOM global.
8. THE Game2_Workspace SHALL contain no module-level mutable state, and a lint rule SHALL enforce this.
9. THE Game2_Workspace SHALL declare no dependency on any SyncEngine package.
10. THE Game2_Workspace SHALL provide `build`, `test` (single run) and `lint` scripts that pass on a clean checkout after `pnpm install`.

### Requirement 2: Terrain used unmodified

**User Story:** As the project owner, I want the terrain shown exactly as authored, so that I keep its look and do not have to re-export it.

#### Acceptance Criteria

1. THE Client SHALL load the Terrain_Asset with its authored node transforms: scale 1, no recentring, no extra rotation and no vertex edits.
2. THE Game2_Workspace SHALL NOT modify, move or overwrite any file in `assets/terrain`. THE Prepare_Tool SHALL read the files and copy them to the Client's public folder.
3. THE Client SHALL render every mesh of the Terrain_Asset, including the meshes that are not in the Collision_Set, with the authored materials and textures (base colour and normal maps).
4. THE Collision_File manifest SHALL record the world bounds of the Collision_Mesh, and the bounds of the default Collision_Set SHALL be X and Z between -200 and 200 and Y between -17.9 and 39 within 0.1 m.
5. IF the Terrain_Asset fails to load, THEN THE Client SHALL show an error message that names the failed file and SHALL NOT start the simulation.

### Requirement 3: Collision mesh derivation

**User Story:** As a developer, I want the collision geometry derived from the terrain file by a repeatable tool, so that I never maintain a second copy of the map by hand.

#### Acceptance Criteria

1. WHEN the Prepare_Tool runs, THE Prepare_Tool SHALL read `scene.gltf`, select every mesh whose node, or an ancestor node, has a name in the Collision_Set, bake the node's world matrix into the vertex positions, and concatenate the triangles into one Collision_Mesh.
2. THE Prepare_Tool SHALL read the Collision_Set from a JSON config file. THE default config SHALL contain the seven default included names, and the default excluded names SHALL NOT be in it.
3. IF a name in the Collision_Set matches no node in the glTF file, THEN THE Prepare_Tool SHALL fail with an error that names the missing node and SHALL write no output file.
4. THE Prepare_Tool SHALL write a Collision_File made of a JSON manifest and a binary file. THE manifest SHALL contain `formatVersion` (1), the source file name and its SHA-256 hash, the included node names, the vertex count, the triangle count, the bounds, and the binary file's name, byte length and SHA-256 hash.
5. THE binary file SHALL contain the positions as little-endian 32-bit floats (three per vertex), followed by the indices as little-endian 32-bit unsigned integers (three per triangle).
6. WHEN the Prepare_Tool runs twice on the same source and config, THE Prepare_Tool SHALL write byte-identical manifest and binary files.
7. THE default Collision_Mesh SHALL contain 102,683 triangles. THE Prepare_Tool SHALL fail, and write no output, when the triangle count is above the configured limit (default 500,000).
8. THE Collision_File reader SHALL check `formatVersion`, the byte length and both hashes. IF any check fails, THEN THE reader SHALL return an error that names the failed field and SHALL NOT return a mesh.
9. THE reader SHALL read bytes through a `ByteSource` port, so that the browser (HTTP) and Node (file system) can share it.
10. WHEN the layout of the Collision_File changes, THE change SHALL increase `formatVersion`, and the reader SHALL reject versions it does not know.
11. THE Prepare_Tool SHALL NOT change the source glTF file.

### Requirement 4: Physics world and character collision

**User Story:** As a developer, I want a reliable collision engine behind a port, so that movement code does not depend on a physics library.

#### Acceptance Criteria

1. THE `contracts` package SHALL define the Physics_World port with these operations: create a Character_Body, cast a ray, test a capsule for overlap with the geometry, and dispose.
2. THE Rapier_Adapter SHALL build the static geometry as one triangle mesh collider from the Collision_Mesh. THE adapter SHALL enable the library's internal-edge fix flag for the collider if the pinned version supports it.
3. THE Rapier_Adapter SHALL use the library's deterministic build, pinned to one exact version.
4. THE Rapier_Adapter SHALL create each Character_Body as a capsule with the radius and height from the Movement_Config, and SHALL expose its position as the position of the feet.
5. WHEN `move` is called with a desired translation, THE Rapier_Adapter SHALL return the translation that the character can make without penetrating the geometry, and a grounded flag.
6. THE raycast SHALL return the hit distance, point and normal of the nearest triangle, or no hit.
7. EACH Physics_World instance SHALL own its own Rapier world and share no mutable state with other instances. Calling `dispose` SHALL free the instance, and any use afterwards SHALL fail with a clear error.
8. IF the Collision_Mesh has zero triangles or contains a non-finite number, THEN THE Rapier_Adapter SHALL fail at creation with an error that says which check failed.

### Requirement 5: Fixed-step simulation

**User Story:** As a player, I want the same movement on a slow and a fast computer, so that the game feels the same everywhere.

#### Acceptance Criteria

1. THE Player_Sim SHALL advance in Fixed_Steps of 1 / `fixedStepHz` seconds and SHALL use no wall-clock time (`Date.now`, `performance.now`) and no unseeded randomness.
2. THE Step_Accumulator SHALL take the elapsed frame time, add it to a carried remainder, and report how many whole Fixed_Steps to run and the remaining fraction.
3. FOR any split of the same total time into frames, THE Step_Accumulator SHALL report the same total number of steps (when no frame hits the cap in criterion 4), equal to the floor of total time divided by the Fixed_Step.
4. WHEN one frame would need more than `maxStepsPerFrame` steps, THE Step_Accumulator SHALL run `maxStepsPerFrame` steps and SHALL discard the rest of the time, so that the game never falls into a catch-up spiral.
5. WHILE the browser tab is hidden, THE Client SHALL NOT run simulation steps. WHEN the tab becomes visible, THE Client SHALL reset the frame timer so that the hidden time is not played back.
6. THE Client SHALL draw each frame with the position interpolated between the previous and the current Player_State, using the fraction left in the accumulator.
7. THE Movement_Config SHALL be validated on creation. IF a value is missing, not finite, outside its allowed range or of the wrong type, THEN THE validator SHALL return an error that names the key, and the Player_Sim SHALL NOT be created.
8. THE Movement_Config SHALL be serialisable to JSON and back without change.

### Requirement 6: WASD movement

**User Story:** As a player, I want to move the shooter with W, A, S and D, so that I can roam the terrain.

#### Acceptance Criteria

1. WHEN W is held, THE Player_Sim SHALL accelerate the character forward relative to the Input_Frame's `yaw`. S SHALL move it backward, A to the left and D to the right.
2. WHEN `yaw` is 0, forward SHALL be the negative Z direction and right SHALL be the positive X direction.
3. WHEN two opposite keys (W and S, or A and D) are held, THE Keyboard_Input SHALL report 0 on that axis.
4. WHEN two perpendicular keys are held, THE Player_Sim SHALL normalise the wish direction, so that the horizontal target speed is `moveSpeed` and never more.
5. THE Player_Sim SHALL change the horizontal velocity toward the target velocity by at most `groundAcceleration` × Fixed_Step per step when grounded, and `airAcceleration` × Fixed_Step per step when airborne. The same rule SHALL apply to slowing down.
6. WHEN no movement key is held and the character is grounded, THE horizontal speed SHALL fall to 0 within `moveSpeed / groundAcceleration` seconds plus one Fixed_Step.
7. THE Keyboard_Input SHALL ignore every key other than W, A, S, D and Space.
8. THE horizontal speed after each step, measured as the speed of the translation the physics accepted divided by the Fixed_Step, SHALL NOT exceed `moveSpeed` by more than 1 percent, except for a speed gain caused by a slope.

### Requirement 7: Jump with Space

**User Story:** As a player, I want to jump with the Space key, so that I can get over small obstacles and move around more freely.

#### Acceptance Criteria

1. WHEN the jump request is true in an Input_Frame and the character is grounded, THE Player_Sim SHALL set the vertical velocity to `sqrt(2 × gravity × jumpHeight)`.
2. WHEN the character is not grounded, THE Player_Sim SHALL ignore the jump request, so there is no double jump and no stored jump request.
3. THE jump request SHALL be set once per key press. Holding Space SHALL NOT cause repeated jumps. The player SHALL have to release and press Space again.
4. THE Player_Sim SHALL subtract `gravity × Fixed_Step` from the vertical velocity at each step while the character is airborne, and SHALL limit the downward speed to `terminalFallSpeed`.
5. WHEN the character jumps on flat ground, THE apex height above the starting point SHALL be within 5 percent of `jumpHeight`.
6. WHEN the character's head hits geometry while moving up, THE Player_Sim SHALL set the upward vertical velocity to 0.
7. WHEN the character walks off a ledge, THE character SHALL fall under gravity and SHALL be airborne until the physics reports ground contact.
8. WHEN the character jumps, THE Rapier_Adapter SHALL NOT pull the character back to the ground in the same step (the snap-to-ground distance SHALL be disabled while the vertical velocity is positive).

### Requirement 8: Obstacles, slopes and steps

**User Story:** As a player, I want to be stopped by cliffs, buildings and the ground, so that the world feels solid.

#### Acceptance Criteria

1. AFTER every step, THE Character_Body SHALL overlap the Collision_Mesh by no more than 0.02 m of penetration depth. The overlap test (`overlapsCapsule` with a capsule shrunk by 0.02 m) SHALL report no overlap.
2. WHEN the character moves into a wall, THE character SHALL slide along it, keeping the movement component that is parallel to the wall, and SHALL NOT pass through it or stick to it.
3. THE character SHALL be able to walk up any slope whose angle is at most `maxSlopeClimbAngleDeg`, and SHALL NOT be able to climb a slope steeper than that.
4. WHEN the character is grounded and meets a ledge no higher than `maxStepHeight` with a top at least `minStepWidth` deep, THE character SHALL step onto it. A higher ledge SHALL block the character.
5. WHEN the character walks down a slope or a step no deeper than `snapToGroundDistance`, THE character SHALL stay grounded and SHALL NOT be airborne for any step.
6. FOR every step, THE segment between the previous and the new character centre SHALL NOT cross any triangle of the Collision_Mesh. This includes steps at `moveSpeed` and at `terminalFallSpeed`.
7. THE meshes of `Terrain_1`, `Cliffs_2`, `Haven_3`, `Roads_5`, `TerrainBase_6` and the tree-trunk meshes `Object_17` and `Object_19` SHALL block the character. THE meshes that are not in the Collision_Set SHALL NOT block the character.
8. THE character SHALL NOT be able to stand inside the building cluster `Haven_3` by walking or jumping at it from any side that the character can reach.

### Requirement 9: Spawn and out-of-bounds recovery

**User Story:** As a player, I want to start on solid ground and be put back on the map if I fall off, so that I never get lost.

#### Acceptance Criteria

1. THE Game2_Workspace SHALL define a Spawn_Point (X and Z) in a config file, chosen during the spike (Task 2) on open, walkable ground that is not inside a building or cliff.
2. WHEN the world is created, THE Client SHALL find the spawn height by casting a ray straight down from above the top of the Collision_Mesh bounds, and SHALL place the feet on the hit point plus a clearance of 0.05 m.
3. IF the downward ray hits nothing, THEN THE Client SHALL fail at startup with an error that names the Spawn_Point. IF the capsule at the spawn position overlaps the geometry, THEN THE Client SHALL fail with an error that says so.
4. WHEN the character is spawned and no key is pressed, THE character SHALL be grounded within 2 seconds of simulated time, and after that its position SHALL change by less than 0.01 m per second.
5. WHEN the character's feet are below the Kill_Height, or its horizontal position is more than 10 m outside the X and Z bounds of the Collision_Mesh, THE Player_Sim SHALL respawn the character in the same step. THE respawn SHALL set the position to the spawn position, the velocity to zero and add 1 to the respawn count.
6. THE Kill_Height SHALL be computed from the manifest bounds and `killMargin`, and SHALL NOT be hard-coded.

### Requirement 10: Shooter character on screen

**User Story:** As a player, I want to see the shooter model move through the world, so that the game looks like a game.

#### Acceptance Criteria

1. THE Client SHALL load the Shooter_Asset with the maintained Three.js glTF loader, and SHALL apply a model scale taken from the config (default 0.01, because the file is in centimetres).
2. AFTER loading, THE model's height SHALL be 1.76 m within 0.15 m. IF it is not, THEN THE Client SHALL log a warning with the measured height.
3. THE Client SHALL place the model so that its lowest bind-pose point is at the feet of the Character_Body, plus an optional vertical offset from the config.
4. THE Client SHALL turn the model by the character's yaw plus a yaw offset from the config (default 90 degrees, tuned in the browser), so that the front of the model faces the direction the camera looks. The offset exists because the front direction of the file is not known.
5. THE Client SHALL play the clip `sto_aim_shooting_loop1` in a loop with the Three.js animation mixer. THE Animation_Map SHALL map every state (`idle`, `moving`, `airborne`) to that clip until more clips exist, and a new clip SHALL need only a change in the map.
6. IF the mapped clip is missing, THEN THE Client SHALL play the first clip in the file. IF the file has no clips, THEN THE Client SHALL show the static pose and log a warning.
7. THE animation SHALL advance with the render time delta and SHALL NOT change the simulation.
8. IF the Shooter_Asset fails to load, THEN THE Client SHALL show a capsule mesh of the same size, show the error on the HUD and keep the game playable.

### Requirement 11: Camera and mouse look

**User Story:** As a player, I want a camera behind the shooter that I can turn with the mouse, so that I can choose the direction I walk in.

#### Acceptance Criteria

1. THE Camera_Rig SHALL orbit a pivot point at `pivotHeight` (default 1.45 m) above the character's feet, at `cameraDistance` (default 1.7 m, with a 50 degree vertical field of view, so that the view shows the character from the waist up), with a yaw and a pitch.
2. WHEN the player clicks the canvas, THE Client SHALL request pointer lock. WHILE the pointer is locked, mouse movement SHALL change yaw and pitch by the movement in pixels times `lookSensitivity` (default 0.0022 rad per pixel).
3. THE Camera_Rig SHALL limit the pitch to between -20 and 60 degrees (positive looking down).
4. WHEN the pointer lock is released (Esc), THE Camera_Rig SHALL stop turning, and the movement keys SHALL keep working.
5. THE camera yaw SHALL be the `yaw` of each Input_Frame, so that W moves the character in the horizontal direction the camera looks.
6. WHEN geometry lies between the pivot and the wanted camera position, THE Camera_Rig SHALL cast a ray from the pivot toward the camera and place the camera 0.2 m in front of the hit, but not closer than 0.5 m to the pivot.
7. THE Camera_Rig SHALL follow the interpolated character position, so that the view does not jitter.
8. IF pointer lock is not available or is refused, THEN THE Client SHALL show the message "Click the game to look around" and continue to run.

### Requirement 12: Keyboard input

**User Story:** As a player, I want keys that respond reliably, so that a quick tap is never lost and a key never sticks.

#### Acceptance Criteria

1. THE Keyboard_Input SHALL use `KeyboardEvent.code` values `KeyW`, `KeyA`, `KeyS`, `KeyD` and `Space`, so that the keys work on any keyboard layout.
2. THE Keyboard_Input SHALL keep a held state for each key and SHALL ignore auto-repeat `keydown` events.
3. WHEN Space is pressed, THE Keyboard_Input SHALL store a pending jump request that stays until a Fixed_Step reads it. A read SHALL clear it, so one press causes at most one jump request, even when the press and the release happen between two steps.
4. WHEN the window loses focus or the page becomes hidden, THE Keyboard_Input SHALL clear all held keys and any pending jump request.
5. WHEN Space or the movement keys are pressed while the canvas has focus, THE Keyboard_Input SHALL prevent the browser default (page scroll).
6. THE Keyboard_Input SHALL implement the Input_Source port, SHALL have an `attach` and a `dispose` operation, and SHALL leave no event listener behind after `dispose`.
7. THE Keyboard_Input SHALL keep its state inside the instance, so that two instances do not affect each other.

### Requirement 13: Debug HUD and collision overlay

**User Story:** As a developer, I want to see what the simulation thinks, so that I can check movement and collision quickly.

#### Acceptance Criteria

1. THE HUD SHALL show the position (X, Y, Z with 2 decimals), the horizontal speed, the grounded flag, the tick number, the respawn count, the frames per second and the Collision_Mesh triangle count.
2. THE F3 key SHALL show or hide the HUD. THE F4 key SHALL show or hide a wireframe overlay of the Collision_Mesh.
3. THE overlay SHALL be drawn from the Collision_Mesh data and not from the visual terrain meshes, so that a mismatch between them is visible.
4. THE HUD and the overlay SHALL NOT change the simulation result.

### Requirement 14: Headless, deterministic and isolated simulation

**User Story:** As a developer, I want the movement code to run without a browser and to give the same result every time, so that a server and tests can use it later.

#### Acceptance Criteria

1. THE `contracts`, `sim`, `terrain-assets` and `physics-rapier` packages SHALL run under Node.js without any DOM and without Three.js.
2. FOR the same Collision_Mesh, Movement_Config, Spawn_Point and Input_Frame sequence, THE Player_Sim SHALL produce a Player_State sequence whose numbers are exactly equal across two instances in one process and across two separate Node processes.
3. WHEN several Player_Sim and Physics_World instances (at least 8) are stepped in an interleaved order, THE result of each SHALL equal the result of running it alone.
4. THE Input_Frame axes SHALL be integers (-1, 0 or 1), and floating-point values SHALL appear only in `yaw`, the Player_State, the Physics_World adapter and the rendering code.
5. THE Player_Sim, the Step_Accumulator and the Keyboard_Input SHALL receive their collaborators (Physics_World, Movement_Config, Spawn_Point, Clock) as arguments and SHALL read nothing from module or global scope.
6. THE Physics_World SHALL be created through a factory port, so that a match (room) can own one Physics_World per instance later.

### Requirement 15: Credits and licenses

**User Story:** As the project owner, I want the required credits in place, so that I can share the game without breaking a license.

#### Acceptance Criteria

1. THE Client SHALL show the CC-BY-4.0 credit text for the terrain in a credits panel that the player can open, and the text SHALL be copied word for word from `assets/terrain/license.txt`.
2. THE Game2_Workspace SHALL contain a `CREDITS.md` with the same terrain credit and a section for the shooter model.
3. THE `assets/shooter` folder has no license file. THE `CREDITS.md` SHALL list the shooter model's author, source and license as "unknown, to be filled in before the game is shared" until the project owner supplies them.

### Requirement 16: Verification

**User Story:** As a developer, I want a way to prove that roaming works, so that I can trust each change.

#### Acceptance Criteria

1. THE Game2_Workspace SHALL include headless integration tests on the real Collision_File for: spawning grounded (Requirement 9.4), walking into the `Haven_3` building (Requirement 8.8), walking up and sliding on a steep slope (Requirement 8.3), a flat-ground jump apex (Requirement 7.5) and falling below the Kill_Height (Requirement 9.5).
2. THE project SHALL include a browser smoke procedure, run with the Playwright MCP server or by hand, that opens the dev server and checks: no console errors, a screenshot that shows the terrain and the character, a position change on the HUD after W is held for 2 seconds, and a rise in the HUD's Y value after Space is pressed.
3. THE smoke procedure SHALL take a second screenshot with the collision overlay on (F4) and compare it by eye with the visual terrain.
4. THE smoke procedure SHALL record its result in the final task's notes.
