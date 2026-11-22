# Design Document

## Overview

The game today knows one kind of character: the soldier. The design adds one idea, the **form**, and routes everything that differs between forms through one table, the Form_Registry.

```
                     config/forms.json
                            |
                  +---------v----------+
                  |   Form_Registry    |   Form_Spec + Locomotion + Body factory + ability, per Form_Id
                  +----+----------+----+
                       |          |
        simulation (sim)          view (client-web)
   Formed_Player_Sim              Actor_View  --swaps-->  Actor_Body (soldier | eagle | ...)
     |- walker  (ground)          Chase_Camera / first-person camera
     |- flier   (ground+air)      HUD pieces
     '- ability (dive)
```

The simulation decides **what the character does** (position, Motion_Phase, cooldown). The view only **draws what the snapshot says**. The snapshot is the only thing that crosses from one to the other: `form` and `motion` are new fields of `ActorSnapshot`. This is also what a remote player needs later, so multiplayer adds a message and a rule and nothing else (see the last section).

Three decisions shape the rest:

| Decision | Reason |
|---|---|
| `Formed_Player_Sim` implements the existing `PlayerSim` port and wraps one Locomotion per form. | `game.ts` keeps calling `sim.step(frame)`. The NPC, the weapon and the camera code do not change shape. |
| The local player becomes an `ActorFeed` (`Local_Player_Feed`). | The eagle must be drawn in third person. Reusing the actor view gives shadows, hit volumes and the Transform_Effect for free, and the same code will draw remote players. |
| The eagle's Motion_Phase is decided by the simulation and travels in the snapshot. | Takeoff, landing and the dive attack are events with a start and an end. Guessing them from the velocity in the view would be fragile and would not be shared by a remote machine. |

## Facts about the current code that shape the design

Paths are relative to `game2/`.

