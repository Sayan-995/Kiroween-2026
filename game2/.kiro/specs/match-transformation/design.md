# Design Document: Transformation in the Match

## Overview

The shared log decides the form; the local simulation follows it; the pose stream carries what the body looks like.

```
T pressed ──► submit transform(to) ──► Match_App validates ──► log entry
                                                                │
local step: effectiveForm(view, serverNow) ≠ sim.form ──► sim changes form (retried until it has room)
                                                                │
pose { form, motion } ──► other screens ──► Remote_Actor snapshot.form ──► eagle body + hit volumes
```

Why the log decides and the client only follows: the 30 s limit, the cooldown and "cannot attack" must hold for everyone, and `hit` is validated by the rules. On a local network the round trip is a few milliseconds, and the transformation already locks the controls for 0.5 s, so waiting for the entry costs nothing visible. There is no prediction to undo.

Why remote bodies take the form from the pose and not from the log: the pose is drawn 100 ms in the past with its position, so the body, its position and its hit volumes change together on the other screen. The log is used by the rules only.

## Match_App (version 3)

Rules (`rules.ts`, in the fingerprint):

| Key | Default | Range |
|---|---|---|
| `maxFormMs` | 30000 | 1000..600000 |
| `formCooldownMs` | 15000 | 0..600000 |
| `animalForms` | `["eagle"]` | 0..8 names matching `^[a-z][a-z0-9-]{0,15}$`, not `soldier`, no duplicates |

Player state adds `form: string` (`'soldier'` or an animal), `formSince: number` and `formReadyAt: number` (both logical times; 0 at join).

`effectiveForm(player, time)` (exported, pure): `player.form !== 'soldier' && time < player.formSince + maxFormMs ? player.form : 'soldier'`. It needs the rules, so it is a function made by `createMatchApp` and also exported as `formAt(player, time, maxFormMs)`.

`transform` payload `{ to }`, schema `to` matches the form name pattern.

`validate`:
1. not started → `notStarted`; absent → "Not in the room."; dead → "A dead player cannot transform.";
2. `to` is neither `soldier` nor in `animalForms` → "Unknown form.";
3. `to === effectiveForm` → "Already in this form.";
4. `to !== soldier` and `ctx.time < formReadyAt` → `Transform ready in N s.` with `N = ceil((formReadyAt - time) / 1000)` (integer division rounding up: `Math.floor((d + 999) / 1000)`).

`apply`:
- to an animal: `form = to`, `formSince = t`, `formReadyAt = t + maxFormMs + formCooldownMs`.
- to the soldier: `form = soldier`, `formReadyAt = t + formCooldownMs`.

`hit` validate has no form check since version 9 (before, `effectiveForm(shooter) !== soldier` was refused as `transformedAttack`), so the dive and the slam count like a shot. A kill sets the target's `form = soldier` (and `formReadyAt` unchanged, so dying does not reset the cooldown). `respawn` sets `form = soldier`.

`REFUSALS` adds `transformedAttack: 'A transformed player cannot attack.'`. `MATCH_APP_VERSION = 3`. `describe` for `transform`: "turned into X".

## Port and Net_Client

- `MatchPlayerView` adds `form`, `formSince`, `formEndsAt` (`formSince + maxFormMs` while an animal, else `null`) and `formReadyAt`.
- `MatchRulesView` adds `maxFormMs`, `formCooldownMs`, `animalForms`.
- `MatchSession.requestTransform(to): Promise<ActionOutcome>`.
- `PoseSample` adds `form: FormId` and `motion: string`.
- Wire version 2: `fm` (form name) and `mo` (motion name). The decoder accepts `fm` matching the form name pattern and `mo` in the fixed list `['', 'stand', 'walk', 'run', 'takeoff', 'flap', 'glide', 'dive', 'land']` (the names the eagle body maps; exported as `MOTION_NAMES` from `contracts`). Version 1 messages are ignored, as before.

## Client

### GameMode

Two new members:

- `readonly transformsBy: 'local' | 'mode'`. Offline: `local` (T goes straight to the simulation, as today). Match: `mode`.
- `readonly formAttacks: boolean`. Offline: `true`. Match: `false`.
- `onTransformKey(): void`, called by the loop on a T press when `transformsBy === 'mode'`.
- `ModeStep` adds `transform?: boolean`: when true, the loop feeds `transform: true` to the simulation on the next step, after the control lock (so a forced change back works while the controls are locked).

`formsEnabled` becomes `true` in the match, so the Formed_Player_Sim has both forms.

### Loop (`game.ts`)

- When `mode.transformsBy === 'mode'`, the sampled `transform` is removed from the frame and a press calls `mode.onTransformKey()`.
- A pending `transform` from the previous `ModeStep` is added to the frame after the lock.
- When `!mode.formAttacks` and the form cannot fire, `fire` is removed from the simulation's frame, so the flier never starts a dive.

### Match_Mode

- `attach`: registers a Local_Player_Feed for the local player (chase view) as offline mode does.
- `onTransformKey`: refuse locally while in the lobby or dead (notice), else `requestTransform(sim.form === soldier ? firstAnimal : soldier)`; a refusal shows its reason with `hud.showNotice`.
- `onFixedStep`: `wanted = formAt(view.self, serverNow)`; when `wanted !== sim.form` and `!sim.transforming`, return `transform: true`. The pose adds `form: sim.form` and `motion: sim.motion`.
- `onTransformResult`: a `no-room` refusal is retried by the next step; it shows "No room to change back here" once.
- `keyHint`: for an animal, the form's hint without the dive part, plus `T soldier`.
- A Form_Timer HUD element (`hud/form-timer.ts`) at the top centre under the room chip: "Eagle 23 s" with a shrinking bar while an animal, "T ready in 7 s" while cooling down, "T eagle" when ready. Updated in `onFrame` from the view and `serverNow`.

### Remote_Actor

Gets `heightFor(form): number` and `knownForm(form): boolean` from Match_Mode (the form registry). The snapshot uses the pose's form when known (else soldier), its motion, and `height = form === soldier ? heightMm / 1000 : heightFor(form)`. The registry's existing `transformed` handling in the view plays the effect.

## Error handling

| Situation | Result |
|---|---|
| T in the lobby or while dead | Notice, no submit |
| T during the cooldown | The rules refuse; notice "Transform ready in N s." |
| Limit ends with no room to change back (under an overhang) | The change is tried every step until there is room; the rules already treat the player as the soldier |
| A modified client keeps flying after the limit | Others see an eagle, but the rules count it as the soldier; it still cannot hit while drawn as an eagle on its own screen, because its rifle is gone. Server-side movement checks are out of scope. |

## Testing

- `match-smoke` adds the checks of requirement 4.3, using the moved server clock.
- Browser check: two players; A presses T after the start; B sees an eagle at A's place; A is a soldier again after the limit (the check uses a 10 s `maxFormMs` in a temporary config, restored afterwards); the offline dive still works.
