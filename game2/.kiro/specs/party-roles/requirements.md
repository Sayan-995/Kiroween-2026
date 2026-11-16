# Requirements Document

## Introduction

The party is built from four roles, and every puzzle checks capabilities, never a particular character. This spec adds the roles, the capability levels, the secondary kits that fill gaps in smaller parties, the specialist advantages and each role's ability. It follows "Roles and capabilities" and "Party size" in #[[file:game2/docs/game-design.md]]. The rules side is the Expedition_Module `roles` (package `@game2/mod-roles`).

It builds on `expedition-core`, `interaction-inventory` (Equipment, Movement_Modifier) and `player-condition` (Treatment times). It also adds the slow walk that `senses-disturbance` needs.

Out of scope: the AI companion's behaviour (`ai-companion`), networking (`multiplayer-rooms`).

## Glossary

- **Role**: One of `archaeologist`, `professor`, `pathfinder`, `vanguard`.
- **Capability**: One of `history` (historical interpretation), `science` (scientific analysis), `traversal` (traversal and navigation), `mechanics` (mechanical manipulation).
- **Capability_Level**: What a Party_Member has for a Capability: `none`, `kit` (from a Secondary_Kit) or `specialist` (from the Role).
- **Primary_Capability**: The Capability a Role is the specialist in: Archaeologist `history`, Professor `science`, Pathfinder `traversal`, Vanguard `mechanics`.
- **Secondary_Kit**: An Equipment Item that grants `kit` level in a Capability: translation reference (`history`), portable chemistry kit (`science`), climbing launcher (`traversal`), mechanical repair tools (`mechanics`).
- **Kit_Plan**: The assignment of Secondary_Kits to Party_Members for the party size, made at match start.
- **Specialist_Advantage**: What `specialist` adds over `kit`: a shorter action time, clearer information, or no penalty.
- **Role_Ability**: Each Role's own action, used with X, with a cooldown in ticks.
- **Capability_Check**: The query other modules use: `levelOf(member, capability)`.
- **Slow_Walk**: Holding C to move at a low speed with very low noise.

## Requirements

### Requirement 1: Role choice

**User Story:** As a player, I want to choose a role before the expedition, so that I know what I bring to the party.

#### Acceptance Criteria

1. AT match start, EACH human Party_Member SHALL choose a Role on a role screen that shows each Role's Primary_Capability, Role_Ability and character model.
2. NO two Party_Members SHALL have the same Role. A Role taken by one member SHALL be shown as taken to the others.
3. IN a solo match, THE AI companion SHALL take a Role chosen by the rules from the Roles left, preferring the one whose Primary_Capability is needed by the most puzzle steps on the chosen clue chains (ties broken by Role order).
4. THE chosen Role SHALL be written to the Party_Member in the Match_State and SHALL NOT change during the match.
5. THE Role's character model SHALL be the Logical_Asset `role.<role>` and SHALL be what other players and the companion see.

### Requirement 2: Capability levels

**User Story:** As a level designer, I want puzzles to ask for capabilities, so that any party can finish them.

#### Acceptance Criteria

1. THE roles module SHALL export the Capability_Check in `contracts`. It SHALL return `specialist` for a member's Primary_Capability, `kit` for a Capability whose Secondary_Kit the member carries, and `none` otherwise.
2. OTHER modules SHALL check Capabilities only through the Capability_Check, never by Role id.
3. FOR every party size from 1 to 4, THE Kit_Plan SHALL make every Capability available at `kit` level or better to at least one Party_Member (counting the AI companion in a solo match).

### Requirement 3: Kit plan by party size

**User Story:** As a player in a small party, I want missing skills covered by equipment, so that we are never blocked.

#### Acceptance Criteria

