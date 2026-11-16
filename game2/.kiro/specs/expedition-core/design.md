# Design Document: Expedition Core

## Overview

The expedition rules run as a pure engine beside the existing movement code. Movement stays in floats and Rapier, exactly as `shooter-roam-terrain` built it. The rules see the characters only through Pose_Samples (whole centimetres), so the rules are integer-only and replay without physics.

```
 keyboard/mouse ──► Player_Input ──► Input_Frame ──► Player_Sim (float, Rapier) ──► Player_State
                         │                                   │
                         │ E, Q, G ... (later specs)         │ quantise to cm / mrad
                         ▼                                   ▼
                      Commands ─────────────────────►  Expedition_Engine.tick(poses)
                                                             │
                     Weapon_Sim events ──► core/weapon-action│
                                                             ▼
                                     Tick_Record ──► Log_Store (append, stream)
                                                             │
                                     Domain_Events ──► Presentation_Observers ──► Three.js, HUD, audio
```

## Architecture

### Package layout

```
packages/contracts/src/expedition/      types and ports only (no runtime code except tiny pure helpers)
  ids.ts            ModuleId, PartyMemberId, EntityId, ZoneId, PoiId (branded strings)
  numbers.ts        RuleInt brand, Cm3, Mrad, PerMille
  command.ts        Command, Rejection, RejectionCode
  event.ts          DomainEvent, TickRecord, LogHeader, LOG_FORMAT_VERSION
  module.ts         ExpeditionModule, ModuleContext, TickSystem, Observer, Validator, Reducer
  rng.ts            RuleRng
  log-store.ts      LogStore, LogReader
  zones.ts          Zone, PointOfInterest, ZoneConfig, ZoneQueries
  pose.ts           PoseSample
packages/expedition/src/
  engine.ts         createExpeditionEngine (Factory)
  registry.ts       buildModuleGraph: id, dependency and event-name checks, topological order (Registry)
  pipeline.ts       command validation chain and tick order (Chain of Responsibility, Pipeline)
  core-module.ts    the built-in core slice: tick, party, poses, zone membership, weapon-action
  rng.ts            pure-rand adapter that implements RuleRng
  int-math.ts       distSq, pointInPolygon, clamp, cmFromMetres
  state-hash.ts     canonical JSON + SHA-256
  log-memory.ts     in-memory LogStore adapter (Repository)
  replay.ts         replay(log) and verify(log)
  zone-config.ts    zod schema, overlap and containment checks
tools/
  choose-zones.ts   root-level Node script (like spike/rapier-terrain.ts, run with `pnpm zones:choose`):
                    raycast grid on the real Collision_File, writes zones.json candidates. It lives at the
                    root because it needs terrain-assets and physics-rapier, which the engine must not import
config/expedition/
  zones.json        Zone_Config, formatVersion 1
packages/client-web/src/expedition/
  match-bridge.ts   creates the Match, runs one Rule_Tick per Fixed_Step, routes events
  presentation.ts   Presentation_Observer registry (Observer)
  zone-overlay.ts   F6 wireframe of Zones and Points_Of_Interest
  expedition-hud.ts match time, current zone, rejection toast
```

`@game2/expedition` depends on `@game2/contracts`, `pure-rand`, `@noble/hashes`, `zod` and a canonical JSON library (RFC 8785, for example `canonicalize`; the version is pinned when the task runs). `client-web` adds `@game2/expedition` to its dependencies.

### Design patterns

Named here only, never in code comments.

| Pattern | Where |
|---|---|
| Event Sourcing | Event_Log is the truth; Match_State is a fold of Domain_Events |
| Pipeline | The fixed tick order (poses, commands, systems, apply, observers) |
| Chain of Responsibility | Command validators: core validators, then the owning module's |
| Registry | Module_Registry, and the client's Presentation_Observer registry |
| Strategy | Each Tick_System is a strategy the engine calls without knowing the module |
| Observer | Module Observers inside the tick; Presentation_Observers outside it |
| Repository | Log_Store |
| Factory | `createExpeditionEngine`, `createMemoryLogStore` |
| Adapter | `pure-rand` behind RuleRng; canonical JSON and SHA-256 behind `stateHash` |

## Components and Interfaces

### Numbers and ids (`contracts`)

```ts
type RuleInt = number & { readonly __ruleInt: true };   // Number.isSafeInteger
interface Cm3 { readonly x: RuleInt; readonly y: RuleInt; readonly z: RuleInt }
type Mrad = RuleInt;     // heading, 0 looks along -Z, same convention as Input_Frame.yaw
type PerMille = RuleInt; // 0..1000
type ModuleId = string & { readonly __module: true };   // kebab-case, for example 'wildlife'
type PartyMemberId = string & { readonly __member: true };
type EntityId = string & { readonly __entity: true };   // `<module>:<counter>` from a counter in state
```