| Fact | Where | Consequence |
|---|---|---|
| `PlayerSim` has `state`, `step(input)`, `respawn()`, `respawnAt(feet)`. It creates its own `CharacterBody` from `world.createCharacter(config)`. The capsule size is fixed at creation. | `packages/sim/src/player-sim.ts`, `packages/contracts/src/physics.ts` | One `PlayerSim` per form, each with its own capsule. The Formed_Player_Sim teleports the next one to the old position. A new `placeAt` is needed that does not count as a respawn. |
| `PlayerSim.step` always applies gravity, reads only `moveX/moveZ/jump/yaw/sprint/aim`, and treats leaving the bounds as death. | `player-sim.ts` lines 65-128 | Flight needs its own step function. The eagle on the ground reuses `PlayerSim`. |
| `PhysicsWorld.createCharacter` returns a `CharacterBody` with `feet`, `teleport`, `move(desired, {snapToGround})`. `move` is already 3D. Characters do not collide with each other (kinematic bodies are excluded from queries). | `packages/physics-rapier/src/rapier-world.ts` | A dormant body of another form does no harm. Flight calls `move` with `snapToGround: false`. `raycast` and `overlapsCapsule` exist for the height query and the "room to change back" check. |
| `InputFrame` has no pitch and no transform flag. `PlayerInput.sample(yaw)` latches Space and R presses until the next sample. | `packages/contracts/src/input.ts`, `packages/client-web/src/input/player-input.ts` | Two new fields; `KeyT` joins the watched codes and is latched like R. |
| The loop calls `sim.step`, then `weapon.step(frame)`, then `actors.step()` and `mode.onFixedStep`; a mode can lock controls. Weapon events call `fireShot`, which hit-tests `actors.snapshots()`. | `packages/client-web/src/game.ts` lines 363-390 and 276-300 | Gating the weapon and excluding the local snapshot from hit tests are small edits in this file. |
| `ActorRegistry` creates one `ActorView` per feed with the soldier's `CharacterAssets`. It forwards `shot` events to the view and sets `visible = !hidden`. | `packages/client-web/src/actors/actor-registry.ts` | It takes a body-factory map instead of one asset set. |
| `createActorView` builds the soldier, the rifle, the aim solver and the nameplate in one function. | `packages/client-web/src/view/character/actor-view.ts` | Split into a shell (`ActorView`) and `SoldierBody`. |
| `findActorHit(origin, dir, max, targets, hitbox?)` takes one hitbox for all targets and scales it by `target.height / 1.8`. | `packages/sim/src/hit-test.ts` | `HitTarget` gets an optional `hitbox`. |
| The NPC reads a `target: () => Vec3 \| null` (feet position), aims at `target + brain.aimHeight` and tests its bullets against a fixed 1.8 m soldier. | `packages/sim/src/npc-actor.ts` lines 44, 115, 154-160 | The callback returns an `NpcTarget` (position, aim point, height, hitbox). |
| `FppCamera` owns mouse yaw/pitch and pointer lock, and `update` puts the camera at the eyes. `game.ts` calls `rig.update(camera, feet, dt)`. | `packages/client-web/src/camera/fpp-camera.ts` | Keep it as the owner of the look angles. A `ChaseCamera` computes the position from the same yaw and pitch. |
| `GameMode` (`offline`, `match`) decides what is around the player. `offline-mode.ts` adds the NPC and the `N` key. | `packages/client-web/src/modes/*` | Add one flag, `formsEnabled`. |
| `EagleAnimator` has `request(state)` (guarded by a transition table), `setWalkSpeed`, `update`, `scrub`. | `creatures/src/eagle/eagle-animator.ts` | Add `setState(state)` that forces a state with a cross-fade. |
| The eagle model faces +Z like the soldier, its origin (after the viewer's offset by `rig.anchor`) is the ground under the perched bird, and the pelvis is `standHeight` above it in every clip. | `creatures/README.md`, `creatures/src/viewer/main.ts` | The same `facing` rotation (`yaw + PI`) works. Pitch and bank pivot at the pelvis height. |
| `assets:prepare` validates a manifest with zod and copies files; sources must not be git-ignored. | `packages/terrain-assets/scripts/prepare.ts`, root `.gitignore` | Add an animals step and an un-ignore line. |

## Architecture

### Package layout

```
game2/
  config/
    forms.json                 # NEW: transformation settings and the eagle (soldier is the built-in default)
  creatures/                   # EXISTING package; + EagleAnimator.setState
  packages/
    contracts/                 # + form.ts (FormId), snapshot fields, input fields, 'transformed' event
    sim/
      src/forms/               # NEW
        form-spec.ts           #   Form_Spec type and the zod schema of Forms_Config
        form-registry.ts       #   Registry of Form_Specs and Locomotion/ability factories
        formed-player-sim.ts   #   Formed_Player_Sim (the Transformation lives here)
        walker.ts              #   ground Locomotion (wraps PlayerSim)
        flier.ts               #   ground + takeoff + flight + landing Locomotion
        dive-ability.ts        #   Dive_Attack state and cooldown
    client-web/
      src/
        forms/
          forms-config.ts      #   loads config/forms.json, builds the Form_Registry
          local-player-feed.ts #   Local_Player_Feed
          dive-attack.ts       #   per-step hit test of the dive against the registry
        view/character/
          actor-body.ts        #   Actor_Body port
          soldier-body.ts      #   the existing soldier code, moved
          eagle-body.ts        #   EagleAnimator + model + pitch/bank
          transform-effect.ts  #   burst and scale blend
        camera/chase-camera.ts
        camera/view-blend.ts
        hud/dive-indicator.ts
```

Dependency direction, enforced with `no-restricted-imports` like the other packages:

```
contracts  <-  sim  <-  client-web  ->  creatures  ->  three
                          (only client-web imports creatures and three)
```

### Where the numbers live

`config/forms.json` is imported directly by the client (like `config/npc.json`), so editing it and reloading the page is enough. The sim validates it with a strict zod schema (`resolveFormsConfig`) and returns a `Result`. The soldier needs no entry: its Form_Spec is built in code from `DEFAULT_MOVEMENT_CONFIG` and `DEFAULT_ACTOR_HITBOX`, so the game behaves as today if the file is missing or invalid.

```jsonc
{
  "transform": { "lockSeconds": 0.5, "effectSeconds": 0.6, "cameraBlendSeconds": 0.5 },
  "forms": {
    "eagle": {
      "heightMeters": 0.8,
      "view": "chase",
      "canFire": false,
      "asset": { "folder": "animals/Eagle", "model": "scene.gltf", "modelHeightMeters": 0.8, "pivotHeightMeters": 0.31 },
      "hitbox": { "bodyRadius": 0.32, "bodyBottom": 0.1, "bodyTop": 0.6, "headCenter": 0.7, "headRadius": 0.14 },
      "ground": { "moveSpeed": 1.4, "sprintSpeed": 3.0, "capsuleRadius": 0.22, "capsuleHeight": 0.7 },
      "locomotion": "flier",
      "flight": { "...": "see table below" },
      "ability": { "kind": "dive", "...": "see table below" },
      "chase": { "distance": 4.5, "height": 0.6, "followSeconds": 0.12 }
    }
  }
}
```

The `...` marks keys listed in the tables below. `modelHeightMeters` is the perched height of the model at scale 1 (measured once with the creatures viewer); `pivotHeightMeters` is the height of the pelvis above the origin (the viewer shows the value `standHeight`). Both are in the file so that another model needs no code.

## Data model (contracts)

```ts
// contracts/src/form.ts
export type FormId = string;                    // a key of the Form_Registry; validated at the edges
export const SOLDIER_FORM: FormId = 'soldier';
```

| Change | Detail |
|---|---|
| `ActorSnapshot.form: FormId` | Which body to draw and which hit volumes to use. NPC and remote feeds set `'soldier'`. |
| `ActorSnapshot.motion: string` | Motion_Phase, `''` when the form has none. NPC and remote feeds set `''`. |
| `ActorEvent` gets `{ kind: 'transformed'; actor; from: FormId; to: FormId }` | Triggers the Transform_Effect. `handleActorEvents` already ignores kinds it does not know. |
| `InputFrame.pitch: number` | Aim pitch in radians (positive looks up). Flight and the dive read it. |
| `InputFrame.transform: boolean` | True on the one step that consumes a T press. |
| `PlayerSim.placeAt(state)` | Teleports without counting a respawn. Added to the port in `sim`. |

No other contract changes. `PlayerState` stays as it is (`tick`, `position`, `velocity`, `grounded`, `respawns`): the eagle's heading is `atan2` of the velocity, and the Motion_Phase is a separate output of the Formed_Player_Sim.

## Simulation

### Form_Spec and Form_Registry (`sim/src/forms`)

```ts
interface FormSpec {
  readonly id: FormId;
  readonly heightMeters: number;
  readonly hitbox: ActorHitbox;
  readonly canFire: boolean;
  readonly view: 'first-person' | 'chase';
  readonly ground: MovementConfig;         // resolved with resolveMovementConfig(overrides)
  readonly locomotion: 'walker' | 'flier';
  readonly flight?: FlightConfig;          // required when locomotion is 'flier'
  readonly ability?: DiveConfig;           // an ability is identified by `kind`
}

interface FormRegistry {
  ids(): readonly FormId[];
  spec(id: FormId): FormSpec;              // throws on an unknown id; callers use `has` at the edge
  has(id: FormId): boolean;
  next(id: FormId): FormId;                // the toggle: soldier -> eagle -> soldier
  hitboxFor(id: FormId): ActorHitbox;
}
```

`createFormRegistry(config)` is a factory; each room (here, each game) has its own. A Locomotion factory table (`walker`, `flier`) and an ability factory table (`dive`) are the extension points: a wolf adds a `walker` entry and, if it bites, one ability module.

### Formed_Player_Sim

```ts
interface FormedPlayerSim extends PlayerSim {
  readonly form: FormId;
  readonly motion: string;                 // Motion_Phase, '' for the soldier
  readonly facing: { readonly yaw: number; readonly pitch: number };   // body heading (soldier: the aim)
  readonly transforming: boolean;          // lock running
  readonly cooldowns: { readonly diveTicksLeft: number; readonly diveTicksTotal: number };
  readonly diveActive: boolean;
  readonly diveDirection: Vec3 | undefined; // unit vector while diving, for the hit sweep
  transform(): TransformResult;            // called by the loop when input.transform is true
  endDive(reason: 'hit' | 'cancel'): void;
}
type TransformResult = { ok: true; to: FormId } | { ok: false; reason: 'locked' | 'no-room' | 'disabled' };
```

Per Fixed_Step, `step(input)`:

1. If a Transformation lock is running, replace the input with a neutral one and count the lock down.
2. If `input.transform` is true, call `transform()` (the loop passes the result to the mode so the HUD can show "No room to change back here").
3. Pass the input to the active Locomotion and take its `PlayerState` and Motion_Phase.
4. Advance the ability cooldown by one tick (it also runs while the soldier is active).

`transform()`:

1. Refuse with `disabled` if the mode turned forms off (`enabledForms` is `[soldier]`), with `locked` if the lock is running.
2. Pick the target form with `registry.next(form)`.
3. If the target is the soldier, call `world.overlapsCapsule(feet, radius, height)` with the soldier's capsule. Refuse with `no-room` on overlap. (Going to the eagle never needs the check: its capsule is smaller than the soldier's and lies inside it.)
4. If a dive runs, end it (`cancel`).
5. Build the new Locomotion's state from the old one: the same feet position and heading, zero velocity, `grounded: false`. Call its `placeAt`. The next step finds the ground.
6. Start the lock (`lockSeconds` times `fixedStepHz`, rounded to whole ticks) and remember `previousForm` for the feed's `transformed` event.

