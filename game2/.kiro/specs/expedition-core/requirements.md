# Requirements Document

## Introduction

`game2` changes from a battle royale shooter into the cooperative expedition game described in #[[file:game2/docs/game-design.md]]. The roadmap is in #[[file:game2/docs/expedition-roadmap.md]].

This spec builds the foundation that every other expedition spec plugs into. It delivers:

- A pure, deterministic rules engine (`@game2/expedition`) that holds the match state, accepts commands, appends events to a log and rebuilds the state from that log.
- A module registry, so that each feature (wildlife, traps, puzzles and the rest) is an optional module that depends only on `contracts`.
- The island zones (Shipwreck Cove, Tidal Shrine, Jungle Observatory, Cliff Settlement, the true vault and the decoy vault) placed on the existing terrain.
- The bridge that runs the engine inside the existing client loop, and the rename of the game.

Everything from `shooter-roam-terrain` stays as it is: the terrain, Rapier collision, Player_Sim movement, the first-person camera, the arms and M16 viewmodel, the weapon sim, the HUD and the prepare tool. This spec adds to them and removes nothing except the battle royale wording.

Out of scope: any feature module (they have their own specs), Polyfork models (`polyfork-assets`), networking (`multiplayer-rooms`).

## Glossary

- **Expedition_Engine**: The rules engine in the new package `@game2/expedition`. Pure TypeScript, no DOM, no Three.js, no Rapier.
- **Match**: One running game on one island, with its own Expedition_Engine, PhysicsWorld and Event_Log. Later the same thing is a networked room.
- **Match_Config**: The validated, JSON-serialisable settings a Match starts from: seed, party size, party members, enabled modules, zone config version and tuning values.
- **Party_Member**: A player or AI-controlled character in the party. It has a stable id and a role (roles come from `party-roles`).
- **Rule_Tick**: One step of the Expedition_Engine. It runs once per movement Fixed_Step (60 Hz by default), after Player_Sim.
- **Rule_Integer**: A safe integer (`Number.isSafeInteger`). Every number in the Match_State is a Rule_Integer.
- **Centimetre_Position**: A position in whole centimetres (`{ x, y, z }`, Rule_Integers). The engine never stores metres.
- **Pose_Sample**: A Party_Member's position as a Centimetre_Position and heading in whole milliradians, taken from Player_Sim at the end of a Fixed_Step.
- **Command**: A request from a Party_Member or the client, for example "interact with object 12". It names an actor, a type and a payload.
- **Rejection**: The answer to a Command that fails validation. It has a reason code and is never logged.
- **Domain_Event**: A fact the engine accepted, for example `inventory/picked-up`. Only Domain_Events change the Match_State.
- **Event_Log**: The append-only record of a Match: a header, then one Tick_Record per Rule_Tick.
- **Tick_Record**: The Pose_Samples, accepted Commands and Domain_Events of one Rule_Tick.
- **Log_Store**: The port that stores and streams an Event_Log. The first adapter keeps it in memory.
- **Match_State**: The state derived from the Event_Log. It has a core part and one slice per module.
- **State_Hash**: SHA-256 of the canonical JSON of the Match_State.
- **Expedition_Module**: A feature plugged into the engine through the module port: its own state slice, Command validators, event reducers, Tick_Systems and observers.
- **Module_Registry**: Builds an Expedition_Engine from a list of Expedition_Modules after checking ids, dependencies and event names.
- **Tick_System**: A module function that runs every Rule_Tick (or every N ticks) and returns Domain_Events. It never changes state directly.
- **Observer**: A module function that reacts to a Domain_Event within the same Rule_Tick and may return follow-up Domain_Events.
- **Rule_Rng**: The seeded random number generator of a Match. Its state is part of the Match_State.
- **Zone**: A named area of the island, given as a polygon in the XZ plane (centimetres).
- **Point_Of_Interest**: A named point inside a Zone where gameplay objects are placed, for example the shrine door.
- **Zone_Config**: The versioned file `config/expedition/zones.json` that holds the Zones and Points_Of_Interest.
- **Presentation_Observer**: Client code that turns Domain_Events into pictures, sounds and HUD messages. It never changes the Match_State.

## Requirements

### Requirement 1: The game becomes the expedition game

**User Story:** As the project owner, I want `game2` to present itself as the expedition game while keeping what is built, so that the new work starts from a playable base.

#### Acceptance Criteria

