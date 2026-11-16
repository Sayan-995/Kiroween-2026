# Requirements Document

## Introduction

Traps in a deduction game have to be readable. Every trap goes through four stages (warning, trigger, reaction, consequence) and never kills instantly, as described under "Traps" in #[[file:game2/docs/game-design.md]]. This spec builds the trap framework and the four trap families of the first playable version: the pressure-plate corridor, the counterweight chamber, the tidal cave and the unstable cliff. The rules side is the Expedition_Module `traps` (package `@game2/mod-traps`).

It builds on `player-condition` (Harm), `party-roles` (Capability_Check, Role_Abilities), `senses-disturbance` (Noise_Events, Disturbance_Level), `interaction-inventory` (Items as weights, Hold_Actions) and `polyfork-assets` (Binding_Keys, Movable_Colliders). The tidal cave uses the water level from `weather-tide` (a constant until that spec exists).

Out of scope: the rotating passage, dart or blade mechanisms, toxic spores, quicksand and deception traps (`post-mvp-content`).

## Glossary

- **Trap**: An entity defined in `config/expedition/traps.json` with a family, a Zone, Binding_Keys for its parts, its stage settings and its solutions.
- **Trap_Family**: The behaviour type of a Trap, chosen by id from a registry: `pressure-plates`, `counterweight`, `tidal-cave`, `unstable-cliff`.
- **Trap_Stage**: `dormant`, `warned` (noticed by a member), `triggered`, `reaction` (the window to respond), `resolved` (consequence applied, or avoided), `disarmed`.
- **Warning_Cue**: Something a member can notice before the trigger: a dust-free tile, holes in a wall, a skeleton, wall marks of old water levels, falling pebbles or cracking sounds.
- **Notice**: When a member looks at a Warning_Cue within its notice range for its notice ticks, the Trap becomes `warned` for the party and a Journal entry is added. `history` specialists notice faster and from further away.
- **Reaction_Window**: The ticks between the trigger and the consequence in which members can respond, scaled by party size (generous solo, shorter for four).
- **Consequence**: What the Trap costs: lost time, Harm, damaged Equipment (charges lost), a member separated behind a closed door, a closed route (a navigation Blocker), a Disturbance rise, or rival progress.
- **Solution**: A way to get past a Trap without the Consequence: an action, a Capability, a Role_Ability or an Item.

## Requirements

### Requirement 1: Trap framework

**User Story:** As a level designer, I want every trap built on the same four stages, so that players learn one language for danger.

#### Acceptance Criteria

1. EACH Trap SHALL go through the Trap_Stages in order. A Trap SHALL NOT apply a Consequence without a `triggered` stage and a Reaction_Window of at least the family's minimum ticks.
2. EVERY Trap SHALL have at least one Warning_Cue that can be noticed before the trigger, placed within 10 m before the trigger point along the expected approach.
3. THE Reaction_Window SHALL be scaled by party size from config, using the Timing-window row of the puzzle scaling table.
4. A Consequence SHALL NOT take a member from full Health to Incapacitated. Harm from traps SHALL be at most 40 per Consequence.
5. EACH stage change SHALL emit a Domain_Event (`traps/warned`, `traps/triggered`, `traps/resolved`, `traps/disarmed`) with the Trap id.
6. A triggered Trap SHALL emit a Noise_Event and raise the Disturbance_Level by its config amount.
7. Trap definitions SHALL be validated at load: every Binding_Key exists, every Solution names a known action, and every family's required parts are present.

### Requirement 2: Pressure-plate corridor

**User Story:** As a player, I want a corridor I can cross by reading it, so that observation beats luck.

#### Acceptance Criteria

1. THE corridor SHALL be a grid of plates (Placements bound to plate ids). A seeded set of plates SHALL be safe, drawn with the Rule_Rng from patterns in the content file, so that each match differs.
2. THE Warning_Cues SHALL be dust-free tiles on unsafe plates, holes in the walls and skeleton positions.
3. Stepping on an unsafe plate SHALL trigger the Trap: the trapdoor pit opens under that plate after a Reaction_Window. A member who leaves the plate in time takes no Harm. Otherwise the member falls into the pit, takes Harm and must climb out by a ladder that adds lost time.
4. Solutions: the Archaeologist's Role_Ability or `history` reading the ceremonial walking pattern (it marks the safe plates); the Pathfinder crossing on overhead supports with the launcher; the Vanguard bracing one row of plates; placing weighted Items on unsafe plates, which keeps them pressed and safe to cross after.