The sim does not know about the effect, the camera or the HUD. It never reads `performance.now`.

### Locomotions

**Walker.** A thin wrapper over `createPlayerSim({ world, config: spec.ground, spawn, bounds })`. Its Motion_Phase is `''` for the soldier. For the eagle's ground mode the flier uses a walker internally and strips `jump` from the frame (Space starts the takeoff instead). The wrapper keeps the facing yaw: the soldier's facing is `input.yaw`; the eagle's turns toward the horizontal velocity direction at up to 540 degrees per second.

**Flier.** A small state machine over a walker and the flight step. All time is in ticks (`ticks = round(seconds * fixedStepHz)`). Flapping is not an input: the flier is in `flap` whenever it is in the air and Shift is not held, and in `glide` while Shift is held (`input.sprint`, the raw Shift flag of the frame).

```
 ground  --Space-->  takeoff  --(tick limit)-->  air: flap <--Shift held / released--> glide
   ^                                                |  |                                  |
   |                                                |  '-----LMB (cooldown 0)--> dive --end--> air: flap
   '---- land <--(descending and low)---------------'
   '---- land <--(touched the ground)-- air
```

| Phase | Entered when | Per-step movement | Left when |
|---|---|---|---|
| `stand` / `walk` | grounded, after landing, after a Transformation | Walker with the eagle's capsule (Shift sprints); `walk` if horizontal speed > 0.15 m/s | Space (takeoff) |
| `takeoff` | Space while grounded and not locked | Scripted: forward speed eases 1 -> `exitSpeed` along the heading; upward speed eases from `climbSpeed` (5) to 2 over the phase; no gravity; `move` with snap off | after `takeoffTicks` (72) |
| `flap` | end of takeoff; in the air with Shift not held | "Flap step": WASD movement relative to the camera; hovers when no key is held | Shift pressed (`glide`), LMB (`dive`), `land` |
| `glide` | in the air with Shift held | "Glide step": forward momentum at `glideSpeed`, steered by the aim, sinking | Shift released (`flap`), LMB (`dive`), `land` |
| `dive` | LMB, cooldown 0, height above ground >= `minHeightAboveGround` | see "Dive step" | `endDive`, max ticks, 1 m above ground, terrain block |
| `land` | in the air, not diving, vertical speed < -0.5 m/s and height <= `landStartHeight`; or the ground was touched | horizontal speed eases to 0 (smoothstep), descends at `height0 / (landTicks * 0.68)` until grounded, then holds still | after `landTicks` (96): grounded, phase `stand` |