1. THE `game2/README.md`, the page title and the HUD SHALL name the game "Astrolabe Island" and SHALL describe it as a cooperative first-person expedition game. The words "battle royale" SHALL NOT appear in user-facing text.
2. THE terrain, collision, movement, first-person camera, viewmodel, weapon, HUD, debug panel (F3), collision overlay (F4) and credits panel from `shooter-roam-terrain` SHALL keep working with unchanged behaviour.
3. THE `shooter-roam-terrain` spec SHALL stay in place as the base spec. THE README SHALL link `docs/game-design.md` and `docs/expedition-roadmap.md`.
4. THE existing `build`, `lint` and `test` scripts SHALL pass after this spec, with the new package included.

### Requirement 2: Expedition package and dependency rules

**User Story:** As a developer, I want the rules in their own pure package, so that a server can run the same rules later.

#### Acceptance Criteria

1. THE Game2_Workspace SHALL contain a new package `@game2/expedition` that depends on `@game2/contracts` and on no other workspace package.
2. THE `@game2/expedition` package SHALL NOT import Three.js, Rapier, `@gltf-transform/*`, any DOM global, `Date`, `performance` or `Math.random`. A lint rule SHALL enforce this.
3. THE expedition types and ports (Command, Rejection, Domain_Event, Tick_Record, Event_Log header, Log_Store, Expedition_Module, Rule_Rng, Pose_Sample, Centimetre_Position, Zone and Point_Of_Interest) SHALL be defined in `@game2/contracts`.
4. EACH Expedition_Module package SHALL depend only on `@game2/contracts` (and on pinned third-party libraries). No module SHALL import `@game2/expedition` or another module.
5. THE package SHALL contain no module-level mutable state, and the existing lint rule for this SHALL cover it.
6. EVERY new third-party dependency SHALL be pinned to an exact version looked up at implementation time.

### Requirement 3: Match creation

**User Story:** As a developer, I want a match to start from one validated config, so that the same config always gives the same match.

#### Acceptance Criteria

1. THE Expedition_Engine SHALL be created from a Match_Config, a Zone_Config and a list of Expedition_Modules through a factory, and SHALL return a Result with errors that name the bad field.
2. THE Match_Config SHALL contain a seed (an unsigned 32-bit Rule_Integer), a party size from 1 to 4, the Party_Members (id, kind `human` or `ai`, role id), the enabled module ids with their versions, and the Zone_Config version.
3. IF the party size does not equal the number of Party_Members, or two Party_Members share an id, THEN THE factory SHALL return an error and SHALL NOT create the engine.
4. THE seed SHALL be chosen outside the engine, for example by the client from `crypto.getRandomValues` or from a seed text hashed with SHA-256, and SHALL be written in the Event_Log header.
5. THE Match_Config SHALL be serialisable to JSON and back without change.

### Requirement 4: Integer rule state

**User Story:** As a developer, I want the rules to use whole numbers only, so that every machine computes the same match.

#### Acceptance Criteria

1. EVERY number in the Match_State, in Command payloads and in Domain_Event payloads SHALL be a Rule_Integer. Positions SHALL be Centimetre_Positions, headings whole milliradians, durations whole Rule_Ticks, and chances whole parts per thousand.
2. THE engine SHALL check every Domain_Event payload before it is applied. IF a payload contains a number that is not a Rule_Integer, THEN THE engine SHALL reject that event with an error that names the event type and the field.
3. THE engine SHALL provide integer helpers for squared distance, point-in-polygon and clamping, so that modules do not need floating-point maths. Values that can exceed the safe integer range SHALL use `bigint` internally and SHALL be stored as strings.
4. THE Pose_Sample conversion from Player_Sim metres to centimetres SHALL round to the nearest centimetre, with halves away from zero, and SHALL be the only place where floats enter the rules.

### Requirement 5: Commands and validation

**User Story:** As a player, I want invalid actions refused with a reason, so that I understand why nothing happened.

#### Acceptance Criteria

1. THE engine SHALL accept Commands through `submit(command)` and SHALL process them at the next Rule_Tick, in the order received.
2. EACH Command SHALL pass a chain of validators: the core validators (known type, known actor, actor allowed to act) first, then the validators of the module that owns the Command type.
3. WHEN a validator refuses a Command, THE engine SHALL return a Rejection with a reason code and a short message, SHALL stop the chain, and SHALL NOT write the Command or anything about it to the Event_Log.
4. WHEN a Command is accepted, THE owning module SHALL turn it into one or more Domain_Events. THE Command and its Domain_Events SHALL be written to the Tick_Record of that Rule_Tick.
5. THE Command type name SHALL be `<module id>/<name>`, and only the module with that id SHALL handle it.

### Requirement 6: Rule tick order

