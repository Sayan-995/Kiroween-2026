# Requirements Document

## Introduction

This spec is the core of the deduction game. It builds a puzzle framework that checks capabilities, prepares party-size variants at match start, and adds the three clue chains (Tidal Shrine, Jungle Observatory, Cliff Settlement) whose results point to the real vault or to the decoy. It follows "Roles and capabilities", "Puzzle scaling" and "Match structure" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `puzzles` (package `@game2/mod-puzzles`).

It builds on `party-roles` (Capability_Check, Specialist_Advantages, Role_Abilities), `traps` (traps inside the clue sites), `weather-tide` (tide timing, Rain_Reveal), `interaction-inventory` (Journal, Hold_Actions, Items) and `wildlife` (the monkey holding the lens).

Out of scope: the vault interior and the escape (`match-flow`), the companion's help (`ai-companion` uses the rules defined here).

## Glossary

- **Puzzle**: An entity defined in `config/expedition/puzzles.json` with a kind, a Zone, Binding_Keys for its parts, its Steps and its Variants.
- **Puzzle_Kind**: The behaviour type of a Puzzle, chosen by id from a registry: `switches` (stations operated together or in order), `reading` (translate or analyse a source), `alignment` (turn parts to a target), `heavy-mechanism` (hold and configure), `timed` (act inside a window).
- **Step**: One part of a Puzzle with a Capability need (or none), a kind of action and a result. A Step marked `deduction` needs a human decision and can never be completed by the AI companion.
- **Variant**: The version of a Puzzle chosen at match start for the party size: for example sequential switches for solo, two switches for two players, four stations for four.
- **Clue_Piece**: A result that goes into the Journal: text, a bearing, a symbol, a landmark or a time.
- **Clue_Chain**: The ordered Puzzles of one clue site, ending in one Vault_Clue.
- **Vault_Clue**: The final Clue_Piece of a Clue_Chain. Each one narrows down the vault's location.
- **Vault_Deduction**: The party's choice of which entrance is the true vault, made by marking it on the Journal map and confirming at the entrance.
- **Fallback**: The change a Puzzle makes when a member who is needed by its Variant leaves (for example a station becomes operable by a lever).
- **Info_Split**: In multiplayer, each member receives a different part of a Clue_Piece. Solo, the Journal stores every part.

## Requirements

### Requirement 1: Puzzle framework

**User Story:** As a level designer, I want puzzles defined as data with capability needs, so that any party composition can solve them.

#### Acceptance Criteria

1. EACH Step SHALL name its Capability need. THE puzzles module SHALL check it only through the Capability_Check, and SHALL apply the Specialist_Advantage (time and information) for `specialist`.
2. A Step with a Capability need SHALL be possible at `kit` level, so that no Step needs a particular Role.
3. EACH Puzzle and Step change SHALL emit a Domain_Event (`puzzles/step-completed`, `puzzles/solved`, `puzzles/clue-found`).
4. Puzzle definitions SHALL be validated at load: Binding_Keys exist, every Variant covers party sizes 1 to 4, every chain ends in a Vault_Clue.
5. THE companion SHALL NOT complete a `deduction` Step. Such Steps SHALL be rejected for AI actors with `needs-human`.

### Requirement 2: Variants by party size

**User Story:** As a player, I want puzzles tuned to my party, so that the challenge fits.

#### Acceptance Criteria

1. AT match start, THE puzzles module SHALL choose each Puzzle's Variant for the party size, following the puzzle scaling table: simultaneous switches (sequential solo, two for two players, four stations for four), information clues (Journal stores all solo, parts split in multiplayer), heavy mechanisms (winch or AI assistance solo, two-person for two, one holds while three configure for four), timing windows (generous solo, moderate for two, shorter for four).
2. THE chosen Variants SHALL be recorded in a Domain_Event at tick 0.
3. AN active Puzzle (one with a started Step) SHALL NEVER change Variant during the match.
4. WHEN a needed member disconnects during an active Puzzle, THE Puzzle SHALL apply its Fallback and SHALL keep the completed Steps.
5. WHEN a member joins late (`multiplayer-rooms`), Puzzles that are not yet active MAY switch to the larger party's Variant. Active and solved Puzzles SHALL NOT change.

