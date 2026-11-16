# Requirements Document

## Introduction

This spec turns the systems into one 20 to 30 minute match: arrival at Shipwreck Cove, investigation of the three clue chains, escalation, discovery of the vault, the vault itself, taking the Astrolabe and the escape, with an ending and a results screen. It follows "Match structure", "Failure and recovery" and "First playable version" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `match` (package `@game2/mod-match`).

It builds on every earlier expedition spec. In particular it uses `puzzles-clues` (Vault_Clues and Vault_Deduction), `ai-companion` and `rival-expedition`, `weather-tide` (starting the storm), `senses-disturbance` (phase floors), `traps` (the vault traps) and `player-condition` (return to camp counts).

Out of scope: lobbies and matchmaking (`multiplayer-rooms`).

## Glossary

- **Phase**: `arrival`, `investigation`, `escalation`, `discovery`, `vault`, `escape`, `ended`.
- **Phase_Trigger**: The rule that moves the match to the next Phase.
- **Vault_Advantage**: The help the party gets in the vault for finding all three Vault_Clues.
- **Vault_Sequence**: The rooms of the true vault: an entry hall, two trap rooms whose active traps depend on earlier choices, and the Astrolabe chamber.
- **Astrolabe_Carrier**: The member (or the Rival) carrying the Astrolabe.
- **Escape_Route**: A way off the island: `prepared` (the longboat at Shipwreck Cove, made ready during the match), `follow-rivals` (the Rival's boat), `emergency-tunnel` (a short, dangerous route from the vault), or `return` (put the Astrolabe back to stop the storm).
- **Ending**: The outcome, by Escape_Route and by who has the Astrolabe.
- **Match_Results**: The summary after the match: time, Ending, clue chains done, Disturbance peak, Return_To_Camp count, rescues, Rival Attitude.

## Requirements

### Requirement 1: Phases

**User Story:** As a player, I want the match to build up in clear stages, so that I know what matters now.

#### Acceptance Criteria

1. THE match SHALL start in `arrival` and move through the Phases in order. Each change SHALL emit `match/phase-changed`.
2. `arrival` SHALL end when the party has the journal and every human member has left the camp area, or after 4 minutes.
3. `investigation` SHALL end and `escalation` start when the first Clue_Chain is finished or at minute 10, whichever is first.
4. `discovery` SHALL start when the party has two Vault_Clues.
5. `vault` SHALL start when the party opens the true vault's entrance. Late joining SHALL close at this point (`multiplayer-rooms` reads the event).
6. `escape` SHALL start when the Astrolabe is taken.
7. EACH Phase SHALL set a Disturbance floor (0, 0, 150, 200, 250, 400) for `senses-disturbance`.
8. THE HUD SHALL show the Phase name and its goal in one line, and the Journal SHALL list the goals.

### Requirement 2: Arrival

**User Story:** As a new player, I want a calm start that teaches the basics, so that I am ready for the island.

#### Acceptance Criteria

1. THE party SHALL start at the `spawn` point of `shipwreck-cove` beside the wreck, with an incomplete journal to pick up at the camp.
2. THE camp SHALL offer the equipment choice (`interaction-inventory` Requirement 5) and the role screen (`party-roles` Requirement 1) before the party leaves.
3. A gentle animal encounter SHALL be placed on the path out of the cove (for example a feeding boar that warns and can be avoided), with a Harm cap of 10 for its first attack.

### Requirement 3: Escalation

**User Story:** As a player, I want the island to turn against us halfway, so that the second half is tense.

#### Acceptance Criteria

1. AT `escalation`, THE match SHALL start the weather transition (if not started), let the Rival start Watching, and raise the tide's effect on crocodile Territories.
2. THE HUD SHALL show one short line that the weather is turning.

### Requirement 4: Discovery and decoy

**User Story:** As a party, I want to choose an entrance and live with it, so that our deduction has weight.

#### Acceptance Criteria

1. THE party SHALL be able to try either vault entrance. The true entrance SHALL need the Vault_Deduction (`puzzles-clues` Requirement 6).
2. THE decoy vault SHALL cost time (a short trap room and an empty chest) and SHALL add a Journal entry that shows it was a decoy.

### Requirement 5: The vault

**User Story:** As a party, I want the vault to use what we learned and decided, so that the whole match pays off.

#### Acceptance Criteria

1. THE Vault_Sequence SHALL have two trap rooms built from the `traps` families. Which traps are active SHALL depend on earlier choices: a trap whose warning the party noticed at its clue site shows its Warning_Cues more clearly here; the Rival's trapped or rescued state opens or closes a side passage; the Disturbance_Band at entry adds an Animal to the vault entrance at `agitated` or above.
2. WITH all three Vault_Clues, THE Vault_Advantage SHALL disarm one trap room's Trap or reveal its Solution.
3. THE Astrolabe chamber SHALL hold the Astrolabe (`item.astrolabe`) on the altar as a counterweight Trap.

### Requirement 6: Treasure and escape

**User Story:** As a party, I want the escape to be a dash with a burden, so that the ending is exciting.

#### Acceptance Criteria

1. TAKING the Astrolabe SHALL start `escape`, start or strengthen the storm, raise the Disturbance_Level to at least 500, and make the Rival go for the carrier.
2. THE Astrolabe SHALL be a `heavy` Item with a Movement_Modifier of 500 for its carrier. It SHALL be passable between members.
3. THE Astrolabe_Carrier SHALL have compass interference: the HUD compass and the Journal map player arrow SHALL drift by an angle that grows with time held (drawn per tick with the Rule_Rng so replays match).
4. THE match SHALL offer the four Escape_Routes. `prepared` SHALL need the longboat readied earlier (a Hold_Action at the cove with rope and repair, `mechanics` or `traversal`). `emergency-tunnel` SHALL be short with an active unstable-cliff Trap. `follow-rivals` SHALL be reachable only if the party saw the Rival's landing point. `return` SHALL put the Astrolabe back on the altar and stop the storm.
5. THE match SHALL end when the Astrolabe leaves the island by a route, when it is returned, or when the Rival escapes with it.

### Requirement 7: Endings and results

**User Story:** As a player, I want a clear ending and a summary, so that we can talk about what happened.

#### Acceptance Criteria

1. THE Ending SHALL be one of: escaped with the Astrolabe (by route), Astrolabe returned (alternative ending), Rival escaped with it, or time ran out (the storm closes the island at minute 40 and ends the match).
2. THE results screen SHALL show the Match_Results and the Ending text from the content file.
3. THE results screen SHALL offer "Play again" (new seed) and "Replay seed" (same seed).
4. THE Event_Log of the finished match SHALL be downloadable as a file for bug reports, and `verify` SHALL succeed on it.

### Requirement 8: Pacing and pause

**User Story:** As a solo player, I want a match that fits a session and can be paused, so that I can play comfortably.

#### Acceptance Criteria

1. THE config timings SHALL target a median match of 25 minutes. A pacing test with a scripted party SHALL report the time per Phase.
2. IN a solo match, Esc SHALL open a pause menu that stops Rule_Ticks and Player_Sim steps. In multiplayer, pause SHALL NOT stop the match.

### Requirement 9: Verification

**User Story:** As a developer, I want the whole match tested end to end, so that the first playable version is complete.

#### Acceptance Criteria

1. A scripted headless test SHALL play a solo match with the Companion from `arrival` to each Ending.
2. Property tests SHALL show that Phases only move forward and that every Phase has a reachable Phase_Trigger.
3. A browser check SHALL play a solo match from the start to an Ending (with debug commands allowed to skip travel) and record the results screen.
