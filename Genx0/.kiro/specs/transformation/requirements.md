# Requirements Document

## Introduction

This feature lets the player of `game2` change into an animal and back. The first animal is the eagle. The design must make the next animal (a wolf, a bear, a snake) a matter of adding data and a few modules, without touching the core.

What the player gets:

- Press **T** and the soldier turns into an eagle in a short burst of light. Press **T** again and the eagle turns back into the soldier.
- The soldier is played in first person, as today. The eagle is played in **third person**.
- The eagle walks on the ground, takes off, flies, lands, and can dive. It flaps its wings whenever it flies; the player never presses a flap key. WASD moves it as it moves the soldier, and holding **Shift** makes it glide on spread wings. All of these use the animations from `game2/creatures` (`EagleAnimator`).
- Left click while flying starts a **dive attack**. It hurts the character it hits. It can be used once every **10 seconds**.
- The player has **one health value**. Changing form does not change it and does not give a second pool.

This feature works in **Offline_Mode** (the player against the NPC). In Match_Mode the transform key does nothing. The data that a later multiplayer step needs (the form of every character and its movement phase) is part of the shared contracts from the start, so that step adds a network message and a rule and does not rework the game.

Facts about the current code that this feature relies on (see design.md for file paths):

- `ActorFeed` is the port the game uses to step, draw and hit-test any character. The local player is not an `ActorFeed` today: it has no body on screen, only a first-person camera and viewmodel.
- `PlayerSim` moves a soldier-shaped capsule on a physics world with fixed 60 Hz steps. It has no flight and no pitch input. Gravity is always on.
- `createActorView` draws only the soldier (the `mixamorig` skeleton, a rifle, an aim solver).
- `findActorHit` uses one hit volume for every character and scales it by the character's height.
- `creatures` already provides `EagleAnimator` with the states `stand`, `walk`, `takeoff`, `flap`, `glide`, `dive`, `land`, and an allowed-transition table.

Out of scope: multiplayer (network messages, the `transform` action in the match rules, the wire format), a second animal (only the structure for it), eagle sounds, new terrain, an eagle weapon other than the dive, eagle-specific health, changing the NPC into an animal, gamepad and touch input, and saving the form between page loads.

## Glossary

- **Form**: What a character currently is. Identified by a `Form_Id` string (`soldier`, `eagle`).
- **Form_Id**: The id of a form, a key of the Form_Registry.
- **Soldier_Form**: The existing character. First person, rifle, ground movement.
- **Eagle_Form**: The new character. Third person, no rifle, walks, flies and dives.
- **Form_Spec**: The data of a form: height, ground movement settings, hit volumes, view type, abilities.
- **Form_Registry**: The table of Form_Specs and the modules that implement them (movement, body view, ability). It is the only place that names a form.
- **Forms_Config**: `config/forms.json`. Holds the numbers of the forms and the transformation. Edited and reloaded without any asset step.
- **Transformation**: The change from one form to another.
- **Locomotion**: The way a form moves. `walker` (ground only) and `flier` (ground, takeoff, flight, landing) are defined here.
- **Motion_Phase**: A string that says what a character is doing in its form: for the eagle `stand`, `walk`, `takeoff`, `flap`, `glide`, `dive`, `land`. The soldier has none.
- **Formed_Player_Sim**: The player simulation that owns one Locomotion per form, delegates each step to the active one and performs the Transformation. It implements the existing `PlayerSim` port.
- **Air_Mode**: The eagle's state after takeoff and before landing (Motion_Phase `flap`, `glide` or `dive`).
- **Dive_Attack**: The eagle's ability: a fast dive along the aim direction that damages the first character it hits.
- **Dive_Cooldown**: The time during which a new Dive_Attack cannot start, counted from the start of the previous one.
- **Local_Player_Feed**: An `ActorFeed` that turns the local simulation into snapshots, so that the player is drawn like any other character.
- **Actor_Body**: The part of a character's view that depends on the form (model, animator, attachments). The Actor_View keeps one per form.
- **Actor_View**: The existing per-character view (position, heading, name plate). It swaps its Actor_Body when the form changes.
- **Chase_Camera**: The third-person camera behind and above the character.
- **Transform_Effect**: The short burst of light and the scale blend between two bodies that hides the swap.
- **Aim_Direction**: The direction from the character toward the point under the screen centre.
- **Offline_Mode**, **Match_Mode**: As in the multiplayer-match spec.
- **Fixed_Step**: One simulation step, 1/60 s.

