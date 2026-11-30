# Requirements Document

## Introduction

Brings the soldier-eagle transformation (spec `transformation`) into the multiplayer match (specs `multiplayer-match`, `lobby-countdown`). Press T in a match and you become the eagle; other players see the eagle fly and can shoot it. Two rules from the project owner make it a tactic rather than a free escape:

1. **A transformed player has no rifle.** It attacks only with its form's own attack (the eagle's dive, Kong's landing slam, the snake's bite). Changed by the project owner: until Match_App version 9 a transformed player could not attack at all.
2. **A form lasts at most 30 seconds.** Then the player turns back into the soldier.

Decisions made without the project owner (all are config values, easy to change):

| Question | Default |
|---|---|
| Can you change back early? | Yes, press T again. |
| Wait before the next transformation | 15 s after the form ends (early or at 30 s). |
| Can the eagle be hit? | Yes, with the eagle's hit volumes and the same damage. Health is one value for both forms. |
| Transform in the lobby or while dead? | No. |
| What happens on death? | The player is the soldier again; the death and respawn work as today. |

Out of scope: the eagle's dive attack in a match, eagle-only abilities, more animals, fall damage when the form ends in the air, and server-side checks of movement.

## Glossary

- **Animal_Form**: A form other than the soldier. Today only `eagle`.
- **Form_Limit**: `maxFormMs` in the match rules, default 30000.
- **Form_Cooldown**: `formCooldownMs` in the match rules, default 15000.
- **Effective_Form**: The form the rules use at a logical time: the logged form while it has not reached its Form_Limit, otherwise the soldier. It needs no timer.
- Other terms as in `multiplayer-match`, `lobby-countdown` and `transformation`.

## Requirements

### Requirement 1: The transform rule

**User Story:** As a player, I want my transformation to count for every player, so that everyone sees the same form and the limits hold.

#### Acceptance Criteria

1. THE Match_App SHALL have a `transform` action with the target form (`soldier` or a name in `rules.animalForms`).
2. THE Match_App SHALL refuse a `transform` before the match start, from a player who is absent or dead, to a form that is not allowed, or to the player's Effective_Form.
3. THE Match_App SHALL refuse a `transform` into an Animal_Form until the Form_Cooldown has passed since the last form ended, with a message that says how many seconds are left.
4. WHEN a `transform` into an Animal_Form is accepted, THE state SHALL record the form, `formSince = ctx.time` and `formReadyAt = formSince + maxFormMs + formCooldownMs`.
5. WHEN a `transform` back to the soldier is accepted (early), THE state SHALL record the soldier and `formReadyAt = ctx.time + formCooldownMs`.
6. AFTER `formSince + maxFormMs` the Effective_Form SHALL be the soldier, with no action needed.
7. WHEN a player dies, THE state SHALL set the soldier. A respawn SHALL keep the soldier.
8. THE Match_App SHALL accept a `hit` from a shooter in an animal form, as the form's attack (dive or slam), with the same checks as a shot. (Until version 9 it refused it.)
9. `maxFormMs`, `formCooldownMs` and `animalForms` SHALL be part of the rules and the Rules_Fingerprint, and the Match_App `version` SHALL increase.
10. All of it SHALL be deterministic: integers, `ctx.time`, no wall clock.

### Requirement 2: Pressing T in a match

**User Story:** As a player, I want T to work in a match as it does offline, with a clear timer.

#### Acceptance Criteria

1. IN Match_Mode, T SHALL submit a `transform` to the other form instead of changing the form at once. The local simulation SHALL change form only when the shared state says so.
2. THE local form SHALL follow the shared Effective_Form at every fixed step: when they differ and the simulation allows a change, the client SHALL change form. A change refused for lack of room SHALL be tried again on the next step.
3. WHEN the Form_Limit ends, THE client SHALL turn the player back into the soldier by itself (Requirement 2.2), also in the air.
4. WHEN a `transform` is refused, THE client SHALL show the reason as a short notice and SHALL NOT change form.
5. WHILE in an Animal_Form, THE HUD SHALL show the seconds left. WHILE the cooldown runs, it SHALL show the seconds until T is ready again.
6. IN Match_Mode the eagle SHALL NOT start a dive, and the key hint SHALL NOT mention the dive.
7. THE local player SHALL be drawn from behind in the chase view as it is offline.

### Requirement 3: Other players' forms on screen

**User Story:** As a player, I want to see another player turn into an eagle and fly, and to shoot it.

#### Acceptance Criteria

1. THE Pose SHALL carry the sender's form and motion phase. THE wire format version SHALL increase, and receivers SHALL accept only known form names and motion names.
2. THE Remote_Actor SHALL set `form`, `motion` and the form's height in its snapshots, so the existing views draw the eagle body with its animations and play the transform effect.
3. A shot at a remote eagle SHALL be tested with the eagle's hit volumes and reported as a normal `hit`.
4. A remote player SHALL be drawn as the soldier when its Pose names a form that the client does not know.

### Requirement 4: Project rules

#### Acceptance Criteria

1. Offline_Mode SHALL keep working as before, including the dive against the NPC.
2. No SyncEngine package and nothing under `assets/` SHALL change.
3. `pnpm build`, `pnpm lint` and `pnpm match-smoke` SHALL pass. The smoke script SHALL check: transform refused in the lobby; accepted after the start; a hit from an eagle refused; a hit on an eagle accepted; transform back early; cooldown refusal; the form counts as soldier after `maxFormMs`; death sets the soldier.
4. A browser check with two players SHALL show one turning into the eagle on both screens and turning back after the limit.
5. Each finished piece SHALL be committed.
