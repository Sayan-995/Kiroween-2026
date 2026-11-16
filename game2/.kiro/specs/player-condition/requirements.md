# Requirements Document

## Introduction

No player is ever removed from a match. This spec adds health, injuries, incapacitation, rescue and the return to camp, as described under "Failure and recovery" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `condition` (package `@game2/mod-condition`).

It builds on `expedition-core` and `interaction-inventory` (Hold_Actions, dropping Items, Movement_Modifier). Damage sources come from other specs (`wildlife`, `traps`); they call this module through its exported Domain_Event types.

Out of scope: what causes damage, and the companion's drag-to-safety behaviour (`ai-companion` uses the rescue rules defined here).

## Glossary

- **Health**: A Rule_Integer from 0 to 100 per Party_Member.
- **Injury**: A lasting effect with a kind, a strength and an end tick: `sprain` (slower), `bleeding` (Health loss over time), `poisoned` (Health loss and blurred view), `stunned` (no input for a short time).
- **Harm**: A request to change a Party_Member's condition: Health loss, an Injury, or both, with a source and a cause.
- **Incapacitated**: The state of a Party_Member whose Health reached 0. The member cannot move or act and is losing a Bleed_Out_Timer.
- **Bleed_Out_Timer**: The ticks an Incapacitated member has left before the Return_To_Camp (default 60 seconds).
- **Rescue**: A Hold_Action by another Party_Member next to an Incapacitated one (default 4 seconds) that brings them back with 30 Health.
- **Drag**: Moving an Incapacitated member at walking pace by holding E, used by humans and AI companions to reach safety before a Rescue.
- **Return_To_Camp**: What happens when the Bleed_Out_Timer runs out: the member reappears at the `camp` point after a Camp_Penalty, and some Items stay where they fell.
- **Camp_Penalty**: Ticks the returning member waits at camp before they can move (default 30 seconds).
- **Fall_Cache**: The Items an Incapacitated member leaves at the place they fell.
- **Treatment**: Using a medical Item (bandage, antivenom, splint) to heal Health or end an Injury.

## Requirements

### Requirement 1: Health and harm

**User Story:** As a player, I want danger to cost me health in a clear way, so that I can judge risk.

#### Acceptance Criteria

1. EACH Party_Member SHALL start with 100 Health.
2. OTHER modules SHALL harm a Party_Member only by emitting a `condition/harm-requested` event with the amount, an optional Injury, the source entity and a cause code. THE condition module SHALL apply it and emit `condition/harmed`.
3. Health SHALL never go below 0 or above 100.
4. THE HUD SHALL show Health and the active Injuries with their remaining time. A hit SHALL flash the screen edge in the direction of the source.
5. NO single Harm SHALL take a member from 100 Health to Incapacitated, unless the cause is listed in the config as a heavy hit (for example a crocodile bite), and every heavy hit SHALL come from a stage that a warning preceded (see `traps` and `wildlife`).

### Requirement 2: Falls

**User Story:** As a player, I want long falls to hurt, so that cliffs matter.

#### Acceptance Criteria

1. THE Pose_Sample SHALL carry the landing vertical speed in centimetres per second on the tick the member lands (0 otherwise). THE client bridge SHALL take it from Player_State.
2. WHEN the landing speed exceeds a threshold (default the speed of a 4 m fall), THE condition module SHALL apply Harm that grows with the excess speed, and a `sprain` when it exceeds the speed of a 7 m fall.

### Requirement 3: Injuries

**User Story:** As a player, I want injuries that change how I play until treated, so that care and medicine matter.

#### Acceptance Criteria

1. A `sprain` SHALL contribute a Movement_Modifier of 700 and SHALL disable sprinting until it ends or is treated with a splint.
2. `bleeding` SHALL remove 1 Health every 2 seconds until treated with a bandage or until it ends.
3. `poisoned` SHALL remove 1 Health every 3 seconds, SHALL make the client blur and tint the view, and SHALL end only with antivenom or after its time.
4. `stunned` SHALL make the rules ignore movement and action input for its duration (at most 2 seconds).
5. Treatment SHALL be a Hold_Action on oneself or another member (default 3 seconds). THE Professor's specialist level SHALL halve the time (see `party-roles`).

### Requirement 4: Incapacitation

**User Story:** As a player, I want to be downed instead of killed, so that my team can save me.

#### Acceptance Criteria

1. WHEN Health reaches 0, THE member SHALL become Incapacitated, SHALL drop the Item in the hands, and the Bleed_Out_Timer SHALL start.
2. WHILE Incapacitated, THE member's Input_Frames SHALL be ignored for movement and actions, the camera SHALL lower to the ground, and the member SHALL be able to look around and ping a position.
3. THE HUD of every other Party_Member SHALL show the downed member's direction, distance and remaining time.
4. Further Harm to an Incapacitated member SHALL shorten the Bleed_Out_Timer instead of reducing Health.

### Requirement 5: Rescue and drag

**User Story:** As a player, I want to pull a teammate out of danger and revive them, so that rescue is teamwork.

#### Acceptance Criteria

1. ANOTHER Party_Member within 150 cm SHALL be able to start a Rescue Hold_Action. On completion the downed member SHALL stand up with 30 Health and the Bleed_Out_Timer SHALL stop.
2. HOLDING E on a downed member while moving SHALL Drag them. Dragging SHALL contribute a Movement_Modifier of 500 to the dragger. The downed member's position SHALL follow the dragger.
3. A Rescue SHALL be interrupted when the rescuer is harmed or moves more than 150 cm away.
4. AN AI companion SHALL be able to Rescue and Drag through the same rules as a human.

### Requirement 6: Return to camp

**User Story:** As a player, I want to come back if nobody reaches me, so that I am never out of the match.

#### Acceptance Criteria

1. WHEN the Bleed_Out_Timer runs out, THE member SHALL be moved to the `camp` point of `shipwreck-cove` with 50 Health and no Injuries, and SHALL wait for the Camp_Penalty before they can move.
2. A Fall_Cache SHALL stay at the place where the member fell. It SHALL hold the Items chosen by the rules: the Item that was in the hands and a number of Small_Slot Items drawn with the Rule_Rng (default 1). The Fall_Cache SHALL be an Interactable that any member can loot.
3. THE Return_To_Camp SHALL emit `condition/returned-to-camp`, so that `match-flow` can count it in the results.
4. THE client SHALL teleport the Player_Sim to the camp position through `PlayerSim.respawn`-style handling with the camp point, and the existing kill-height respawn SHALL also count as a Return_To_Camp.

### Requirement 7: Healing at camp

**User Story:** As a player, I want to recover at camp, so that returning has a small benefit as well as a cost.

#### Acceptance Criteria

1. WHILE a member stands within 300 cm of the camp fire, THE member SHALL regain 1 Health per second up to 100.
2. THE camp SHALL offer a bandage Item restock once per match phase.

### Requirement 8: Verification

**User Story:** As a developer, I want condition rules tested, so that nobody is stuck or killed outright.

#### Acceptance Criteria

1. Property tests SHALL show that Health always stays between 0 and 100 and that every Incapacitated member either is rescued or returns to camp within the Bleed_Out_Timer plus one tick.
2. Property tests SHALL show that no Harm without the heavy-hit cause takes a member from full Health to Incapacitated.
3. Tests SHALL show that the Fall_Cache plus the remaining inventory equals the inventory before the fall (no Item is lost or duplicated).
4. A browser check SHALL show a fall from a high cliff causing Harm and a sprain, and the downed view with the HUD timer (triggered with a debug command).