1. WITH four members, THE Kit_Plan SHALL give no Secondary_Kits; every Capability is covered by a specialist.
2. WITH three members, THE Kit_Plan SHALL give the one missing Capability's Secondary_Kit to the camp as shared Equipment that any member may take.
3. WITH two members, THE Kit_Plan SHALL give each member one Secondary_Kit for one of the two missing Capabilities, letting the members choose which at the camp.
4. WITH one human member, THE human and the AI companion SHALL each be specialists in their Role, and the two missing Capabilities' Secondary_Kits SHALL be split between them, one each.
5. Secondary_Kits SHALL occupy a Small_Slot and SHALL be transferable between members by dropping and picking up. THE Capability_Check SHALL follow the kit.

### Requirement 4: Specialist advantages

**User Story:** As a specialist, I want to do my job better than someone with a kit, so that my role feels distinct.

#### Acceptance Criteria

1. EACH Capability-gated action SHALL define, in its module's config, the time and the information for `kit` and for `specialist`. By default `specialist` SHALL take half the ticks of `kit`.
2. `history` specialists SHALL see the full translation of a glyph or tablet. `kit` level SHALL see a partial translation with marked gaps.
3. `science` specialists SHALL get exact readings (for example the tide time in minutes). `kit` level SHALL get a range.
4. `traversal` specialists SHALL climb and use the launcher without the stamina penalty that `kit` level has, and SHALL see track direction.
5. `mechanics` specialists SHALL hold a mechanism alone where `kit` level needs two members or a tool.

### Requirement 5: Role abilities

**User Story:** As a player, I want one strong action for my role, so that I have a moment to shine.

#### Acceptance Criteria

1. THE X key SHALL use the Role_Ability. THE HUD SHALL show its cooldown.
2. Archaeologist, "Read the stones": for 10 seconds, highlights glyphs, warning signs of traps and forged provenance within 20 m. Cooldown 90 seconds.
3. Professor, "Field analysis": analyses the Focus_Target (plant, water, spores, residue) and adds the result to the Journal. Cooldown 20 seconds.
4. Pathfinder, "Climbing launcher": fires a rope to a marked anchor point within 25 m and pulls the Pathfinder up along it. Anchor points are Placements with Binding_Keys. Cooldown 15 seconds.
5. Vanguard, "Brace": holds a door, ceiling or counterweight in place for up to 8 seconds, or jams a mechanism. Cooldown 30 seconds.
6. EACH Role_Ability SHALL be a Command validated by the rules (range, target type, cooldown) and SHALL be rejected with a reason otherwise.

### Requirement 6: Rifle

**User Story:** As the project owner, I want the existing rifle to stay in the game in a fitting place, so that the work on it is kept.

#### Acceptance Criteria

1. THE rifle SHALL be part of the Vanguard's starting Equipment. With fewer than four players, it SHALL be shared camp Equipment that any member may take.
2. THE existing weapon sim, viewmodel, recoil, reload and impact marks SHALL be used unchanged.
3. Firing SHALL be reported to the rules as `core/weapon-action` (from `expedition-core`), so that `senses-disturbance` can make it very loud.

### Requirement 7: Slow walk

**User Story:** As a player, I want to sneak, so that I can pass animals quietly.

#### Acceptance Criteria

1. THE Input_Frame SHALL gain a `slowWalk` flag, set while C is held. THE Player_Sim SHALL limit the horizontal speed to a new Movement_Config value `slowWalkSpeed` (default 2 m/s) while it is set, and sprint SHALL have no effect.
2. THE Pose_Sample SHALL carry the `slowWalk` flag.
3. THE existing movement tests SHALL pass unchanged with `slowWalk` false, and new tests SHALL cover the speed limit with `slowWalk` true.

### Requirement 8: Verification

**User Story:** As a developer, I want role rules tested, so that no party size can get stuck.

#### Acceptance Criteria

1. Property tests SHALL show that, for every party size from 1 to 4 and every Role assignment, every Capability is available at `kit` level or better (Requirement 2.3).
2. Property tests SHALL show that the Capability_Check follows a Secondary_Kit when it changes hands.
3. Tests SHALL show each Role_Ability's validation (range, cooldown, target) and effect event.
4. A browser check SHALL show the role screen, the HUD ability cooldown and each Role_Ability in use.