### Requirement 3: Counterweight chamber

**User Story:** As a player, I want taking the prize to have a cost that we can plan around, so that greed is a choice.

#### Acceptance Criteria

1. THE chamber SHALL hold an artifact on a pedestal. Lifting it without a replacement SHALL trigger the Trap: the doors start to close (Movable_Colliders) and the ceiling lowers over the Reaction_Window.
2. THE Warning_Cues SHALL be the pedestal's scale marks, a carved weight symbol, and gaps in the ceiling.
3. Solutions: putting an Item of the right weight class on the pedestal in the same tick the artifact is lifted (two members, or one member swapping the Items in hand); a Vanguard Brace on the door; jamming the gears with a mechanical action (`mechanics`); splitting the party between the artifact and a release lever; leaving through a maintenance tunnel that `traversal` reveals.
4. Consequence: a member left inside is separated behind a closed door until a lever outside is pulled or the door reopens after 60 seconds, and takes Harm if the ceiling reaches them.

### Requirement 4: Tidal cave

**User Story:** As a player, I want a cave that floods with the tide, so that timing and reading the walls matter.

#### Acceptance Criteria

1. THE cave's water level SHALL follow the `weather-tide` water level plus the cave's offset. THE Warning_Cues SHALL be wall marks of earlier water levels and the sound of rushing water before a rise.
2. WHILE the water inside the cave is above a member's chest height, THE member SHALL lose breath, then take Harm every 2 seconds.
3. Solutions: entering at low tide (the Professor's analysis gives the exact time, `kit` gives a range); opening a drainage grate with a `mechanics` Hold_Action that lowers the cave offset; taking a longer elevated path along ledges (`traversal`).
4. Rising water SHALL change the cave's Nav_Mesh areas so that crocodiles can enter it when it is flooded.

### Requirement 5: Unstable cliff

**User Story:** As a player, I want a cliff path that punishes haste, so that moving carefully is rewarded.

#### Acceptance Criteria

1. THE cliff path SHALL have a Stress value that rises when members sprint, land from jumps, fight, carry heavy Items or make Noise_Events of Loudness 60 or more on it.
2. THE Warning_Cues SHALL be dust puffs, falling pebbles and cracking sounds, starting at half the Stress limit.
3. WHEN Stress reaches its limit, a rockfall SHALL start: rocks fall along a marked lane after the Reaction_Window. Members in the lane take Harm, and the rockfall leaves debris that closes the short route (a Blocker) and may open a debris bridge to another area (a Nav_Link turned on by Binding_Key).
4. Stress SHALL fall slowly when nothing adds to it.
5. Solutions: slow walking, carrying heavy Items around another way, or a Pathfinder rope line that lets members cross without adding Stress.

### Requirement 6: Party-size variants and fallback

**User Story:** As a player in a small party, I want traps that I can solve alone, so that solo play is fair.

#### Acceptance Criteria

1. EVERY Trap SHALL have at least one Solution that a solo player with the AI companion can perform.
2. Two-person Solutions SHALL have a solo alternative (an Item, a winch Placement or the companion's "operate this mechanism" command).
3. WHEN a member who is part of an active Reaction_Window disconnects (from `multiplayer-rooms`), THE Trap SHALL extend the window by its fallback ticks instead of applying the Consequence early.

### Requirement 7: Presentation

**User Story:** As a player, I want to see and hear the trap stages clearly, so that I always know what happened.

#### Acceptance Criteria

1. THE client SHALL animate trap parts from rule state (plates sinking, doors closing, ceiling lowering, water rising, rocks falling) and SHALL update their Movable_Colliders before each Player_Sim step.
2. EACH stage SHALL have a distinct sound. The trigger SHALL be loud and clear.
3. A noticed Warning_Cue SHALL get a short highlight and a Journal entry.

### Requirement 8: Verification

**User Story:** As a developer, I want trap fairness proved, so that no player dies without a chance.

#### Acceptance Criteria

1. Property tests SHALL show that for every Trap and random member actions, no Consequence happens without a preceding trigger and a full Reaction_Window, and no trap Harm exceeds 40.
2. Property tests SHALL show that every Trap has a Solution available to every party size from 1 to 4.
3. Scripted headless tests SHALL cross each Trap once by each of its Solutions without a Consequence, and once by triggering it.
4. A browser check SHALL record each trap's four stages.