### Defaults (all in Forms_Config, all tunable)

| Key | Default | Meaning |
|---|---|---|
| `transform.key` | `KeyT` | Key code of the toggle (a client constant, not data) |
| `transform.lockSeconds` | 0.5 | Time after a Transformation during which controls are neutral |
| `transform.effectSeconds` | 0.6 | Length of the Transform_Effect |
| `eagle.heightMeters` | 0.8 | Standing height of the perched eagle |
| `eagle.ground.moveSpeed` / `sprintSpeed` | 1.4 / 3.0 m/s | Walking and hopping speed on the ground |
| `eagle.flight.flapSpeed` | 12 m/s | Top speed of WASD movement while flapping (no key held: the eagle hovers) |
| `eagle.flight.glideSpeed` | 11 m/s | Forward speed while Shift is held |
| `eagle.flight.glideBoost` / `glideBrake` | 3 / 5 m/s | Speed added by W and removed by S while gliding |
| `eagle.flight.stallSpeed` | 4 m/s | Slowest allowed glide speed |
| `eagle.flight.strafeSpeed` | 8 m/s | Sideways and backward speed while flapping |
| `eagle.flight.landStartHeight` | 2.5 m | Height below which a descent turns into a landing |
| `eagle.flight.turnRateDegPerSec` | 120 | How fast the flight direction follows the aim direction |
| `eagle.flight.glideSinkRate` | 1.2 m/s | Descent per second while gliding |
| `eagle.flight.maxClimbDeg` / `maxDiveDeg` | 55 / 75 | Pitch limits of normal flight |
| `eagle.flight.maxHeightAboveGround` | 45 m | Ceiling |
| `eagle.dive.cooldownSeconds` | 10 | Dive_Cooldown |
| `eagle.dive.speed` | 30 m/s | Speed at the end of the dive acceleration |
| `eagle.dive.damage` | 50 | Health taken from the target |
| `eagle.dive.maxSeconds` | 1.6 | Longest dive |
| `eagle.dive.minHeightAboveGround` | 4 m | Lowest height from which a dive may start |

## Requirements

### Requirement 1: Forms are data plus small modules

**User Story:** As the developer, I want each form to be one config entry and a few modules, so that I can add an animal later without changing the core.

#### Acceptance Criteria

1. THE game SHALL read the numbers of all forms and of the Transformation from `config/forms.json`, validated with a strict schema. IF the file is invalid, THEN the game SHALL start with only the Soldier_Form, show a warning in the HUD that names the bad keys, and keep working.
2. THE Form_Registry SHALL be the only place in the code that lists form ids. Movement, view, camera, HUD and rules code SHALL look forms up by Form_Id and SHALL NOT compare with a literal such as `'eagle'`.
3. A form SHALL be defined by: a Form_Spec entry in Forms_Config, one Locomotion (`walker` or `flier`), an Actor_Body factory, an optional ability, and the `view` type (`first-person` or `chase`).
4. THE core packages (`contracts`, `sim`, `client-web` game loop) SHALL need no change to add a second animal that uses the existing Locomotions. A new Locomotion or ability SHALL be a new module registered in the Form_Registry.
5. State SHALL be held per player and per room in closures or injected objects. There SHALL be no module-level mutable state.

### Requirement 2: Transformation

**User Story:** As a player, I want to press one key to become the eagle and the same key to become the soldier again.

#### Acceptance Criteria

