# Requirements Document

## Introduction

A solo player shares the expedition with an AI companion, and in multiplayer the same controller stands in for a disconnected player. The companion follows simple commands, makes observations and does physical work, but it never makes the deductions. This follows "AI companions" and "Party size" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `companion` (package `@game2/mod-companion`).

It builds on `navigation` (movement), `party-roles` (the companion has a Role and Capability_Levels), `player-condition` (Rescue and Drag), `interaction-inventory` (Items and Interactions) and `puzzles-clues` (`deduction` Steps it may not do). The companion's model is `npc.companion`, or its Role's model when it takes a Role.

Out of scope: a flying support drone (an alternative skin, in `post-mvp-content`), and the network takeover itself (`multiplayer-rooms` uses this controller).

## Glossary

- **Companion**: A Party_Member of kind `ai`, driven by the Companion_Controller. It acts through the same Commands and rules as a human.
- **Companion_Controller**: The rules component that turns Orders and the situation into the Companion's Commands every few ticks.
- **Order**: An instruction from a human member: `follow`, `wait`, `go-to` (a Map_Marker or a point), `carry` (an Item), `operate` (a mechanism), `use-skill` (its Role_Ability or a Capability action on a target), `distract` (an Animal), `revive` (a downed member).
- **Command_Wheel**: The radial menu opened by holding V, with the Orders available for the Focus_Target or the point under the crosshair.
- **Observation**: A short spoken and written remark the Companion makes about something it senses or notices (a Warning_Cue, an Animal, a Rain_Reveal, the tide).
- **Self_Preservation**: The Companion's own safety rules: it avoids known traps, keeps away from Animals in `warn` or `charge`, and leaves water when a crocodile is alert.

## Requirements

### Requirement 1: The Companion as a party member

**User Story:** As a solo player, I want a partner who follows the same rules as me, so that the game stays fair.

#### Acceptance Criteria

1. IN a solo match, THE Match_Config SHALL contain one Companion as a Party_Member of kind `ai` with a Role chosen as in `party-roles` Requirement 1.3.
2. THE Companion SHALL act only by submitting Commands that pass the same validation as a human's. It SHALL move as a Nav_Agent at human speeds, and SHALL take Harm, be Incapacitated and be Rescued like any member.
3. THE Companion SHALL have an Inventory and SHALL be able to carry Items, including `heavy` Items with the same Movement_Modifier.
4. THE Companion's decisions SHALL use only what the Perception_Query and the party's Journal give it. It SHALL NOT know the location of hidden things the party has not found.

### Requirement 2: Orders

**User Story:** As a player, I want to give my partner quick orders, so that we can split work.

#### Acceptance Criteria

1. HOLDING V SHALL open the Command_Wheel. Releasing V over an Order SHALL submit `companion/order` with the Order and its target. Tapping V SHALL toggle between `follow` and `wait`.
2. `follow`: the Companion SHALL stay 2 to 5 m behind the player, out of the player's line of sight to the Focus_Target.
3. `wait`: the Companion SHALL stay at its current position, taking cover if a Cover_Volume is within 5 m.
4. `go-to`: the Companion SHALL walk to the target and then wait there.
5. `carry`: the Companion SHALL pick up the target Item and follow the player with it, or bring it to a Map_Marker.
6. `operate`: the Companion SHALL perform the target's Interaction, including Hold_Actions, and SHALL keep holding until told otherwise or harmed.
7. `use-skill`: the Companion SHALL use its Role_Ability or a Capability action on the target and SHALL report the result as an Observation and a Journal entry.
8. `distract`: the Companion SHALL make noise or throw Bait it carries to draw the target Animal away, then retreat.
9. `revive`: the Companion SHALL go to the downed member, Drag them out of known danger if needed, then Rescue them.
10. AN Order that cannot be done SHALL be rejected with a reason the Companion says aloud (for example "I can't reach that").

### Requirement 3: No deductions

**User Story:** As the project owner, I want the human to solve the puzzles, so that the deduction stays the player's.

#### Acceptance Criteria

1. THE Companion SHALL NEVER complete a `deduction` Step, choose the vault, or order Clue_Pieces.
2. THE Companion's Observations SHALL describe what it sees and reads (with its Capability_Level's detail), but SHALL NOT state the solution of a Puzzle.
3. A test SHALL show that for every Puzzle, no sequence of Orders lets the Companion alone solve a `deduction` Step.

### Requirement 4: Initiative

**User Story:** As a solo player, I want my partner to help without being told everything, so that it feels like a teammate.

#### Acceptance Criteria

1. WITH no Order for 30 seconds, THE Companion SHALL `follow`.
2. THE Companion SHALL revive a downed player on its own when no Animal in `charge` or `ambush` is within 10 m of them.
3. THE Companion SHALL apply Self_Preservation at all times, except while carrying out an `operate` Order the player gave knowing the risk (the order is kept until the Companion's Health drops below 30).
4. THE Companion SHALL make an Observation when it notices a Warning_Cue the player has not noticed, at most one Observation every 10 seconds.

### Requirement 5: Takeover for disconnected players

**User Story:** As a player in a group, I want a disconnected friend's character to stay useful, so that our plan survives.

#### Acceptance Criteria

1. THE Companion_Controller SHALL be able to drive any Party_Member when `multiplayer-rooms` marks that member as `ai-controlled`.
2. A taken-over member SHALL keep its Role, Inventory and condition and SHALL `follow` the nearest human by default.
3. WHEN the player reconnects, control SHALL return to them at the start of the next tick.

### Requirement 6: Presentation

**User Story:** As a player, I want to understand what my partner is doing, so that I can trust it.

#### Acceptance Criteria

1. THE HUD SHALL show the Companion's current Order and its Health.
2. Observations SHALL appear as subtitles and, when voice files exist, as positional speech.
3. THE Companion's model SHALL play Idle, Walk and Run by speed, and a hold animation while operating.

### Requirement 7: Verification

**User Story:** As a developer, I want the Companion tested, so that solo matches can be finished.

#### Acceptance Criteria

1. Scripted headless tests SHALL complete each Order type on the real island.
2. A scripted headless test SHALL finish all three clue chains solo, with the human doing the `deduction` Steps and the Companion doing at least one physical Step per chain.
3. Property tests SHALL show that every Companion Command passes the same validators as a human's.