**User Story:** As a developer, I want a fixed order of work inside each tick, so that results never depend on timing.

#### Acceptance Criteria

1. EACH Rule_Tick SHALL run in this order: record the Pose_Samples, process the queued Commands, run the Tick_Systems, apply the Domain_Events, run the Observers on the new events, and repeat the observer step for follow-up events.
2. THE Tick_Systems SHALL run in ascending order of their declared order number, then module id, then system name.
3. A Tick_System MAY declare a period N (whole ticks). It SHALL then run only on ticks where the tick number modulo N equals its declared phase.
4. THE observer step SHALL repeat at most 8 times in one Rule_Tick. IF follow-up events are still produced after 8 rounds, THEN THE engine SHALL stop the Match with an error that names the modules involved.
5. Tick_Systems and Observers SHALL receive a read-only view of the Match_State and SHALL return Domain_Events. THE engine SHALL freeze the state it hands out, so that a write attempt throws.

### Requirement 7: Event log and replay

**User Story:** As a developer, I want the log to be the source of truth, so that a match can be replayed, checked and later shared over the network.

#### Acceptance Criteria

1. THE Event_Log SHALL start with a header that contains `logFormatVersion` (1), the Match_Config, the Zone_Config version and hash, and the module ids and versions in registry order.
2. AFTER the header, THE Event_Log SHALL contain one Tick_Record per Rule_Tick, in tick order, including ticks with no Commands or events.
3. THE engine SHALL write the Event_Log through the Log_Store port. THE first adapter SHALL keep it in memory, and reading SHALL return an async stream of Tick_Records, so that a long log is never loaded at once.
4. THE Expedition_Engine SHALL provide `replay(log)`. It SHALL rebuild the Match_State by applying the Domain_Events of every Tick_Record with the module reducers. It SHALL NOT run Tick_Systems or validators.
5. THE engine SHALL also provide `verify(log)`. It SHALL re-run the whole Match from the header, the Pose_Samples and the Commands, and SHALL report the first tick where the produced Domain_Events differ from the logged ones.
6. IF the header's `logFormatVersion`, a module version or the Zone_Config hash does not match the running code, THEN `replay` and `verify` SHALL refuse the log with an error that names the mismatch.
7. WHEN the log layout changes, THE change SHALL increase `logFormatVersion`. WHEN a module changes the meaning of its events, THE change SHALL increase that module's version.
8. THE engine SHALL compute a State_Hash with a maintained canonical JSON library and `@noble/hashes` SHA-256, and SHALL be able to compute it at any tick.

### Requirement 8: Pose samples from movement

**User Story:** As a developer, I want the rules to see the characters through recorded samples, so that replay does not need the physics engine.

#### Acceptance Criteria

1. AT each Rule_Tick, THE client bridge SHALL pass one Pose_Sample per human Party_Member, taken from the Player_State produced in the same Fixed_Step.
2. THE engine SHALL write the Pose_Samples into the Tick_Record and SHALL read party positions only from them.
3. THE Pose_Sample SHALL also carry the movement facts the rules need: grounded flag, horizontal speed in centimetres per second (a Rule_Integer), the sprint flag of the Input_Frame, and the slow-walk flag once `party-roles` adds it to the Input_Frame (false until then).
4. IF a Pose_Sample is missing for a human Party_Member, THEN THE engine SHALL reuse that member's previous sample and SHALL mark it `stale` in the Tick_Record.

### Requirement 9: Seeded randomness

**User Story:** As a developer, I want randomness that replays the same way, so that wildlife and rivals can vary between matches without breaking replay.

#### Acceptance Criteria

1. THE Rule_Rng SHALL be built on the pinned `pure-rand` library and seeded from the Match_Config seed.
2. THE Rule_Rng state SHALL be stored in the Match_State, so that replay and verify continue the same sequence.
3. Modules SHALL draw random values only through the Rule_Rng given in their context. Each draw SHALL return a Rule_Integer in a given range.
4. EACH module SHALL get its own stream, derived from the Match seed and the module id, so that adding a draw in one module does not change another module's draws.

### Requirement 10: Module registry

**User Story:** As a developer, I want features to plug in and out, so that the core stays small and a broken feature can be switched off.

#### Acceptance Criteria