The air state is a velocity vector `vel` and a unit heading `dir`. Both steps use `dt = 1 / fixedStepHz`, a downward raycast for `heightAboveGround`, and the same `aim` from the input frame:

```
aim    = unit(-sin(yaw)*cos(pitch), sin(pitch), -cos(yaw)*cos(pitch))
aim3   = aim with its pitch clamped to [-maxDiveDeg, +maxClimbDeg]
right  = (cos(yaw), 0, -sin(yaw))
back   = -unit(aim.x, 0, aim.z)
```

**Flap step** (Shift not held; WASD as on the ground):

```
target = aim3 * (flapSpeed * max(moveZ, 0))                # W: along the 3D aim, so looking up climbs
       + back * (strafeSpeed * max(-moveZ, 0))             # S: backward, horizontal
       + right * (strafeSpeed * moveX)                     # A/D: sideways, horizontal
target = clampLength(target, flapSpeed)                    # no key held: target = 0, the eagle hovers
vel   += clampLength(target - vel, accel * dt)
if |vel| > 0.5: dir = rotateToward(dir, unit(vel), turnRate * dt)    # the body faces where it goes, like on the ground
```

**Glide step** (Shift held; momentum, the keys only trim it):

```
dir    = rotateToward(dir, aim3, turnRate * dt)
want   = max(stallSpeed, glideSpeed + glideBoost * max(moveZ, 0) - glideBrake * max(-moveZ, 0))
speed += clamp(want - speed, -accel * dt, +accel * dt)
speed += -pitchSpeedGain * dir.y * dt                      # nose down gains, nose up loses
speed  = clamp(speed, 0, diveSpeed)
vel    = dir * speed + right * (strafeSpeed * moveX) + (0, -glideSinkRate, 0)
```

When the phase changes between `flap` and `glide`, `dir` and `speed` are taken from the current `vel` (`dir = unit(vel)`, or the horizontal heading if `|vel| < 0.5`; `speed = |vel|`), so neither the speed nor the direction jumps. After either step:

```
if heightAboveGround >= maxHeightAboveGround and vel.y > 0: vel.y = 0
move(vel * dt, snapToGround=false) ; outside the terrain bounds: remove the outward part of vel
```

