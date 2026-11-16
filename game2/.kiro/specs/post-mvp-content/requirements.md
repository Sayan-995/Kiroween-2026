# Requirements Document

## Introduction

This spec collects the design content that is not in the first playable version: the survivor of the previous expedition, the supernatural guardian, snakes and poisonous insects, parrots, fireflies, four more trap families, the rival's deception traps, the support drone and the Expert Expedition mode. Each one comes from #[[file:game2/docs/game-design.md]].

Each feature is a separate Expedition_Module or an addition to an existing one, and each can be built on its own once the first playable version (specs 1 to 15) is done. When one of them is picked up, it may move into its own spec. The owner chooses the order.

Polyfork gaps that affect this spec: there is no snake model (the `animal.snake` Proxy is used) and no small firefly (fireflies are drawn as particles). `animal.parrot` (`cove-parrot-17850c`) and `ruin.moai-standing` (`standing-moai-caa54f`) already exist.

## Glossary

- **Survivor**: An NPC from an earlier expedition with partial and unreliable knowledge of the island.
- **Guardian**: A stone or spectral protector of an important location that reacts to the party without conventional combat.
- **Echo_Sequence**: A sequence of sounds a parrot repeats from what it heard near its territory.
- **Glow_Reveal**: A glyph or path that shows only when fireflies gather and no artificial light is near.
- **Expert_Expedition**: A mode that needs exactly four players and uses the hardest Variants.

## Requirements

### Requirement 1: Previous expedition survivor

**User Story:** As a player, I want to meet someone who knows part of the island but cannot be fully trusted, so that information has a cost.

#### Acceptance Criteria

1. THE Survivor SHALL be found at a Point_Of_Interest drawn at match start. THE Survivor SHALL offer a partial map, in which some marks are wrong, with the wrong marks drawn from the content file with the Rule_Rng.
2. THE Survivor SHALL refuse to enter one region and SHALL say why when asked.
3. THE Survivor SHALL recognise the Rival when they see it, and SHALL add a Journal entry about it.
4. THE Survivor MAY hide an injury or infection that a `science` analysis reveals. Untreated, it SHALL slow them and make them fall behind.
5. THE Survivor SHALL offer a shortcut (a Nav_Link turned on) in exchange for medicine, and MAY ask the party to recover another person, which costs time but gives a safer vault route.

### Requirement 2: Supernatural guardian

**User Story:** As a player, I want a guardian that I outwit with knowledge, so that understanding the island is a weapon.

#### Acceptance Criteria

1. THE Guardian SHALL be bound to a `ruin.moai-standing` Placement and SHALL use the Perception_Query with a Sense_Profile that reacts to movement, light or sound (chosen per Guardian).
2. THE Guardian SHALL guard one path and leave another open, shown by Warning_Cues.
3. THE Guardian SHALL be able to repeat the party's previous actions (for example re-pulling a lever they pulled), and SHALL follow the member carrying a marked artifact.
4. THE Guardian SHALL become passive when a member completes a `history` Step that shows knowledge of the island (for example reciting the inscription at its base).
5. THE Guardian SHALL NOT cause Harm without a Warning and a Reaction_Window, as for Traps.

### Requirement 3: Snakes and poisonous insects

**User Story:** As a player, I want hidden dangers that also point to value, so that caution leads to rewards.

#### Acceptance Criteria

1. Snakes SHALL hide near warm rocks and particular plants, and SHALL be more active after rain (`weather-tide`).
2. EVERY snake SHALL give a visible and audible Warning (a rattle or hiss, a raised head) before biting. A bite SHALL cause `poisoned`.
3. THE Professor SHALL be able to make antivenom from a plant found near snake Territories (`science` Step).
4. Snake Territories SHALL mark medicinal plants or undisturbed ruins, and the Journal SHALL note this once a `science` member has seen them.

### Requirement 4: Parrots

**User Story:** As a player, I want parrots that repeat what they heard, so that I can learn a sequence by listening.

#### Acceptance Criteria

1. Parrots SHALL fly between landmarks in their Territory and SHALL go quiet when a predator Animal or a Guardian is near.
2. A parrot SHALL repeat an Echo_Sequence that includes the sequence used to open a nearby shrine, mixed with other sounds it heard (party noises, animal calls), drawn with the Rule_Rng.
3. Players SHALL be able to tell the useful pattern from the rest, and the shrine SHALL accept the sequence as a `deduction` Step.

### Requirement 5: Fireflies

**User Story:** As a player, I want to put out my lantern to see something hidden, so that darkness becomes a tool.

#### Acceptance Criteria

1. Fireflies SHALL appear in certain Weather_States and light levels near mineral Placements, and SHALL avoid artificial Light_Sources within their radius.
2. WHEN no artificial Light_Source is within the radius for 5 seconds, the fireflies SHALL gather and show a Glow_Reveal.
3. Fireflies SHALL be drawn as particles, because no correctly sized model exists.

### Requirement 6: More trap families

**User Story:** As a player, I want more kinds of traps in later versions, so that the island keeps surprising me.

#### Acceptance Criteria

1. Rotating passage: turning one chamber SHALL change several routes elsewhere (Blockers and Nav_Links by Binding_Key). The Journal map SHALL show the routes as the party learns them.
2. Dart or blade mechanism: it SHALL have a dead zone, a power source that can be disabled, a way to block it, and a readable timing.
3. Toxic-spore chamber: disturbed plants SHALL release spores (`poisoned` while inside). Solutions SHALL be identifying the safe plant, redirecting wind, a limited mask Item, or burning the spores, which creates smoke and raises the Disturbance_Level.
4. Quicksand or deep mud: nearby vegetation and tracks SHALL show safe ground. A stuck member SHALL be rescued with a rope, a branch or another member's Hold_Action.
5. EVERY new family SHALL follow the four stages and the limits of the `traps` framework.

### Requirement 7: Deception traps

**User Story:** As a player, I want the rival to lay traps of information, so that checking sources matters.

#### Acceptance Criteria

1. THE Rival SHALL be able to leave: a forged map fragment, a deliberately disabled warning mechanism, an empty decoy chest, and a radio message that claims to come from a survivor.
2. THE Archaeologist SHALL be able to inspect provenance, and THE Pathfinder SHALL be able to compare tracks and travel direction, to reveal each one.

### Requirement 8: Support drone

**User Story:** As a solo player, I want an alternative to the human companion, so that I can choose my partner.

#### Acceptance Criteria

1. THE solo setup screen SHALL offer the Companion as a human guide or as a support drone. The drone SHALL use the same Companion_Controller and Orders, but cannot carry `heavy` Items and can fly over gaps up to 3 m.

### Requirement 9: Expert Expedition

**User Story:** As a full party of four, I want a harder mode, so that we can master the island.

#### Acceptance Criteria

1. Expert_Expedition SHALL need exactly four humans and SHALL be playable only in Private_Rooms or a dedicated Public_Queue.
2. IT SHALL use the four-player Variants with the shortest timing windows, give no Secondary_Kits, and raise every Disturbance threshold effect by one band.
3. A disconnect SHALL still trigger AI takeover. The results screen SHALL mark the match as not Expert if a Seat was `ai-controlled` for more than 2 minutes.