1. WHEN the player presses T, THE Formed_Player_Sim SHALL change to the other form: from the soldier to the eagle, and from the eagle to the soldier. The Form_Registry defines which forms the toggle cycles through; with two forms it is a plain toggle.
2. THE Transformation SHALL keep the feet position and the heading. It SHALL set the velocity to zero. It SHALL NOT change health, the ammunition of the weapon, the reload state or the NPC.
3. WHILE the Transformation lock runs (`transform.lockSeconds`), THE player's input SHALL be treated as neutral, as it is while dead.
4. IF the eagle is in Air_Mode and T is pressed, THEN the Transformation SHALL happen at once and the soldier SHALL fall from that place with normal gravity.
5. IF the soldier's capsule would overlap the terrain at the current place, THEN a change to the soldier SHALL be refused, the eagle SHALL stay as it is, and the HUD SHALL show "No room to change back here" for 2 seconds.
6. WHILE a Dive_Attack runs, THE change to the soldier SHALL be allowed and SHALL end the dive. The Dive_Cooldown SHALL keep running.
7. THE Transformation SHALL show the Transform_Effect: a burst of light at the character and a scale blend in which the old body shrinks to nothing while the new body grows from nothing during `transform.effectSeconds`.
8. A new Transformation SHALL NOT be accepted while the previous one's lock is running.
9. THE Transformation SHALL be deterministic: the same inputs on the same Fixed_Steps SHALL give the same result.

### Requirement 3: One shared health value

**User Story:** As a player, I want my health to stay the same when I change form.

#### Acceptance Criteria

1. THE game SHALL hold exactly one health value per character, independent of its form.
2. THE Transformation SHALL NOT heal, damage or reset health.
3. WHEN the eagle is hit, THE damage SHALL be applied to the same health value that the soldier uses.
4. THE Form_Spec SHALL NOT contain a health value.
5. In Offline_Mode the local player takes no damage today. This requirement SHALL hold in that mode as "no health data is created or changed by the Transformation", and SHALL be written so that the later multiplayer step needs no change in the form modules.

### Requirement 4: Eagle on the ground

**User Story:** As a player, I want the eagle to walk around before it takes off.

#### Acceptance Criteria

1. WHILE the eagle is grounded, WASD SHALL move it relative to the camera heading with the Form_Spec's ground movement (`moveSpeed`, and `sprintSpeed` with Shift), using the same physics world, gravity and slope handling as the soldier.
2. THE eagle SHALL turn to face its movement direction at up to 540 degrees per second, and SHALL keep its heading while standing still.
3. THE Motion_Phase SHALL be `walk` while the horizontal speed is above 0.15 m/s and `stand` otherwise. The walk animation speed SHALL follow the ground speed (`setWalkSpeed`).
4. THE eagle's collision capsule SHALL come from its Form_Spec, not from the soldier's.
5. THE eagle SHALL NOT fire the rifle and SHALL NOT reload.

### Requirement 5: Takeoff

**User Story:** As a player, I want to jump into the air with a proper takeoff.

#### Acceptance Criteria

1. WHEN the player presses Space while the eagle is grounded and not locked, THE Motion_Phase SHALL become `takeoff` for exactly the length of the takeoff clip (1.2 s).
2. DURING `takeoff`, THE eagle SHALL climb and move forward along its heading on a scripted path: forward speed rising from 1 m/s to the Form_Spec's exit speed and an upward speed that eases from about 5 m/s to about 2 m/s. Gravity SHALL NOT apply.
3. THE takeoff SHALL still collide with the terrain: if the eagle hits something it SHALL stay where the physics puts it and the takeoff SHALL finish on time.
4. WHEN the takeoff ends, THE Motion_Phase SHALL become `flap` and the eagle SHALL be in Air_Mode with the exit speed.
5. WHILE the phase is `takeoff`, a second Space press SHALL do nothing.

### Requirement 6: Flight

**User Story:** As a player, I want to fly with the same WASD keys I use on the ground, to have the eagle flap by itself, and to glide when I hold Shift.

#### Acceptance Criteria