`heightAboveGround` comes from one `world.raycast(position, down, maxHeightAboveGround + 5)` per step (a miss means "very high"). Bounds are handled as a soft wall because `createPlayerSim`'s kill rule would respawn a flying eagle.
**Dive step.** Entering: `dir = aim` bent down to at least 15 degrees below the horizontal; `diveTicksLeft = cooldownTicks`. Each step: `speed += diveAccel * dt` up to `dive.speed` (default accel 40 m/s^2); the direction turns toward the aim by at most 30 degrees per second; `move` as above. End conditions are checked after the move: elapsed ticks >= `maxTicks`; height above ground < 1 m; or the accepted translation is shorter than 60 percent of the wanted one (terrain block). On end, the phase becomes `flap` (or `glide` if Shift is held) with `vel` = 0.6 * dive speed along the dive direction; the flap or glide step then brings it to normal limits.

The dive's hit test needs the other characters, which the sim does not own. The Formed_Player_Sim therefore only exposes `diveActive`, `diveDirection` and the step's path (previous and current position). `client-web/src/forms/dive-attack.ts` does the sweep (see Client) and calls `endDive('hit')`.

### Hit test and the NPC

- `HitTarget` gains `readonly hitbox?: ActorHitbox`. `findActorHit` uses `target.hitbox ?? hitbox`.
- `NpcActorDeps.target` changes to `() => NpcTarget | null` with `NpcTarget = { position: Vec3; aimHeight: number; height: number; hitbox: ActorHitbox }`. The NPC uses `aimHeight` instead of `brain.aimHeight` and builds its `HitTarget` from the other three. The soldier's values equal today's constants, so the NPC behaves as before against a soldier. For the eagle `aimHeight = 0.4 * height` (the aim point is the middle of the body, in flight and perched).
- `offline-mode` builds the callback from `ctx.sim.form` and the registry.

## Client

### Input

`player-input.ts` adds `KeyT` to the watched codes and a `transformPending` latch (like `reloadPending`). `sample(yaw)` becomes `sample(yaw, pitch)` and fills the two new fields. Every other `InputFrame` literal gets `pitch: 0, transform: false`: the neutral frame in `game.ts` (`controlsLocked`), the NPC's idle frame, and any test double.

### Game loop changes (`game.ts`)

Order inside one Fixed_Step, with the new parts marked:

```
sampled   = input.sample(rig.yaw, rig.pitch)                                  # new pitch
stepInput = controlsLocked || sim.transforming ? neutral : sampled            # transforming is new
current   = sim.step(stepInput)                                               # Formed_Player_Sim
if stepInput.transform: result = sim.transform(); mode.onTransformResult(result)   # new
weapon.step(spec.canFire ? stepInput : neutral)                               # gated by form
actors.step()                                                                 # includes the Local_Player_Feed
diveAttack.step(sim, actors, reportHit)                                       # new, only while diving
director.step(...)
```

Per drawn frame: pick the camera by the active form's `view` (below), blend on a change, hide the viewmodel for `chase`, and ask the HUD to update the dive indicator. `fireShot` and the dive filter out the local id from `actors.snapshots()`.

### Local_Player_Feed

An `ActorFeed` with the id of the mode (`mode.selfId`). `step()` reads the Formed_Player_Sim, the camera look angles and the weapon state and returns:

```
position/velocity   from sim.state
height              spec.heightMeters of sim.form
yaw/pitch           sim.facing for the eagle, the camera look angles for the soldier (as the NPC's yaw/pitch is its aim)
grounded, alive     from the state; alive is always true offline
health/maxHealth    100 / 100 (a constant: offline the local player takes no damage)
firing/reloading    from the weapon state
form, motion        from sim.form, sim.motion
respawns            from sim.state.respawns
hidden              view === 'first-person'
```

The feed also emits `{ kind: 'transformed', from, to }` on the step where the form differs from the previous snapshot. `reportHit` returns `{ accepted: false }`. The registry creates its view with `showHealthBar: false` for this feed.

### Actor_View, Actor_Body and the registry

```ts
interface ActorBody {
  readonly root: Object3D;
  update(frame: { previous: ActorSnapshot; current: ActorSnapshot; alpha: number; deltaSeconds: number; bodyScale: number }): void;
  onShot(): void;
  muzzleWorld(out: Vector3): Vector3 | undefined;   // undefined for bodies without a weapon
  dispose(): void;
}
type BodyFactory = () => ActorBody;                 // created lazily, at the first snapshot of that form
```

`createActorView(id, bodies: ReadonlyMap<FormId, BodyFactory>, options)` is the shell: it interpolates position and heading, owns the name plate, and holds one `ActorBody` per form that it has used. On a snapshot whose `form` differs from the current one, it makes the new body visible, hides the old one, and starts the Transform_Effect. `SoldierBody` is the existing code (character animator, rifle, aim solver) moved without behavior change. `ActorRegistry` takes the factory map instead of `CharacterAssets`; NPC and remote feeds still get only the soldier entry because their snapshots always say `soldier`.

**Eagle_Body.**