Entity ids are sequential counters held in the Match_State (`core.nextEntity`), so they replay exactly. They identify things inside one match only. Ids that must be unique outside a match (match id, account id) come from a library behind an `IdSource` port when `multiplayer-rooms` needs them.

### Commands and events

```ts
interface Command<P = unknown> {
  readonly type: `${string}/${string}`;  // owner module id / name
  readonly actor: PartyMemberId | 'system';
  readonly payload: P;                   // RuleInt numbers only
}
interface Rejection { readonly code: string; readonly message: string; readonly command: Command }
interface DomainEvent<P = unknown> {
  readonly type: `${string}/${string}`;
  readonly payload: P;
  readonly cause?: { readonly kind: 'command' | 'system' | 'observer'; readonly by: string };
}
interface TickRecord {
  readonly tick: RuleInt;
  readonly poses: readonly PoseSample[];
  readonly commands: readonly Command[];
  readonly events: readonly DomainEvent[];
}
interface LogHeader {
  readonly logFormatVersion: 1;
  readonly matchConfig: MatchConfig;
  readonly zoneConfig: { readonly formatVersion: 1; readonly sha256: string };
  readonly modules: readonly { readonly id: ModuleId; readonly version: RuleInt }[];
}
```

### Module port

```ts
interface ExpeditionModule<S> {
  readonly id: ModuleId;
  readonly version: RuleInt;
  readonly dependsOn: readonly ModuleId[];
  initialState(ctx: InitContext): S;
  readonly commands: Readonly<Record<string, CommandHandler<S>>>;  // name -> { validate, toEvents }
  readonly reducers: Readonly<Record<string, Reducer<S>>>;         // event name -> (slice, event) => slice
  readonly systems: readonly TickSystem<S>[];                      // { name, order, period, phase, run(ctx) }
  readonly observers: readonly Observer<S>[];                      // { on: event type[], run(ctx, event) }
  readonly queries?: unknown;                                      // read-only helpers exported for other modules
}
interface ModuleContext<S> {
  readonly tick: RuleInt;
  readonly self: Readonly<S>;
  readonly core: Readonly<CoreState>;
  readonly read: <T>(moduleId: ModuleId) => Readonly<T>;   // frozen; typed via the other module's exported types
  readonly rng: RuleRng;                                     // this module's own stream
  readonly newEntityId: () => EntityId;
  readonly config: Readonly<unknown>;                        // this module's tuning from Match_Config
}
```

A module's reducers receive only its own slice. Reading another slice goes through `read`, which returns a frozen object.

Replay runs reducers only, never systems, so anything a system computed has to reach the state through an event:

- An event that depends on a random draw carries the drawn value in its payload.
- At the end of every tick in which a module drew a random number or allocated an entity id, the core emits one `core/tick-closed` event. It carries the new serialised RNG stream states and the new `nextEntity` counter. Its reducer stores them, so replay leaves the RNG and the id counter exactly where the live match left them.

### Engine

```ts
interface ExpeditionEngine {
  readonly header: LogHeader;
  readonly state: Readonly<MatchState>;
  submit(command: Command): Rejection | null;    // validation happens at submit; accepted commands queue for the next tick
  tick(poses: readonly PoseSample[]): TickRecord;
  stateHash(): string;
}
function createExpeditionEngine(deps: {
  matchConfig: MatchConfig; zoneConfig: ZoneConfig; modules: readonly ExpeditionModule<unknown>[]; log: LogStore;
}): Result<ExpeditionEngine, EngineError>;
function replay(log: LogReader, modules: readonly ExpeditionModule<unknown>[]): Promise<Result<MatchState, ReplayError>>;
function verify(log: LogReader, modules: readonly ExpeditionModule<unknown>[]): Promise<Result<void, VerifyError>>;
```

`submit` validates against the state as it is when called. The handler validates again at the start of the tick because the state may have changed in between. A Command that fails the second check is dropped and returns its Rejection through `tick`'s result list (`TickResult.rejections`), and it is never logged.

### Tick order

1. `core` records the poses (stale copies for missing members) and emits `core/zone-entered` and `core/zone-left`.
2. Queued Commands run in arrival order: the core validators, then the owner's `validate` again, then `toEvents`.
3. The Tick_Systems run in order (`order`, module id, name) when `tick % period === phase`.
4. Every new Domain_Event passes the integer check and is applied by its owner's reducer.
5. The Observers subscribed to those events run. Their events are applied. This repeats until no new events appear, at most 8 rounds.
6. The Tick_Record is appended to the Log_Store.

### Integer maths

- `cmFromMetres(m)`: `Math.sign(m) * Math.round(Math.abs(m) * 100)`, so halves round away from zero.
- `distSq(a, b)`: the exact sum while the result is below 2^53. The engine checks positions against the island bounds (±400 m with margin, so the largest squared distance is about 6.4e11, well under 2^53). Squared distances never need `bigint` on this island.
- `pointInPolygon(p, poly)`: the crossing-number test with integer cross products.
- Durations: `secondsToTicks(s, hz)` is used only when config is loaded; the rules use ticks.