1. IN Air_Mode, WASD SHALL move the eagle relative to the camera heading as on the ground: W forward, S backward, A left, D right. The forward part SHALL follow the Aim_Direction in three dimensions, limited to `maxClimbDeg` up and `maxDiveDeg` down, so that looking up and pressing W climbs and looking down and pressing W descends. The backward and sideways parts SHALL be horizontal.
2. THE eagle SHALL flap whenever it is in Air_Mode and Shift is not held (Motion_Phase `flap`). Flapping SHALL NOT need a key. THE flap animation SHALL play while the eagle hovers, moves or climbs.
3. WHILE flapping, THE velocity SHALL move toward `wish * flapSpeed` (sideways and backward parts limited to `strafeSpeed`) by at most the Form_Spec's acceleration per second. WHEN no movement key is held, THE eagle SHALL slow to a stop and hover at its altitude, still flapping.
4. WHILE Shift is held in Air_Mode, THE Motion_Phase SHALL be `glide`: the wings are spread and the eagle keeps moving forward along its heading at `glideSpeed` whether or not a movement key is held. The heading SHALL turn toward the Aim_Direction at most `turnRateDegPerSec`. W SHALL add up to `glideBoost` to the speed and S SHALL remove up to `glideBrake`, never below `stallSpeed`. A and D SHALL slide the eagle sideways at up to `strafeSpeed`.
5. WHILE gliding, THE eagle SHALL sink by `glideSinkRate`. Pointing the nose down SHALL add speed and pointing it up SHALL remove speed, by a fixed amount from the Form_Spec, within `stallSpeed` and the dive speed.
6. WHEN Shift is pressed or released, THE speed and direction SHALL change by the acceleration limit and not jump, and the animation SHALL cross-fade between `flap` and `glide`.
7. Shift in Air_Mode SHALL mean glide and SHALL NOT mean sprint. On the ground Shift keeps its sprint meaning for the eagle's ground movement.
8. THE eagle SHALL NOT rise above `maxHeightAboveGround`. Past the horizontal limits of the terrain bounds it SHALL be stopped by a soft wall (its outward velocity removed). It SHALL NOT be respawned.
9. THE flight movement SHALL use the physics world's `move` with snap-to-ground off, so the terrain blocks the eagle.
10. THE flight movement SHALL be a pure function of the state and the Input_Frame plus the physics world, with no wall-clock time or random numbers.

### Requirement 7: Landing

**User Story:** As a player, I want to land by flying down to the ground, and then to walk again.

#### Acceptance Criteria

1. WHEN the eagle is in Air_Mode, not diving, descending (vertical speed below -0.5 m/s) and at most `landStartHeight` above the ground, THE Motion_Phase SHALL become `land` for 1.6 s: the speed SHALL ease to zero and the eagle SHALL descend so that it touches the ground at about 68 percent of the landing clip. Flying level or climbing close to the ground SHALL NOT start a landing.
2. WHEN the eagle touches the ground in Air_Mode (for example it flew into a slope), THE Motion_Phase SHALL become `land` at once, with the speed removed.
3. WHEN the landing ends, THE eagle SHALL be grounded in the walking mode with Motion_Phase `stand`.
4. THE eagle SHALL take no damage from landing at any speed.
5. WHILE the phase is `land`, the player's movement keys SHALL be ignored.
6. THE landing SHALL need no key of its own.

### Requirement 8: Dive attack

**User Story:** As a player, I want to dive on an enemy with the left mouse button, and to wait 10 seconds before the next dive.

#### Acceptance Criteria

1. WHEN the left mouse button is pressed in Air_Mode, the Dive_Cooldown is zero, the phase is not `dive`, and the eagle is at least `minHeightAboveGround` above the ground, THE Motion_Phase SHALL become `dive` and the Dive_Cooldown SHALL start at `cooldownSeconds` (counted in Fixed_Steps).
2. THE dive direction SHALL be the Aim_Direction, pointed at least 15 degrees below the horizontal (an Aim_Direction that is level or looks up is bent down to -15 degrees). The eagle SHALL accelerate along it to `dive.speed` and turn at most 30 degrees per second.
3. WHILE the dive runs, THE game SHALL test each Fixed_Step's path of the eagle against the other living characters (not the local player) using their hit volumes, with an extra reach of `dive.reach` (1.2 m).
4. WHEN a character is hit, THE game SHALL report a hit with `dive.damage` and part `body` to that character's `ActorFeed`, show the hit marker if the hit was accepted, and end the dive.
5. THE dive SHALL also end when it has lasted `dive.maxSeconds`, when the eagle is within 1 m of the ground (it pulls out), or when the terrain blocks it. After the end, THE Motion_Phase SHALL become `flap` with 60 percent of the dive speed, and the pitch SHALL return to the normal flight limits.
6. WHILE the Dive_Cooldown is not zero, THE left mouse button SHALL do nothing in Eagle_Form. The cooldown SHALL be counted in Fixed_Steps and SHALL NOT use wall-clock time.
7. A Transformation SHALL NOT reset the Dive_Cooldown. The cooldown SHALL keep counting while the player is the soldier.
8. THE HUD SHALL show the cooldown (see Requirement 11).
9. THE dive SHALL NOT start from the ground or during `takeoff` or `land`.