- On creation: clone the loaded glTF scene with `SkeletonUtils.clone` (so each body has its own skeleton), set `frustumCulled = false` on its meshes, call `EagleAnimator.create(clone)` while the clone is at rest, scale it by `snapshot.height / modelHeightMeters / unitsPerMetre`, and shift it by `-rig.anchor` (the viewer does the same).
- The glTF is parsed once per page by a loader that caches the `Promise<GLTF>`; the body factory awaits it before the first use. A failure gives a HUD warning and removes `eagle` from the enabled forms.
- Per frame: `MOTION_TO_STATE` (a single readonly table, `stand -> 'stand'`, and so on) maps the snapshot's `motion` to an `EagleState`. `animator.request(state)` is tried first; if it returns false, `animator.setState(state)` forces it. `setWalkSpeed(horizontalSpeed)` is called on `walk`. `animator.update(dt)` runs once per frame.
- Pitch and bank sit on a pivot group at `pivotHeightMeters` above the origin, so the body rotates about its middle. Pitch = smoothed `asin(velocity.y / speed)` in `flap`, `glide`, `dive` (zero otherwise). Bank = smoothed signed yaw rate times a gain, clamped to +/- 35 degrees. Smoothing is an exponential filter of 0.15 s.

**Transform_Effect.** Per `Actor_View`: a pooled set of 24 small additive sprites (one `Points` object, created once) that burst outward and fade over `effectSeconds`, and a scale blend: the old body scales from 1 to 0 over the first half, the new from 0 to 1 over the second half, with a slight overshoot. No new dependency.

### Cameras

`FppCamera` keeps the mouse and pointer lock and exposes `yaw` and `pitch`. Two position policies are chosen by the active form's `view`:

- `first-person`: the existing `rig.update(camera, feet, dt)`.
- `chase` (`ChaseCamera.update(camera, focus, yaw, pitch, dt, world)`): `focus = position + up * chase.height`. Wanted position = `focus - forward(yaw, pitch) * distance`. `world.raycast(focus, towardWanted, distance)`; if it hits, the camera sits `0.3 m` short of the hit. The distance eases back out with `followSeconds`. The camera looks along `(yaw, pitch)`, not at the eagle, so the crosshair stays at the screen centre.

`ViewBlend` interpolates position and field of view over `cameraBlendSeconds` when the active form's view type changes (smoothstep). The field of view is `fovDeg + sprint bonus` today; in the chase view it adds up to 12 degrees with the dive speed (`(speed - glideSpeed) / (diveSpeed - glideSpeed)`).

**Aim point.** `aimDirection()` casts a ray from the camera along its forward vector with `world.raycast(..., 150)`, takes the hit point (or the point 150 m ahead), and returns the unit vector from the eagle's centre to it. The loop passes `pitch` of this direction into the `InputFrame` for the eagle and `rig.pitch` for the soldier, so the flier needs no knowledge of the camera.

### Dive attack (client side)

`dive-attack.ts` runs once per Fixed_Step while `sim.diveActive`:

```
origin  = previous position + up * 0.4 * height          # body centre
reach   = |current - previous| + dive.reach
hit     = findActorHit(origin, sim.diveDirection, reach, snapshots without the local id, hitbox per snapshot form)
if hit: feed = actors.feed(hit.id); answer = feed.reportHit({ shooter: selfId, target: hit.id, part: 'body', damage })
        Promise.resolve(answer).then(r => r.accepted && hud.flashHit(false)); sim.endDive('hit')
```

