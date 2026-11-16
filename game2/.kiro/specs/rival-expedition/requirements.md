# Requirements Document

## Introduction

A rival is also hunting the Astrolabe. In the first playable version this is one rival explorer who visits clue sites, can take an artifact before the party, leaves false markers, watches the party, can be trapped and traded with, and tries to steal the treasure during the escape. The rival follows the same world rules as the party. This follows "Rival expedition" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `rival` (package `@game2/mod-rival`).

It builds on `navigation`, `senses-disturbance` (the rival is seen and heard like a member, and senses the party the same way), `wildlife` (animals react to the rival), `traps` (the rival can trigger them), `puzzles-clues` (clue sites and artifacts) and `player-condition` (rival Harm and rescue). Its model is `npc.rival`.

Out of scope: a full rival team, forged maps, decoy chests and fake radio messages (`post-mvp-content`).

## Glossary

- **Rival**: An NPC Nav_Agent with Health, an Inventory, a Plan and a Sense_Profile. Not a Party_Member.
- **Rival_Plan**: The ordered list of clue sites the Rival intends to visit, drawn at match start with the Rule_Rng, and re-planned when the situation changes.
- **Site_Progress**: How far the Rival has got at each clue site. The Rival must stand at a Puzzle's parts for the needed ticks to make progress. It never gains a clue without visiting.
- **Rival_Artifact**: A Puzzle artifact the Rival has taken (for example the carved tablet of the Cliff Settlement). The party can get it back by trade, rescue, theft or confrontation.
- **False_Marker**: A Map_Marker or a signpost Placement the Rival leaves to mislead, with a real source the Archaeologist and Pathfinder abilities can reveal.
- **Watching**: The Rival following the party from cover at 30 to 60 m.
- **Trapped_Rival**: The Rival caught by a Trap, behind a closed door or Incapacitated. The party may rescue the Rival.
- **Deal**: An exchange offered by the Rival or the party: a Clue_Piece, a Rival_Artifact, an Item, or false information.
- **Attitude**: A Rule_Integer from -100 (hostile) to 100 (grateful) that the party's choices change.

## Requirements

### Requirement 1: Same world rules

**User Story:** As a player, I want the rival to play by the island's rules, so that beating it feels earned.

#### Acceptance Criteria

1. THE Rival SHALL move only as a Nav_Agent at human speeds and SHALL NEVER teleport.
2. THE Rival SHALL gain Site_Progress only while standing at the Puzzle parts for the needed ticks, at `kit` level times for every Capability.
3. THE Rival SHALL make Noise_Events, have Visibility and leave no Scent_Marks unless carrying Bait. Animals SHALL react to the Rival like to a member.
4. THE Rival SHALL trigger Traps by the same conditions as a member and SHALL take the same Consequences.
5. THE Rival SHALL know only what it sensed, what its Site_Progress gave it, and its starting knowledge from the content file.

### Requirement 2: Plan and progress

**User Story:** As a player, I want the rival to be a race, so that our route choice matters.

#### Acceptance Criteria

1. AT match start, THE Rival SHALL appear at a landing point outside `shipwreck-cove` after a delay from config, and draw its Rival_Plan with the Rule_Rng.
2. THE Rival SHALL visit its planned sites in order. A site the party has solved SHALL still give the Rival progress if the party left the artifacts in place.
3. WHEN the Rival reaches an artifact before the party, it SHALL take it (a Rival_Artifact). THE puzzle SHALL then need the artifact back from the Rival, and SHALL NOT become unsolvable.
4. THE Rival's progress SHALL be shown to the party only through what they observe: tracks, opened mechanisms, missing artifacts and the Rival itself.

### Requirement 3: Deception

**User Story:** As a player, I want the rival to try to mislead us, so that we have to check our information.

#### Acceptance Criteria

1. THE Rival SHALL leave up to a configured number of False_Markers along its route (default 2 per match), pointing away from sites it has not finished.
2. THE Archaeologist's "Read the stones" and a `history` inspection SHALL reveal a False_Marker's source. The Pathfinder's track reading SHALL show that tracks near it go the other way.

### Requirement 4: Watching and ambush

**User Story:** As a player, I want to feel watched, so that the rival is a presence and not just a timer.

#### Acceptance Criteria

1. AFTER the escalation phase starts, THE Rival SHALL spend part of its time Watching the party from cover.
2. A member who sees the Rival while Watching SHALL get a HUD cue and a Journal entry.
3. THE Rival MAY set up an ambush on the party's likely route by triggering a Trap (for example the unstable cliff rockfall) when the party is near. It SHALL NOT attack members directly with weapons in the MVP.

### Requirement 5: Trapped rival and deals

**User Story:** As a player, I want to choose whether to help my rival, so that cooperation is a real option.

#### Acceptance Criteria

1. WHEN the Rival becomes a Trapped_Rival, it SHALL call for help with a Noise_Event and SHALL offer a Deal when a member is within 5 m.
2. Rescuing the Rival SHALL raise Attitude. Leaving it SHALL lower Attitude, and it SHALL free itself after a config time.
3. A Deal SHALL be offered and accepted through `rival/deal-offered` and `rival/deal-accepted` with an Interaction menu. Deals SHALL include: a Clue_Piece for a rescue, a Rival_Artifact for an Item, and false information from the party.
4. False information from the party SHALL change the Rival_Plan (for example send it to the decoy vault).
5. WITH Attitude 50 or more at the escape, THE Rival SHALL warn the party once, as the design describes (for example that the treasure they hold is the decoy, when it is).

### Requirement 6: Final escape

**User Story:** As a player, I want the rival to threaten our escape, so that the end is tense.

#### Acceptance Criteria

1. AFTER the Astrolabe is taken, THE Rival SHALL try to reach the carrier. Within 2 m of a carrier who is not moving, it SHALL attempt a steal Hold_Action of 2 seconds that any member can interrupt by moving the carrier, harming the Rival or pushing it.
2. IF the Rival gets the Astrolabe, THEN it SHALL run for its own escape route, and the party SHALL be able to take it back by catching it (it carries the Astrolabe's Movement_Modifier too).
3. WITH Attitude 50 or more, THE Rival SHALL NOT try to steal and SHALL instead offer to share its escape route.

### Requirement 7: Verification

**User Story:** As a developer, I want the rival tested, so that it is fair and never breaks a match.

#### Acceptance Criteria

1. Property tests SHALL show that the Rival never moves faster than its profile speed and never gains Site_Progress away from the site.
2. Tests SHALL show that every puzzle stays solvable when the Rival holds its artifact.
3. Scripted headless tests SHALL cover: the Rival taking an artifact first; a False_Marker revealed; a rescue and a Deal; a steal attempt interrupted.