### Requirement 9: Third-person camera

**User Story:** As a player, I want to see the eagle from behind while it flies.

#### Acceptance Criteria

1. IN Eagle_Form, THE camera SHALL be a Chase_Camera: behind the eagle along the look direction at `chase.distance` (4.5 m) and above its centre by `chase.height` (0.6 m), with the mouse controlling yaw and pitch as it does for the soldier.
2. IF terrain lies between the eagle and the wanted camera position, THEN the camera SHALL move closer to the eagle so that it stays in front of the terrain, and SHALL ease back out when the way is free.
3. IN Soldier_Form, THE camera SHALL be the first-person camera at the soldier's eyes, as it is today.
4. WHEN the form changes, THE camera SHALL move from the old view to the new one over 0.5 s (position and field of view).
5. DURING a dive, THE field of view SHALL widen by up to 12 degrees as the speed rises, and SHALL return afterwards.
6. THE crosshair SHALL be visible in Eagle_Form. THE Aim_Direction SHALL be the direction from the eagle's centre to the point that the ray from the camera through the screen centre meets (the terrain, or a point 150 m ahead if it meets nothing).
7. THE first-person weapon layer (the viewmodel) SHALL be hidden in Eagle_Form.

### Requirement 10: Eagle animation

**User Story:** As a player, I want the eagle's body to move as a real eagle: walk, takeoff, flap, glide, dive and land.

#### Acceptance Criteria

1. THE Eagle_Body SHALL play the Motion_Phase of the snapshot with `EagleAnimator`. The Motion_Phase names SHALL map one to one to the animator's states in one table.
2. IF the animator refuses a request because the transition is not in its table (for example after a Transformation), THEN the body SHALL force the state, with a short cross-fade.
3. THE Eagle_Body SHALL pitch with the flight direction (nose up when climbing, nose down when diving) and SHALL bank into turns by up to 35 degrees, both smoothed, in `flap`, `glide` and `dive`. It SHALL be level on the ground.
4. THE Eagle_Body SHALL be scaled so that its perched height equals the snapshot's `height`.
5. THE animation SHALL be updated once per drawn frame with the frame's delta time. Models, clips and the rig SHALL be created once per eagle body and not per frame.
6. THE eagle model SHALL be loaded once for all bodies of the page (its geometry and textures shared); each body SHALL get its own skeleton and animator.

### Requirement 11: Weapons, HUD and input of the eagle

**User Story:** As a player, I want the screen to show what the eagle can do, and nothing it cannot.

#### Acceptance Criteria

1. IN Eagle_Form, THE rifle HUD (ammunition, reload bar) and the weapon icon SHALL be hidden, and the weapon simulation SHALL not step (no shots, no reload).
2. IN Eagle_Form, THE HUD SHALL show a dive indicator near the player panel: "Dive ready" while the Dive_Cooldown is zero, otherwise "Dive 7.4 s" counting down in tenths of a second. It SHALL also show while the player is the soldier, dimmed, if the cooldown is running.
3. THE key hint line SHALL change with the form: soldier "LMB fire  RMB aim  R reload  Shift sprint  T eagle", eagle "WASD move  Shift glide  Space take off  LMB dive  T soldier".
4. THE input SHALL gain a `pitch` (aim pitch in radians) and a `transform` flag (true on the one Fixed_Step that consumes a T press). The existing fields SHALL keep their meaning. All code that builds an Input_Frame SHALL be updated.
5. THE HUD SHALL show the message of requirement 2.5 and SHALL hide it again after 2 seconds.
6. THE Transformation key SHALL be read by the same input source as the other game keys, so that it behaves like them (for example when the page loses focus).

### Requirement 12: Hit volumes and the NPC

**User Story:** As a player, I want the NPC to react to what I am, and my attacks to use the right size.

#### Acceptance Criteria