This follows the way `fireShot` already works (the shooter's client decides and reports). A dead target is skipped by `findActorHit`.

### HUD

- `dive-indicator.ts`: a small element near the player panel. It reads `sim.cooldowns` each frame and shows "Dive ready" (green) or "Dive 7.4 s" with a thin bar; dimmed while the soldier is active and a cooldown runs.
- `hud.ts` gets `setAmmoVisible(boolean)` (hides the ammunition block and the weapon icon in the eagle form), and `setKeyHint` is called on every form change with the text from Requirement 11.
- A transient message element for "No room to change back here" (2 s). The hud already has `addWarning`; a separate `showNotice(text, seconds)` is added because warnings are permanent.

### Offline and match modes

`GameMode` gets `readonly formsEnabled: boolean` and `onTransformResult(result)`. `offline-mode` sets `formsEnabled: true`, registers the Local_Player_Feed with the registry, passes the new `NpcTarget` callback to the NPC factory, and shows the "no room" notice. `match-mode` sets `formsEnabled: false`; the game then creates the Formed_Player_Sim with `enabledForms = [soldier]`, so `transform()` returns `disabled`.

## Assets and configuration flow

1. `forms.json` names `asset.folder` (`animals/Eagle`) and `asset.model`.
2. `assets:prepare` gets an animals step: parse `config/forms.json` with a small zod schema of its own that reads only the `asset` sections (the script does not import `sim`), check every file exists (the glTF, the `.bin` and `.png` files it references, the license), then replace `public/assets/animals/<name>` and copy the files. The manifest is copied next to it for the client.
3. The client loads `${assetBase}/animals/Eagle/scene.gltf` with `GLTFLoader` (the same loader the creatures viewer uses).
4. The root `.gitignore` gets `!/assets/animals/`.
5. `CREDITS.md` already has the eagle entry; the Credits panel reads the copied license file.

## Error handling

| Situation | Behavior |
|---|---|
| `forms.json` invalid | Warning in the HUD with the bad keys; only the soldier is available; T does nothing. |
| Eagle model fails to load | Warning; `eagle` removed from the enabled forms; T does nothing. |
| Change back with no room | Refused; the notice is shown; the eagle stays. |
| Eagle leaves the horizontal bounds | Soft wall; never a respawn. |
| Animator refuses a state | `setState` forces it. |
| NPC dies while the dive runs | `findActorHit` skips dead targets; the dive ends by its other conditions. |

## Determinism and performance

- All times in the sim are counted in Fixed_Steps. The only transcendental functions used are `sin`, `cos`, `atan2`, `asin` on values derived from inputs; rules for the later multiplayer step will not use them (see below).
- Per Fixed_Step the flier makes one downward raycast. The dive sweep is one `findActorHit` over a handful of snapshots.
- The Eagle_Body allocates its clone, rig and clips once. Per frame it only updates the mixer and sets a few transforms. The model's geometry and texture are shared by all clones.
- The Transform_Effect uses one pooled `Points` object, not a sprite per particle.

## Testing approach

Verification is mostly manual with Playwright (as in the other specs), plus a few optional unit tests where the logic is pure:

- `flier` step: a table of (state, input) to state for takeoff, climb, glide sink, stall clamp, soft bounds, landing conditions.
- `dive-ability`: cooldown ticks, start conditions, end conditions.
- `form-spec` schema: valid and invalid files.
- Manual: transformation both ways, a refused change back under a low overhang, a full flight, a dive on the NPC with its health dropping, a landing, a form change in the air, the NPC firing at the eagle, and the frame time compared with the soldier.

## Open numbers to tune in the browser

The values in Forms_Config are first guesses. Those most likely to need tuning: `eagle.heightMeters` and `modelHeightMeters` (the model's perched height), the hitbox, `turnRateDegPerSec`, `pitchSpeedGain`, `glideSinkRate`, `chase.distance`, and the dive's `accel` and `reach`.

## What multiplayer adds later (not part of this feature)

| Layer | Addition |
|---|---|
| `net-client` wire | `WIRE_VERSION` 2: two small fields in `PoseSample` (a form code and a motion code), validated by whitelist. The decoder accepts only known codes. |
| `match-app` | A `transform` action (`validate`: alive, form known and enabled, cooldown; `apply`: sets `form` and `formSince`), `form` in `MatchPlayer`, the rule numbers (allowed forms, cooldown, heights in millimetres) in `MatchRules` and in the fingerprint, and `MATCH_APP_VERSION` 2. |
| `MatchSession` | `requestTransform(form)`. |
| `remote-actor.ts` | Reads `form` from the room state and `motion` from the pose stream, and sets them in its snapshots. |
| Dive damage | A `hit` action with the part `dive`, or the same `hit` with a damage value taken from the rules. The shooter's client claims it, as with the rifle. |
| `game.ts` | `match-mode.formsEnabled = true`. |

Everything on the view side (bodies, effect, camera) is already in place by then.

## As built: where the code differs from this design

These are the changes made while building it. The text above is otherwise what the code does.

| Design text | Code |
|---|---|
| `asset` in `forms.json` has `modelHeightMeters` and `pivotHeightMeters`. | It has `folder` and `model` only. `EagleAnimator` measures the perched height from the skeleton (the highest head bone plus the size of the head) and the pelvis height from the stand clip, so another model needs no numbers. |
| `FormedPlayerSim.transform()` is called by the loop with the result passed to the mode. | The transform key is handled inside `step` (the input frame's `transform` flag). The loop reads the answer with `sim.takeTransformResult()`. |
| `endDive(reason)`. | `endDive()` without an argument. |
| The hit volumes in `forms.json` are measured for the form's own height. | They are, and `resolveFormsConfig` rescales them to the 1.8 m reference that `findActorHit` expects. |
| Key hints are fixed text in the HUD. | Each form has a `keyHint` line in its Form_Spec; the game adds the transform key and the mode adds its own keys. |
| The eagle's body factory is part of the form's definition. | It is a table in `client-web/src/forms/form-bodies.ts`, keyed by form id (the data stays in `config/forms.json`). |
| The dive is tested on every step it runs. | It is also tested on the step on which it ends, because the last stretch before a pull-out is often the one that reaches the target. |
| `ActorView` holds the transform effect as sprites. | One pooled `Points` cloud (`transform-effect.ts`), as described, with the scale blend applied to a group per body. |

### Changes after the first play test

| Change | Where |
|---|---|
| The camera sits much closer: `chase.groundDistance` 1.6 m / `groundHeight` 0.55 m on the ground and `distance` 2.4 m / `height` 0.5 m in the air, blended over about half a second. | `camera/chase-camera.ts`, `config/forms.json` |
| A form that cannot fire has no crosshair and no hit marker (the dive does not flash one). | `hud.setCrosshairVisible`, `forms/dive-attack.ts` |
| After a dive the bird pulls up and climbs away (`pullUpSeconds`, `pullUpDeg`, `pullUpSpeed`) before the keys steer it again; no landing can start during that climb. | `sim/forms/flier.ts` |
| Walking and sprinting are fast (5.5 and 10 m/s); the walk clip is played at most 3 times faster. | `config/forms.json`, `creatures` animator |
| While gliding the bird flaps once every 5 to 7 seconds (`glideFlapMinSeconds`, `glideFlapMaxSeconds`, `glideFlapSeconds`). The gaps come from a seeded generator, so the same inputs give the same flaps. | `flier.ts` |
| A landing needs a real descent: more than `landMinDescent` (2 m/s) downward, not while gliding, and not during the pull-up. Touching the ground while hovering or flying level no longer lands. | `flier.ts` |
| The soft wall stands at the edge of the terrain and the bird cannot sink below its lowest point (before, it could leave the map and fall for ever). | `flier.ts` |

### Ground view and water splashes

| Change | Where |
|---|---|
| On the ground the camera is very close (`chase.groundDistance` 0.3 m, `groundHeight` 0.8 m) and always looks down at least `groundMaxPitchDeg` (-40 degrees), so only the head, neck and shoulders are in view and the player cannot swing the camera low enough to see the feet. Taking off eases the camera out to the flight view. | `camera/chase-camera.ts`, `config/forms.json` |
| Splashes, wading rings and bullet splashes only happen in large water (at least 5 000 square metres, which on this map is the sea and its river). Small pools get none. The ground map finds each connected body of water once, when the scenery is built. | `view/environment/ground-map.ts` (`inLargeWater`), `environment.ts` |

### Second round on the ground view

The 0.3 m view was too close and too stiff. The ground camera is now `groundDistance` 1.1 m, `groundHeight` 0.65 m, never looking up past `groundMaxPitchDeg` -12 degrees (so the feet stay hidden behind the body), and it trails the bird by `lagSeconds` 0.12 s, so the view follows the movement softly instead of being bolted to it. The gliding bird flaps every 3 to 4 seconds (`glideFlapMinSeconds` 3, `glideFlapMaxSeconds` 4).

### Ground speeds and running

The eagle walks at 4 m/s and runs (Shift and W) at 5.5 m/s. Above 1.2 times the walking speed its Motion_Phase is `run`: the same stepping legs as `walk`, the body leaning forward, and the wings held out as in a glide, without beating. The `run` clip is built from `walkPose(..., wingsOpen)` in `creatures` and is allowed between `stand`, `walk`, `run` and `takeoff`.

### Ground posture and legs

How the eagle carries itself on the ground is data: the `posture` section of the eagle in `config/forms.json` has `standPitchDeg` (30), `walkPitchDeg` (28), `runPitchDeg` (16) and `stanceSplayDeg` (6). Angles are the tilt of the body above the horizontal (0 level, 90 upright). The neck and head bends follow the tilt so that the gaze stays level. The legs are solved, not waved: each foot has a target on the ground relative to the hip, and `placeFoot` (in `creatures/src/eagle/eagle-parts.ts`) turns the tibia and tarsus as a two-link chain with the hock pointing back and the toes flat. In a step the planted foot slides back under the body while it carries it, then swings forward and down, so the feet stay planted and line up; the legs also splay a few degrees to the sides.

### Water

The pale band at the shore is much narrower: bluish pixels at the edge of the painted shore are drawn as water, and the foam is about a third as strong. Splashes need a water body of at least 25 000 square metres (`DEFAULT_MIN_WATER_AREA`), which is only the sea on this map.

### Later change: the eagle starts in flight

On a transformation into a flier, the body now appears in the `air` phase (flapping, hovering) instead of standing. Two keys in the eagle `flight` section of `config/forms.json` control this: `startsInFlight` (true/false) and `startLift` (metres above the ground, default 1.5). If the lifted position is blocked, the body starts at the ground position. Changing back to the soldier makes it fall and land as before.