### State hash

`stateHash(state)` = hex SHA-256 (from `@noble/hashes`) of the RFC 8785 canonical JSON of the Match_State. The state holds only plain objects, arrays, strings, booleans and Rule_Integers, so canonical JSON is exact.

### Zones

`zones.json`:

```json
{
  "formatVersion": 1,
  "zones": [
    { "id": "shipwreck-cove", "name": "Shipwreck Cove", "polygon": [[x, z], ...],
      "points": [ { "id": "spawn", "at": [x, y, z] }, { "id": "camp", "at": [x, y, z] } ] }
  ]
}
```

`choose-zones.ts` reads `terrain.collision.json` with the existing reader and builds a Rapier world through the existing factory. It casts a 4 m grid of downward rays, keeps walkable hits (slope at most `maxSlopeClimbAngleDeg`), and clusters them by height band and distance to `Haven_3` and to the map edge. Then it prints candidate polygons. A human picks the final polygons. The script checks the picked file (containment, overlap, `resolveSpawn` for every point) and writes it. Coastal and low ground near the edge suits `shipwreck-cove` and `tidal-shrine`, `Haven_3` sits inside `cliff-settlement`, and high wooded ground suits `jungle-observatory`. The two vault entrances go in separate places so that a wrong deduction costs a real trip.

### Client bridge

`match-bridge.ts`:

- Creates the Match_Config: seed from `crypto.getRandomValues`, or `?seed=<text>` hashed with SHA-256 (first 4 bytes); party size 1; one human member `p1` with role `unassigned`.
- In the game loop, right after `sim.step` and `weapon.step` in each Fixed_Step, it builds the Pose_Sample from `current` and submits `core/weapon-action` for each weapon event. Then it calls `engine.tick([pose])` and hands `record.events` to the Presentation_Observers.
- Rejections go to `expedition-hud.ts` as a 2-second toast.

`game.ts` changes only at the point where it runs the step loop and where it reads `spawn.json`. The weapon, viewmodel and camera code are untouched.

## Data Models

`CoreState`:

```ts
interface CoreState {
  readonly tick: RuleInt;
  readonly nextEntity: RuleInt;
  readonly party: readonly { id: PartyMemberId; kind: 'human' | 'ai'; role: string }[];
  readonly poses: Readonly<Record<PartyMemberId, PoseSample & { stale: boolean }>>;
  readonly zoneOf: Readonly<Record<PartyMemberId, ZoneId | null>>;
  readonly rng: Readonly<Record<ModuleId, string>>;  // serialised pure-rand state per stream
}
interface PoseSample {
  readonly member: PartyMemberId; readonly feet: Cm3; readonly yaw: Mrad;
  readonly grounded: boolean; readonly speedCmPerS: RuleInt; readonly sprint: boolean; readonly slowWalk: boolean;
}
```

## Error Handling

| Case | Result |
|---|---|
| Bad Match_Config or Zone_Config | Factory `err`, with the field path; the client shows a fatal HUD message |
| Registry problem (duplicate, missing dependency, cycle, event clash) | Factory `err` naming the modules |
| Non-integer number in an event | That event is dropped; the engine stops the match with `NON_INTEGER` naming the type and field (it is a module bug) |
| Observer loop over 8 rounds | Match stops with `OBSERVER_LOOP` naming the modules |
| Log version or module version mismatch | `replay` and `verify` return `err` naming the mismatch |
| Rejected Command | A Rejection to the caller; nothing is logged |

## Correctness Properties

1. Replay equality: for any accepted Command and Pose_Sample sequence, `stateHash(replay(log)) === engine.stateHash()`.
2. Verify equality: `verify(log)` succeeds for every log the engine wrote.
3. Rejections are not logged: no rejected Command appears in any Tick_Record.
4. Integer state: after every tick, every number reachable from the Match_State is a safe integer.
5. Isolation: interleaved matches give the same logs as separate ones.
6. Registry checks: duplicates, missing dependencies, cycles and event clashes are always refused.
7. Polygon test: `pointInPolygon` agrees with a reference implementation for random simple polygons.
8. Stream independence: adding draws to module A does not change the values module B draws.

Property tests use `fast-check` with at least 100 runs and the tag `Feature: expedition-core, Property N`.

## Testing Strategy

- Unit and property tests in `packages/expedition/test` with a fake module set (a counter module, a module that draws random numbers, a module with an observer chain).
- An integration test loads the real `zones.json` and the real Collision_File and resolves every point.
- A benchmark test reports the average tick time for 3,600 ticks with four members and no modules.
- Browser check: the HUD shows the zone name while walking from the spawn into another zone, and F6 shows the zone outlines.

## Open Points

- The final zone polygons need a human choice from the script's candidates. The task asks the owner to confirm them with a screenshot of the F6 overlay.
- The terrain has no water mesh. `weather-tide` decides how the sea and the tide are drawn; this spec only reserves `tidal-shrine` on low ground near the edge.
