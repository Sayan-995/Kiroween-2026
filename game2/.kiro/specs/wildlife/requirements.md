# Requirements Document

## Introduction

The first playable version has three animals: monkeys, wild boars and crocodiles. Each has ecological behaviour and a puzzle use, as described under "Wildlife" in #[[file:game2/docs/game-design.md]]. Animals sense the party only through `senses-disturbance`, move only through `navigation`, and hurt players only through `player-condition`. The rules side is the Expedition_Module `wildlife` (package `@game2/mod-wildlife`).

It builds on `navigation`, `senses-disturbance`, `player-condition`, `interaction-inventory` (Items, bait, unattended Items) and `polyfork-assets` (`animal.boar`, `animal.crocodile`, the `animal.monkey` Proxy). The tide comes from `weather-tide`. Until that spec is built, the water level is a constant from config.

Out of scope: snakes, parrots and fireflies (`post-mvp-content`).

## Glossary

- **Animal**: A Nav_Agent with a species, a Territory, a Behaviour_State and a Sense_Profile.
- **Species_Strategy**: The behaviour rules of one species, chosen by species id from a registry.
- **Behaviour_State**: The current state of an Animal: for example `idle`, `forage`, `alert`, `warn`, `flee`, `charge`, `steal`, `return`, `ambush`, `lured`.
- **Alert_Meter**: A whole number from 0 to 1000 per Animal that rises with what it senses and falls when calm. Thresholds move it between states.
- **Warning**: A state that always comes before an attack (a boar's snort and pawing, a crocodile's ripple and hiss), lasting at least the species' warning ticks.
- **Bait**: An Item kind (fruit or meat) that creates a strong Scent_Mark. Monkeys like fruit, boars like both, crocodiles like meat.
- **Breakable**: A Placement with a Binding_Key and the tag `decayed` (for example a decayed wooden wall) that a charging boar breaks.
- **Stolen_Item**: An Item a monkey carries. It drops when the monkey is scared enough or reaches its stash.
- **Stash**: A Point_Of_Interest where a monkey troop drops Stolen_Items. The puzzle "monkey steals the lens" puts the lens's Stash near a hidden shrine.
- **Population_Plan**: How many Animals of each species start in each Territory, by party size, made at match start with the Rule_Rng.

## Requirements

### Requirement 1: Population

**User Story:** As a player, I want animals to live in their places from the start, so that I can learn where they are.

#### Acceptance Criteria

1. AT match start, THE wildlife module SHALL create Animals from the Population_Plan, placed at random walkable points of their Territory with the Rule_Rng.
2. THE Population_Plan SHALL scale with the party size and the Enemy-pressure row of the puzzle scaling table: low for 1, medium for 2 to 3, full for 4. Counts SHALL be config.
3. Animals SHALL NOT spawn during the match, except that a troop or herd that lost members MAY regain one member every 5 minutes, at its nest, out of sight of every Party_Member.
4. EACH species SHALL have a cap on how far it leaves its Territory, except while `lured`, `charge` or `steal`.

### Requirement 2: Shared behaviour rules

**User Story:** As a player, I want every animal to give me a fair chance, so that I learn instead of dying.

#### Acceptance Criteria

1. EVERY attack SHALL be preceded by a Warning of at least the species' warning ticks (default 90 ticks, 1.5 seconds), shown with an animation and a sound.
2. THE Alert_Meter SHALL rise from Perception_Query results (noise heard, member seen, scent) and SHALL fall when nothing is sensed. Thresholds SHALL be config per species.
3. THE Disturbance_Band SHALL shift the thresholds: `agitated` lowers them by 20 percent and `enraged` by 40 percent.
4. Fire, flares and loud machinery SHALL make monkeys and boars flee. Fire on land SHALL NOT affect crocodiles in water.
5. A rifle shot that hits an Animal SHALL injure it (the client sends the hit entity with the shot), raise the Disturbance_Level, and make it flee. Animals SHALL NOT be killable in the MVP; an Animal injured three times SHALL leave the island area for the rest of the match.
6. Behaviour SHALL be chosen per species by a Species_Strategy, run every 6 ticks, and SHALL emit Domain_Events for every state change.

### Requirement 3: Monkeys

**User Story:** As a player, I want monkeys that steal and watch, so that I keep an eye on my things.

#### Acceptance Criteria

