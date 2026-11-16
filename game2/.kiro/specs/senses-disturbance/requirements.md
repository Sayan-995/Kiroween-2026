# Requirements Document

## Introduction

Avoidance has to be predictable to be fun. This spec gives the island shared senses (noise, visibility, scent, territory) and an island-wide Disturbance_Level, following "Avoidance" in #[[file:game2/docs/game-design.md]]. Wildlife, the rival and later the guardian use these senses instead of seeing through walls or spawning at random. The rules side is the Expedition_Module `senses` (package `@game2/mod-senses`).

It builds on `expedition-core` (Pose_Samples, `core/weapon-action`), `polyfork-assets` (cover Placements), `interaction-inventory` (lantern, thrown Items) and `party-roles` (slow walk).

Out of scope: how each creature reacts to what it senses (`wildlife`, `rival-expedition`), and weather effects on the senses (`weather-tide` changes the multipliers this spec defines).

## Glossary

- **Noise_Event**: A sound at a Centimetre_Position with a Loudness and a duration in ticks, emitted as `senses/noise`.
- **Loudness**: A whole number from 0 to 100. The Hearing_Radius of a Noise_Event is Loudness × 50 cm (so 100 is heard 50 m away) before multipliers.
- **Noise_Table**: The config that maps actions to Loudness: slow walk 5, walk 15, sprint 35, landing from a jump 25, breaking a door 70, firing the rifle 100, a flare 100, ancient machinery 60 (sustained while it runs).
- **Visibility**: A whole number from 0 to 1000 for each Party_Member each tick: how easy the member is to see.
- **Cover_Volume**: A Placement tagged `cover` (bushes, ferns, reeds, ruin interiors) with a radius. Standing inside one lowers Visibility.
- **Light_Source**: A lantern, a torch, a fire or a flare at a position. It raises the Visibility of members near it.
- **Scent_Mark**: A point dropped along a member's path while they carry bait, are `bleeding`, or carry a scented plant. It has a strength that decays each tick.
- **Territory**: An area in the Zone_Config's companion file `config/expedition/territories.json`: a polygon, a species and a kind (`nest`, `feeding`, `hunting`, `water`).
- **Disturbance_Level**: A whole number from 0 to 1000, shared by the whole island.
- **Disturbance_Band**: `calm` (0 to 249), `uneasy` (250 to 499), `agitated` (500 to 749), `enraged` (750 to 1000).
- **Perception_Query**: The read-only query other modules use to ask what a listener at a position can hear, see and smell.
- **Sense_Profile**: A listener's settings: hearing multiplier, sight range and field of view, scent range.

## Requirements

### Requirement 1: Noise

**User Story:** As a player, I want my actions to make sounds that animals react to, so that moving carefully pays off.

#### Acceptance Criteria

1. THE senses module SHALL emit Noise_Events for party movement every 30 ticks from the Pose_Sample (slow walk, walk or sprint by flags and speed) at the member's position, with the Loudness from the Noise_Table.
2. THE senses module SHALL emit a Noise_Event with Loudness 100 for every `core/weapon-action` of kind `shot`.
3. OTHER modules SHALL emit Noise_Events for their own actions (breaking a door, machinery, a thrown stone landing, a trap firing) by emitting `senses/noise-requested`.
4. THE Noise_Table SHALL be config, validated at load, and SHALL NOT be hard-coded in other modules.
5. Noise SHALL NOT pass through walls in the MVP, except that a Noise_Event inside an `interior` Zone polygon SHALL have its Hearing_Radius halved outside that polygon.

### Requirement 2: Visibility

**User Story:** As a player, I want to hide in plants and darkness, so that I can avoid danger without fighting.

#### Acceptance Criteria