1. AN Expedition_Module SHALL declare an id, a version (a Rule_Integer), the ids of the modules it depends on, its initial state slice, its Command handlers and validators, its event reducers, its Tick_Systems and its Observers.
2. THE Module_Registry SHALL refuse to build an engine when two modules share an id, a dependency is missing, the dependencies form a cycle, or two modules declare the same event type. The error SHALL name the modules.
3. THE Module_Registry SHALL order modules so that each one comes after its dependencies, and SHALL break ties by module id.
4. EACH module SHALL read and write only its own state slice through its reducers. It SHALL read other slices only through read-only queries that the other module exports in `contracts`.
5. THE engine SHALL run with zero modules. The match then has only the core state (tick, party, zones, Rule_Rng).

### Requirement 11: Island zones on the existing terrain

**User Story:** As a level designer, I want the expedition locations placed on the terrain we already have, so that the island needs no new terrain.

#### Acceptance Criteria

1. THE Zone_Config SHALL define these Zones: `shipwreck-cove` (camp and spawn), `tidal-shrine`, `jungle-observatory`, `cliff-settlement`, `true-vault` and `decoy-vault`. Each Zone SHALL be a simple polygon in centimetres with 3 to 64 corners.
2. EACH Zone SHALL have named Points_Of_Interest with a Centimetre_Position. `shipwreck-cove` SHALL have a `spawn` point and a `camp` point.
3. THE positions SHALL be chosen by a script on the real Collision_File (downward raycasts and slope checks, like the existing spawn spike). `cliff-settlement` SHALL contain the `Haven_3` building cluster. Every Point_Of_Interest SHALL be on walkable ground or marked `elevated`.
4. THE Zone_Config SHALL be validated at load with `zod`. Zones SHALL NOT overlap, and every Point_Of_Interest SHALL lie inside its Zone. Errors SHALL name the Zone or point.
5. THE Zone_Config SHALL carry a `formatVersion` (1) and its SHA-256 SHALL be recorded in the Event_Log header.
6. WHEN a Party_Member's Pose_Sample moves into or out of a Zone, THE core SHALL emit `core/zone-entered` or `core/zone-left`.
7. THE existing `config/spawn.json` SHALL be replaced by the `spawn` point of `shipwreck-cove`. IF that point does not resolve with `resolveSpawn`, THEN THE client SHALL show a startup error that names it.

### Requirement 12: Client bridge and presentation

**User Story:** As a player, I want the rules to run inside the game I already have, so that I see their effects as I move.

#### Acceptance Criteria

1. THE client SHALL create one Match per page load. AFTER each Fixed_Step of Player_Sim and the weapon sim, it SHALL run one Rule_Tick with the Pose_Samples and the Commands collected since the previous tick.
2. THE existing weapon events (`shot`, `reload-start`, `reload-end`, `dry-fire`) SHALL be submitted as Commands of the core type `core/weapon-action`, so that later modules can react to them.
3. THE client SHALL pass new Domain_Events to the registered Presentation_Observers after each Rule_Tick. They SHALL NOT change the Match_State.
4. THE HUD SHALL show an expedition panel with the match time (minutes and seconds from the tick count) and the name of the Zone the player is in.
5. THE F3 debug panel SHALL also show the tick, the State_Hash of the last tick every 60 ticks, the number of events in the last tick and the last 10 event types.
6. THE F6 key SHALL show or hide a wireframe overlay of the Zones and Points_Of_Interest.
7. A Rejection SHALL appear as a short HUD message for 2 seconds.

### Requirement 13: Isolation and scale

**User Story:** As a developer, I want many matches in one process later, so that one server can host several rooms.

#### Acceptance Criteria

1. TWO Matches created in one process SHALL share no mutable state, and stepping them interleaved SHALL give the same Event_Logs as stepping each one alone.
2. THE Expedition_Engine SHALL receive its Log_Store and modules through its factory, and SHALL read nothing from module or global scope.
3. WITH zero modules and four Party_Members, one Rule_Tick SHALL take less than 0.5 ms on average over 3,600 ticks in Node on the development machine. The test SHALL report the measured value.

### Requirement 14: Verification

**User Story:** As a developer, I want automated proof that the core is deterministic, so that every later module can rely on it.

#### Acceptance Criteria

1. Property tests SHALL show that, for random Command and Pose_Sample sequences with a test module that draws random numbers, `verify` reports no difference, and `replay` gives the same State_Hash as the live engine.
2. Property tests SHALL show that rejected Commands never appear in the Event_Log.
3. Property tests SHALL show that the registry refuses duplicate ids, missing dependencies, cycles and duplicate event types.
4. Property tests SHALL show that the point-in-polygon helper agrees with a reference implementation for random polygons and points.
5. A test SHALL load the real Zone_Config and check that every Point_Of_Interest resolves with `resolveSpawn` on the real Collision_File.