1. Monkeys SHALL live in troops of 3 to 6 in `jungle-observatory` and `island` canopy Territories and SHALL move on `canopy` Nav_Links where possible.
2. WHEN an Item has been unattended for 20 seconds within a monkey's sight range, a monkey SHALL go and take it (`steal`) and carry it toward its Stash.
3. A thrown fruit Bait SHALL draw a stealing monkey away from its route. Hurting or scaring it with noise of Loudness 60 or more SHALL make it drop the Stolen_Item.
4. Threatened monkeys (Alert_Meter above the threat threshold and a member within 10 m) SHALL throw fruit or stones: a projectile with a visible arc that causes small Harm (5 Health) and no Injury.
5. Monkeys SHALL avoid Light_Sources of fire and loud machinery by treating their radius as blocked.
6. THE lens Item for the Jungle Observatory SHALL be held by a monkey at match start, and its Stash SHALL be next to the hidden shrine named by `puzzles-clues`.

### Requirement 4: Wild boars

**User Story:** As a player, I want boars that defend their food and can be used as a battering ram, so that bait becomes a tool.

#### Acceptance Criteria

1. Boars SHALL live alone or in pairs in `feeding` Territories, and SHALL forage there when calm.
2. WHEN a member comes within 8 m of a feeding boar, THE boar SHALL `warn`. WHEN the member comes closer or keeps sprinting, the boar SHALL `charge` in a straight line on the Nav_Mesh toward where the member was at the start of the charge.
3. A charge that reaches a member SHALL cause Harm (25 Health and a `stunned` of 1 second). A sidestep of 1.5 m during the charge SHALL avoid it.
4. A boar SHALL follow strong Scent_Marks of Bait (`lured`) and SHALL charge through a Breakable on its path. Breaking emits `wildlife/breakable-broken` with the Binding_Key, a Noise_Event of Loudness 70, and turns on the Nav_Link behind it.
5. Boars SHALL avoid `deep-water` areas.

### Requirement 5: Crocodiles

**User Story:** As a player, I want crocodiles that make water crossings a real decision, so that tides and bait matter.

#### Acceptance Criteria

1. Crocodiles SHALL live in `water` Territories (rivers, the flooded parts of the tidal shrine) and SHALL move only on `shallow-water` and `deep-water` areas, plus 3 m of bank.
2. Their activity SHALL rise with the water level from `weather-tide`: at low tide they rest (`idle`, hearing ×0.5), at high tide they patrol.
3. A member moving in water within 12 m SHALL raise the Alert_Meter strongly. The crocodile SHALL then `ambush`: a ripple Warning, then a bite at short range.
4. A bite SHALL be a heavy hit (it may Incapacitate from full Health) only after the Warning and only in water. On land, a bite SHALL cause Harm of 30 and `bleeding`.
5. A meat Bait thrown into water SHALL draw crocodiles within 25 m for 30 seconds (`lured`).
6. Land routes outside the 3 m bank SHALL be safe from crocodiles.

### Requirement 6: Party knowledge

**User Story:** As a player, I want what I learn about animals to be recorded, so that the party can plan.

#### Acceptance Criteria

1. WHEN a member first sees a species, THE wildlife module SHALL emit `wildlife/species-seen`, and the Journal SHALL get an entry for that species and its Territory.
2. `science` at `specialist` level SHALL add the species' senses and habits to that entry.

### Requirement 7: Presentation

**User Story:** As a player, I want to read animal moods at a glance, so that I can react in time.

#### Acceptance Criteria

1. THE client SHALL draw each Animal with its Logical_Asset or Proxy, animated by speed (`polyfork-assets` Requirement 8).
2. EACH Warning SHALL have a distinct sound and a body cue (head lowered and pawing for boars, ripple and open jaw for crocodiles, chattering and branch shaking for monkeys).
3. Animal sounds SHALL be positional audio. Audio files SHALL be pinned assets with recorded licences in `CREDITS.md`.

### Requirement 8: Verification

**User Story:** As a developer, I want wildlife behaviour tested, so that the rules stay fair.

#### Acceptance Criteria

1. Property tests SHALL show that no Animal attack happens without a Warning of at least the warning ticks before it.
2. Property tests SHALL show that crocodiles never leave water plus the 3 m bank and that boars never enter `deep-water`.
3. Scripted headless tests SHALL show: a monkey steals an unattended Item and drops it on a loud noise; a boar lured with Bait breaks a Breakable; a crocodile lured by meat Bait lets a member cross a shallow channel.
4. A replay test SHALL show that a match with all three species verifies with `verify`.
