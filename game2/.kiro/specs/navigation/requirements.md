# Requirements Document

## Introduction

Animals, the AI companion and the rival explorer need to walk the island on their own. This spec gives them paths over the existing terrain and the placed Polyfork props, and moves them along those paths in whole centimetres inside the rules engine.

It builds on `expedition-core` (rules engine, Rule_Integers, event log) and `polyfork-assets` (Prop_Collision_File, Resolved_Placements, Movable_Colliders). The game design is in #[[file:game2/docs/game-design.md]].

Agents do not use Rapier at run time. Their positions are rule state. The navigation data is built once at build time from the same collision files the player collides with, so agents and players agree on where the ground and the walls are.

Out of scope: what agents decide to do (each agent's own spec), and the client's drawing of agents (`polyfork-assets` Asset_View).

## Glossary

- **Nav_Build_Tool**: The build-time script (`pnpm nav:build`) that turns the terrain and prop collision into a Nav_Mesh.
- **Nav_Mesh**: Walkable polygons with whole-centimetre corners, their neighbours and area tags. It is stored in a versioned Nav_File.
- **Nav_File**: The JSON manifest and binary file of a Nav_Mesh (format version 1), with SHA-256 hashes, read through the `ByteSource` port.
- **Area_Tag**: A tag on a Nav_Mesh polygon: `ground`, `shallow-water`, `deep-water`, `canopy`, `interior`, `steep`.
- **Nav_Link**: A one-way or two-way connection between polygons that are not adjacent: a jump-down, a climb, a canopy route for monkeys, a door.
- **Agent_Profile**: The movement settings of an agent kind: radius, height, speed in cm per tick, allowed Area_Tags and their costs, allowed Nav_Link kinds.
- **Path_Finder**: The port in `contracts` that returns a path between two Centimetre_Positions for an Agent_Profile.
- **Nav_Path**: The list of Centimetre_Positions an agent walks through.
- **Nav_Agent**: The rule-state record of a moving agent: position, heading, current Nav_Path, progress and Agent_Profile id.
- **Blocker**: A runtime change to the Nav_Mesh, for example a closed door, a rockfall or a flooded corridor, that turns polygons or Nav_Links on and off.

## Requirements

### Requirement 1: Build-time navigation mesh

**User Story:** As a developer, I want the navigation mesh made from the collision data, so that agents never walk through walls that block the player.

#### Acceptance Criteria

1. THE Nav_Build_Tool SHALL build the Nav_Mesh from the terrain Collision_File and the Prop_Collision_File with a maintained navigation mesh library pinned to an exact version. Pathfinding and mesh building SHALL NOT be hand-written. The library is chosen in a spike task that compares at least two candidates on the real files.
2. THE Nav_Build_Tool SHALL quantise every polygon corner to whole centimetres and SHALL write a Nav_File with `formatVersion` (1), the source collision hashes, the build settings, the polygon and Nav_Link counts, and the binary file's length and SHA-256.
3. WHEN the Nav_Build_Tool runs twice on the same inputs, THE outputs SHALL be byte-identical.
4. THE Nav_File reader SHALL check the version, the length and both hashes, and SHALL refuse a Nav_File whose source collision hashes differ from the loaded collision files.
5. THE Nav_Build_Tool SHALL tag polygons with Area_Tags from height and slope, from the Zones, from water volumes defined by `weather-tide`, and from canopy volumes in the Placement_File.
6. THE Nav_Build_Tool SHALL add Nav_Links from a config file `config/expedition/nav-links.json` (climbs, canopy routes, doors), each with a kind, two end points and a Binding_Key when a rule can switch it.

### Requirement 2: Path queries

**User Story:** As a feature developer, I want to ask for a path and get the same answer every time, so that agents replay exactly.

#### Acceptance Criteria

1. THE Path_Finder SHALL return a Nav_Path of Centimetre_Positions, or `no-path`, for a start, a goal and an Agent_Profile.
2. THE Path_Finder SHALL respect the profile's allowed Area_Tags and Nav_Link kinds and SHALL prefer cheaper areas by the profile's costs.
3. FOR the same Nav_Mesh, Blockers, start, goal and profile, THE Path_Finder SHALL return the same Nav_Path.
4. THE module that asks for a path SHALL record the resulting Nav_Path in a Domain_Event (`nav/path-planned`), so that `replay` never needs the Path_Finder.
5. THE Path_Finder SHALL limit each query to a configured number of search steps. IF the limit is hit, THEN it SHALL return `no-path` with the reason `budget`.
6. THE engine SHALL allow at most a configured number of path queries per Rule_Tick across all agents (default 4). Further requests SHALL wait for the next tick in a fair queue.

### Requirement 3: Agent movement in the rules

**User Story:** As a player, I want animals and characters to move smoothly and plausibly, so that I can read where they are going.

#### Acceptance Criteria

1. THE navigation module SHALL move each Nav_Agent along its Nav_Path by its profile speed in centimetres per tick, using integer maths only.
2. THE Nav_Agent's height SHALL follow the Nav_Mesh surface under it, with corners in whole centimetres.
3. WHEN two Nav_Agents would come closer than the sum of their radii, THE module SHALL slow the later one (by entity id) so that they do not overlap.
4. WHEN a Nav_Agent reaches the end of its path, THE module SHALL emit `nav/arrived`. WHEN it cannot continue because a Blocker appeared, it SHALL emit `nav/blocked`.
5. THE module SHALL update Nav_Agents at a configured period (default every 2 ticks) and the client SHALL interpolate their drawn position between updates.

### Requirement 4: Blockers

**User Story:** As a level designer, I want doors, rockfalls and flooding to change where agents can go, so that the world rules apply to everyone.

#### Acceptance Criteria

1. THE navigation module SHALL accept Blocker changes from other modules through Domain_Events that name a Binding_Key or a Zone polygon and turn polygons or Nav_Links on or off.
2. WHEN a Blocker changes, THE module SHALL re-plan the paths of Nav_Agents whose path crosses the changed area, within the per-tick query limit.
3. A closed `movable` door SHALL block its Nav_Link. An open one SHALL allow it.
4. THE `weather-tide` water level SHALL switch polygons between `ground`, `shallow-water` and `deep-water` as the level changes.

### Requirement 5: Debugging and verification

**User Story:** As a developer, I want to see the navigation data and trust it, so that agent bugs are quick to find.

#### Acceptance Criteria

1. THE F7 key SHALL show or hide an overlay of the Nav_Mesh, coloured by Area_Tag, with Nav_Links as arrows and every active Nav_Path as a line.
2. A headless test on the real files SHALL find paths between every pair of Zone `camp`-type points listed in a test table, and SHALL check that no path segment crosses the collision mesh at agent height.
3. Property tests SHALL show that the Path_Finder is deterministic and that Nav_Agents never move faster than their profile speed.
4. A benchmark SHALL report the average path query time on the real Nav_Mesh.