1. EACH Form_Spec SHALL carry its own hit volumes (`ActorHitbox`) measured for its own height. `findActorHit` SHALL use the target's hit volumes when given, and the default soldier volumes otherwise.
2. THE snapshot SHALL carry the form, and the registry SHALL pick the hit volumes of a snapshot from its form.
3. THE NPC SHALL aim at the local player's current body: its aim point and the volumes it tests its bullets against SHALL come from the local player's form (the eagle's aim point is 40 percent of its height above its origin, which is the middle of its body both perched and in flight).
4. THE local player's own snapshot SHALL be excluded from the local player's shots and dives.
5. THE hit marker, hit report and `hitTarget` flows SHALL work for eagle attacks exactly as for rifle shots.

### Requirement 13: The player's body is drawn

**User Story:** As a player, I want to see my own eagle, with shadows, and not see my soldier's body in my own face.

#### Acceptance Criteria

1. THE Local_Player_Feed SHALL implement `ActorFeed` for the local player: `step()` SHALL build a snapshot from the Formed_Player_Sim, the camera heading and the weapon state; `reportHit` SHALL refuse (`accepted: false`) because the local player takes no damage in Offline_Mode.
2. THE Local_Player_Feed SHALL be registered in the Actor_Registry in Offline_Mode.
3. IN Soldier_Form the local body SHALL be hidden (`hidden: true`). IN Eagle_Form it SHALL be visible. The snapshot, hit volumes and shadows SHALL work in both.
4. THE local body SHALL show no health bar and no name plate.
5. THE `transformed` event (with `from` and `to` form ids) SHALL be emitted by the feed on the step where the form changes, and the Actor_View SHALL run the Transform_Effect when it sees it.
6. THE Actor_View SHALL swap bodies by the snapshot's form. Bodies SHALL be created on first use and kept, not rebuilt at every change.

### Requirement 14: Offline only, ready for multiplayer

**User Story:** As the developer, I want multiplayer to be a later addition and not a rewrite.

#### Acceptance Criteria

1. IN Match_Mode, THE Transformation SHALL be disabled: T SHALL do nothing and the player SHALL stay the soldier. THE mode SHALL declare this through one flag.
2. `ActorSnapshot` SHALL carry `form` (Form_Id) and `motion` (Motion_Phase or an empty string) so that a remote character can be drawn from a snapshot alone. The existing remote and NPC feeds SHALL set `form` to `soldier` and `motion` to an empty string.
3. THE Form_Spec data SHALL use integers or fixed decimals that can be turned into integer rule numbers later (millimetres, ticks). Nothing in a Form_Spec SHALL depend on the machine.
4. THIS feature SHALL NOT change `match-app`, `net-client`, `match-server`, the wire format or the rules fingerprint. A short section of design.md SHALL list what the multiplayer step adds.

### Requirement 15: Quality of the implementation

**User Story:** As the developer, I want the new code to keep the project's rules.

#### Acceptance Criteria

1. Simulation code (`sim`) SHALL use no wall-clock time, no unseeded randomness and no DOM. Time SHALL be counted in Fixed_Steps.
2. Dependencies SHALL point inward: `sim` and `contracts` SHALL NOT import `three` or `@game2/creatures`. Only `client-web` SHALL import `@game2/creatures`.
3. THE new code SHALL pass `pnpm build` and `pnpm lint` for every changed package.
4. WHILE flying near the NPC with the terrain and the environment on, THE frame time SHALL stay within 10 percent of the frame time with the soldier, measured in the same place.
5. THE Playwright run of the final task SHALL show: the transformation both ways, a takeoff, flapping, gliding, a dive that hits the NPC and takes health from it, a landing, and a refused change back inside a narrow place or a clear reason why that could not be tested.
6. NEW third-party dependencies SHALL be avoided. If one is needed it SHALL have an exact pinned version.

### Requirement 16: Assets and credits

**User Story:** As the developer, I want the eagle model to be part of the normal asset flow and properly credited.

#### Acceptance Criteria

1. `pnpm assets:prepare` SHALL validate the eagle source folder named in Forms_Config and copy the glTF, its binary, its textures and its license into `packages/client-web/public/assets/animals/<name>`. IF a file is missing, THEN the command SHALL fail with the missing path and write nothing for that step.
2. THE root `.gitignore` SHALL un-ignore `/assets/animals/` so that the sources `assets:prepare` needs can be committed (the project owner decides when to commit).
3. `CREDITS.md` SHALL list the eagle (it already does) and the page SHALL show the credit in the existing Credits panel with the text of the model's license.
4. IF the eagle model fails to load at runtime, THEN the game SHALL show a HUD warning, keep the Soldier_Form and ignore T.
