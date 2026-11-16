# Requirements Document

## Introduction

Players need to touch the world: pick things up, carry heavy objects, throw bait, use equipment, read and keep clues in a journal, and put markers on a map. This spec adds those actions to the existing first-person controls. The rules side is the Expedition_Module `inventory` (package `@game2/mod-inventory`).

It builds on `expedition-core` and `polyfork-assets`. The existing weapon becomes an equipment item: the arms and M16 viewmodel are shown only while the rifle is held. The game design is in #[[file:game2/docs/game-design.md]].

Out of scope: who may use which equipment (`party-roles`), what clues say (`puzzles-clues`), animal reactions to items (`wildlife`).

## Glossary

- **Interactable**: An entity the player can act on, linked to a Placement through a Binding_Key or created by a module (a dropped item).
- **Interaction**: One action on an Interactable, for example `pick-up`, `read`, `operate`, `open`. An Interactable lists the Interactions it offers.
- **Focus_Target**: The Interactable the client highlights: the nearest one within reach whose bounding sphere the view ray passes through.
- **Reach**: The largest distance from the player's eyes to an Interactable for an Interaction (default 250 cm).
- **Hold_Action**: An Interaction that needs the key held for a number of ticks (for example operating a lever).
- **Item**: An Interactable that can be in an inventory. It has a kind, a weight class (`small` or `heavy`) and optional charges.
- **Inventory**: A Party_Member's four Small_Slots and one Hands_Slot.
- **Small_Slot**: A slot for one `small` Item.
- **Hands_Slot**: The slot for the Item held in the hands: the selected small Item, the rifle, or a `heavy` Item carried with both hands.
- **Equipment**: Items chosen at the camp before leaving Shipwreck Cove (kits, lantern, rifle, rope, bait).
- **Journal**: The party's shared record of found clues, notes and map markers. Each entry has an id, a source, a tick and content keys.
- **Map_Marker**: A marker a Party_Member puts on the journal map. It has a position, a label kind and an owner.
- **Movement_Modifier**: A whole-number factor in parts per thousand that the rules pass to Player_Sim to scale its speeds.

## Requirements

### Requirement 1: Focus and interaction

**User Story:** As a player, I want to see what I can act on and press one key to do it, so that interacting is quick.

#### Acceptance Criteria

1. THE client SHALL find the Focus_Target every frame from the camera ray and SHALL outline it and show its name and the key for its default Interaction.
2. WHEN E is pressed, THE client SHALL submit `inventory/interact` with the target entity id and the Interaction. THE rules SHALL accept it only if the Interactable offers it and the Pose_Sample's eye position is within Reach.
3. WHEN an Interaction is a Hold_Action, THE client SHALL show a progress ring. THE rules SHALL complete it only when the player keeps holding E, stays within Reach and the target stays valid for the required ticks. Releasing E SHALL cancel it.
4. WHEN two players start the same Hold_Action on one target, THE rules SHALL accept the first and reject the second with `busy`.
5. Interactions SHALL be extensible: other modules register Interaction kinds for their own entities through the module's exported registration in `contracts`.

### Requirement 2: Inventory

**User Story:** As a player, I want a small, clear inventory, so that choosing what to carry is a decision.

#### Acceptance Criteria

1. EACH Party_Member SHALL have four Small_Slots and one Hands_Slot.
2. THE keys 1 to 4 SHALL select a Small_Slot's Item into the hands. A second press of the same key, or R while the rifle is not held, SHALL put it away.
3. WHEN a `heavy` Item is picked up, THE Item SHALL go into the Hands_Slot, the selected small Item SHALL be put away, and the rifle SHALL NOT be usable until the heavy Item is dropped.
4. THE Q key SHALL drop the Item in the hands at the player's feet. Dropped Items SHALL become Interactables at a Centimetre_Position.
5. IF all four Small_Slots are full, THEN picking up a `small` Item SHALL be rejected with `inventory-full`.
6. Items lying on the ground SHALL record the tick since which no Party_Member has been within 500 cm (`unattended since`), so that `wildlife` can find unattended Items.
7. THE HUD SHALL show the four slots, the hands and each Item's charges.

### Requirement 3: Throwing

**User Story:** As a player, I want to throw bait or a stone, so that I can lure or distract animals.

