# Requirements Document

## Introduction

The island changes during a match: the tide rises and falls, and the weather turns once from clear to storm. These changes drive wildlife, flood the tidal cave, wash out scent and reveal hidden inscriptions, as described under "Match structure" and "System interactions" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `weather` (package `@game2/mod-weather`).

It builds on `expedition-core` and `senses-disturbance` (multipliers for light, rain and noise). The terrain has no water mesh. The lowest terrain point is about -17.9 m. This spec adds the sea and the inland water as client-drawn surfaces whose heights come from rule state.

Out of scope: day and night cycles longer than one match (a match lasts 20 to 30 minutes and has a fixed time of day per Weather_Script), and snakes and fireflies (`post-mvp-content`).

## Glossary

- **Tide_Curve**: A piecewise-linear table of (tick within the cycle, water level in centimetres) points. The Water_Level between points is found by integer interpolation.
- **Tide_Cycle**: The length of one tide period in ticks (default 8 minutes).
- **Water_Level**: The sea's height in centimetres at the current tick.
- **Water_Body**: A config polygon with a base height and an offset from the Water_Level (the sea, the tidal shrine pools, the tidal cave, a river). Its surface height is the Water_Level plus its offset, but not below its base.
- **Weather_State**: `clear`, `overcast`, `rain`, `storm`.
- **Weather_Script**: The match's weather plan: a start state, one transition window (earliest and latest tick), the target state, and the time of day.
- **Weather_Effects**: The multipliers this module publishes for other modules: light level, rain (scent decay), noise masking, sight range.
- **Rain_Reveal**: A Placement with a Binding_Key whose inscription becomes readable while it is wet (during and for 2 minutes after rain).

## Requirements

### Requirement 1: Tide

**User Story:** As a player, I want a tide I can predict, so that I can plan when to enter the cave.

#### Acceptance Criteria

1. THE Water_Level SHALL follow the Tide_Curve, repeating every Tide_Cycle, with a start phase drawn with the Rule_Rng at match start.
2. THE Tide_Curve SHALL use integers only. Interpolation SHALL round toward the lower point's value.
3. THE weather module SHALL emit `weather/water-level-changed` every time the Water_Level changes by 5 cm or more, and `weather/tide-turned` at each high and low point.
4. EACH Water_Body's surface height SHALL be published through a read-only query for `navigation`, `wildlife` and `traps`.
5. THE tide wall marks in the tidal shrine and cave SHALL match the Tide_Curve's high point and the levels from the last three cycles of the content file.

### Requirement 2: Water surfaces

**User Story:** As a player, I want to see the sea and the pools rise and fall, so that the tide is visible.

#### Acceptance Criteria

1. THE client SHALL draw each Water_Body as a flat surface at its height, with a simple animated water material. THE sea SHALL extend past the terrain edge to the horizon.
2. THE surface height SHALL follow the rule state, interpolated between updates.
3. THE player SHALL be able to wade in shallow water and swim in deep water: below chest height the Movement_Modifier is 700; above it Player_Sim switches to a swim mode with no jump, slow vertical control and buoyancy, added as a new Player_Sim option that leaves land movement unchanged.
4. THE water surfaces SHALL NOT be part of the collision mesh.

### Requirement 3: Weather transition

**User Story:** As a player, I want the weather to turn during the match, so that the island escalates.

#### Acceptance Criteria

1. THE Weather_Script SHALL be chosen at match start from the content file with the Rule_Rng. THE MVP script SHALL go from `clear` to `storm` through `overcast` and `rain`.
2. THE transition SHALL start inside its window and SHALL take a configured number of ticks per step. `match-flow` SHALL be able to start it early by event (for example when the Astrolabe is taken).
3. EACH Weather_State change SHALL emit `weather/state-changed`.
4. THE Weather_Effects SHALL be: rain and storm multiply Scent_Mark decay by 3; storm halves the light level and sight range; rain and storm mask Noise_Events below Loudness 20 beyond 10 m.
5. Rain SHALL make Rain_Reveal inscriptions readable and SHALL raise the tidal cave's offset by a config amount.

### Requirement 4: Presentation

**User Story:** As a player, I want the storm to feel heavy, so that the escape is tense.

#### Acceptance Criteria

1. THE client SHALL change the sky colour, the fog distance, the sun light and the ambient sound by Weather_State, cross-fading over the transition.
2. Rain SHALL be drawn as particles around the camera, with at most a configured particle count.
3. Storm SHALL add lightning flashes and thunder at random render-time moments. These are presentation only and SHALL NOT change the rules.
4. THE client SHALL hide rain particles while the player is inside an `interior` Zone.

### Requirement 5: Verification

**User Story:** As a developer, I want the tide and weather tested, so that their timing is exact.

#### Acceptance Criteria

1. Property tests SHALL show that the Water_Level is always between the Tide_Curve's lowest and highest points and repeats exactly every Tide_Cycle.
2. Tests SHALL show the weather transition starting inside its window and the Weather_Effects published for each state.
3. A browser check SHALL show the sea at low and high tide (debug command to jump the tide) and the change from clear to storm.