### Requirement 3: Tidal Shrine chain

**User Story:** As a player, I want the shrine to make us read the sea, so that the tide becomes part of the deduction.

#### Acceptance Criteria

1. THE chain SHALL have these Puzzles: a `reading` Step on the rongorongo tablet (`history`) that says the shrine opens at the lowest water; a `reading` Step on the basin's water marks (`science`) that gives the time of the next low tide; then the tidal cave Trap; then an `alignment` Puzzle inside the cave that gives the first Vault_Clue (a bearing from the shrine).
2. Rain SHALL reveal a second inscription on the shrine's ahu (Rain_Reveal) that adds a hint for the cave alignment.

### Requirement 4: Jungle Observatory chain

**User Story:** As a player, I want the observatory to need the lens the monkeys took, so that the animals are part of the puzzle.

#### Acceptance Criteria

1. THE chain SHALL have these Puzzles: getting the lens back from the monkey troop (chase, Bait, noise, or predicting its route to the Stash); climbing the tupa tower (`traversal`, or the long stair route); a `switches` Puzzle that turns the sighting stones toward the standing moai landmarks, with the Variant by party size; fitting the lens and reading the star line (`science`) to get the second Vault_Clue (another bearing).
2. WHILE the lens is held by a monkey, THE chain SHALL NOT be blocked forever: the lens SHALL reach its Stash and stay there if nobody recovers it, and the Stash SHALL be findable.

### Requirement 5: Cliff Settlement chain

**User Story:** As a player, I want the settlement to test caution, so that the risky site pays off with knowledge.

#### Acceptance Criteria

1. THE chain SHALL use the `Haven_3` buildings. It SHALL have the pressure-plate corridor Trap, then a counterweight chamber Trap whose artifact is a carved tablet, then a `reading` Step (`history`) of that tablet that gives the third Vault_Clue (a distance and a landmark).
2. THE unstable cliff Trap SHALL be on the short route to the settlement. The long route SHALL be safe and take longer.

### Requirement 6: Vault deduction

**User Story:** As a party, I want to work out where the vault is from the clues, so that the final choice is ours.

#### Acceptance Criteria

1. ANY two Vault_Clues SHALL be enough to tell the true vault from the decoy. A single Vault_Clue SHALL fit both entrances.
2. THE Journal map SHALL let members draw the bearings from their Vault_Clues and mark a vault guess.
3. THE true vault's entrance SHALL open only with a `deduction` Step at the entrance: placing the Clue_Pieces in the right order on the navel stone. The decoy SHALL open without it and lead into the decoy vault (with a trap and an empty chest) and SHALL cost time.
4. WITH all three Vault_Clues, THE party SHALL receive the vault advantage defined by `match-flow` (for example one vault trap is shown as disarmed).

### Requirement 7: Clue content

**User Story:** As a writer, I want clue text in files, so that I can change the story without code.

#### Acceptance Criteria

1. ALL clue and journal text SHALL be in content files keyed by content keys. THE rules SHALL carry only keys and numbers.
2. THE content SHALL support `kit` and `specialist` versions of each reading (partial and full).
3. Clue_Pieces drawn per match (which bearing, which pattern) SHALL be chosen with the Rule_Rng from sets in the content file, so that matches differ but every combination is solvable.

### Requirement 8: Verification

**User Story:** As a developer, I want every chain proven solvable, so that no match is impossible.

#### Acceptance Criteria

1. Property tests SHALL show that for every party size and Role assignment, every Puzzle Step has at least one member (or the companion, for non-deduction Steps) able to do it.
2. Property tests SHALL show that for every drawn combination of Clue_Pieces, every pair of Vault_Clues identifies the true vault and every single one fits both entrances.
3. Scripted headless tests SHALL complete each chain for party sizes 1, 2 and 4.
4. Tests SHALL show that an active Puzzle never changes Variant, and that a Fallback keeps completed Steps.