#### Acceptance Criteria

1. WHEN G is pressed with a throwable Item in the hands, THE client SHALL compute the landing point with an arc and the PhysicsWorld raycast, and SHALL submit `inventory/throw` with the landing Centimetre_Position.
2. THE rules SHALL accept a throw only if the landing point is within 1,500 cm horizontally of the player and the Item is throwable.
3. A thrown Item SHALL land at the given point and SHALL emit `inventory/landed` with its kind, so that senses and wildlife can react (for example to a noise or a scent).

### Requirement 4: Carry weight and movement

**User Story:** As a player, I want carrying something heavy to slow me, so that moving a heavy object is a real cost.

#### Acceptance Criteria

1. THE rules SHALL compute a Movement_Modifier for each Party_Member every tick from the module contributions (this module contributes 600 while a `heavy` Item is carried). Contributions SHALL combine by multiplication in parts per thousand, rounded down.
2. THE client SHALL pass the Movement_Modifier to Player_Sim, which SHALL scale `moveSpeed` and `sprintSpeed` by it. THE Movement_Config defaults SHALL NOT change.
3. WHILE a `heavy` Item is carried, sprinting and jumping SHALL be disabled.
4. Player_Sim with a Movement_Modifier of 1000 SHALL behave exactly as before (the existing movement tests SHALL still pass).

### Requirement 5: Equipment at camp

**User Story:** As a player, I want to choose my equipment before setting out, so that the party plans its expedition.

#### Acceptance Criteria

1. THE camp shack at Shipwreck Cove SHALL offer an equipment Interaction that opens a choice screen while the match is in the arrival phase.
2. THE choice screen SHALL show the Equipment available to the party (from Match_Config), each Item's weight class and who already took it.
3. EACH Party_Member SHALL leave the camp with at most the four Small_Slots filled. Shared Equipment taken by one member SHALL not be available to another.
4. THE rifle SHALL be an Equipment Item. WHEN it is not in the hands, THE arms and M16 viewmodel SHALL be hidden and firing and reloading SHALL do nothing. WHEN it is in the hands, the existing weapon behaviour SHALL be unchanged.

### Requirement 6: Journal and map markers

**User Story:** As a player, I want a journal that keeps every clue and a map I can mark, so that the party can reason together.

#### Acceptance Criteria

1. THE Journal SHALL be shared by the party. Other modules SHALL add entries through `inventory/journal-entry-added` events. Each entry SHALL record its source (Interactable or module), its tick and its content keys.
2. THE Tab key SHALL open and close the Journal. The game SHALL keep running while it is open.
3. THE Journal SHALL show a top-down island map with the Zones the party has entered, the party's positions and the Map_Markers.
4. A Party_Member SHALL be able to add a Map_Marker by clicking on the map or by pressing M to mark the Focus_Target or the point under the crosshair. A member SHALL be able to remove their own markers.
5. Map_Markers placed by other agents (for example the rival's false markers) SHALL look the same as party markers unless a role ability reveals their source.
6. Journal text SHALL come from content files keyed by content keys, so that rules never carry display text.

### Requirement 7: Lantern

**User Story:** As a player, I want a lantern that helps me read clues but makes me easier to see, so that light is a choice.

#### Acceptance Criteria

1. THE lantern Item SHALL be toggled with F while it is in a Small_Slot. Its state SHALL be rule state (`on` or `off`).
2. WHILE the lantern is on, THE client SHALL add a point light at the player, and the rules SHALL report the lantern as a light source for `senses-disturbance`.

### Requirement 8: Verification

**User Story:** As a developer, I want the inventory rules tested, so that items are never lost or duplicated.

#### Acceptance Criteria

1. Property tests SHALL show that, for random sequences of pick-up, select, drop, throw and hand-over commands, every Item is in exactly one place (an inventory slot, the ground, or consumed).
2. Property tests SHALL show that interactions outside Reach are always rejected.
3. Tests SHALL show that Player_Sim with a Movement_Modifier of 600 never exceeds 60 percent of `moveSpeed` on flat ground.
4. A browser check SHALL show picking up the journal at camp, selecting an Item with 1, dropping it with Q, throwing with G, opening the Journal with Tab, and the viewmodel hiding when the rifle is put away.