1. THE senses module SHALL compute each Party_Member's Visibility every 6 ticks from: a base of 600, movement (slow walk ×0.6, sprint ×1.4), Cover_Volumes (×0.3 inside), Light_Sources within their radius (×1.6, not combined above ×1.6), and the light level from `weather-tide` (×0.5 at night or in storm).
2. Multipliers SHALL be whole parts per thousand and SHALL be applied with integer maths, clamped to 0 to 1000.
3. THE Perception_Query SHALL report a member as seen by a listener when the member is within the Sense_Profile's sight range scaled by Visibility, inside the field of view, and not inside a Cover_Volume that lies between them (a 2D segment test against cover circles).
4. THE HUD SHALL show a small Visibility indicator (an eye icon with three levels).

### Requirement 3: Scent

**User Story:** As a player, I want bait and blood to attract animals, so that I can lure them or be tracked by them.

#### Acceptance Criteria

1. WHILE a member carries bait, is `bleeding` or carries a scented plant, THE senses module SHALL drop a Scent_Mark every 60 ticks at the member's position with a strength from config.
2. A thrown bait Item SHALL create a strong Scent_Mark where it lands.
3. Scent_Marks SHALL lose strength each second. The rain multiplier from `weather-tide` SHALL make them decay faster. A mark with strength 0 SHALL be removed.
4. THE senses module SHALL keep at most a configured number of Scent_Marks (default 256), removing the weakest first.
5. THE Perception_Query SHALL return the strongest Scent_Mark within the Sense_Profile's scent range.

### Requirement 4: Territory

**User Story:** As a player, I want animals to live in places I can learn, so that encounters are not random.

#### Acceptance Criteria

1. THE territories file SHALL be versioned, validated at load and hashed into the Event_Log header together with the Zone_Config.
2. THE senses module SHALL emit `senses/territory-entered` and `senses/territory-left` when a Party_Member crosses a Territory edge.
3. Territories SHALL be visible on the Journal map once the party has seen the species there (an event from `wildlife`).

### Requirement 5: Disturbance level

**User Story:** As a player, I want reckless play to make the island more dangerous, so that speed against safety is my choice.

#### Acceptance Criteria

1. THE Disturbance_Level SHALL start at 0.
2. IT SHALL rise by config amounts on these events: a trap triggered, an animal injured, a rifle shot or a flare, damage to a ruin, and every 10 seconds a member spends inside a guarded Territory or Zone.
3. IT SHALL fall by 1 every 5 seconds while no rise happened for 60 seconds, and SHALL never fall below the floor of its current match phase (set by `match-flow`).
4. WHEN it crosses into another Disturbance_Band, THE senses module SHALL emit `senses/disturbance-band-changed` with the old and new band.
5. THE HUD SHALL show the Disturbance_Band through ambient cues (bird calls stop at `agitated`, distant animal calls at `enraged`) and a small meter in the Journal.
6. OTHER modules SHALL read the Disturbance_Level only through the Perception_Query or the band event.

### Requirement 6: Perception query

**User Story:** As a feature developer, I want one way to ask what a creature senses, so that every agent follows the same rules.

#### Acceptance Criteria

1. THE Perception_Query SHALL take a listener position, heading and Sense_Profile, and SHALL return the Noise_Events heard this tick (with source position and Loudness after multipliers), the Party_Members seen, the strongest Scent_Mark in range, and the current Disturbance_Band.
2. THE Perception_Query SHALL be pure and deterministic and SHALL use integer maths only.
3. THE Perception_Query SHALL never report a Party_Member who is outside every sense range, so that no agent knows positions it could not sense.

### Requirement 7: Verification

**User Story:** As a developer, I want the senses tested, so that players can trust them.

#### Acceptance Criteria

1. Property tests SHALL show that the Hearing_Radius never exceeds Loudness × 50 cm times the largest multiplier, and that a member outside every range is never perceived.
2. Property tests SHALL show that Visibility stays within 0 to 1000 and that cover always lowers it.
3. Tests SHALL show the Disturbance_Level rising on each listed event, falling when calm, and never going below the phase floor.
4. A debug overlay (F8) SHALL draw Hearing_Radius circles of recent Noise_Events, Cover_Volumes, Scent_Marks and Territories, and a browser check SHALL use it to show that a rifle shot is heard 50 m away and slow walking only 2.5 m away.
