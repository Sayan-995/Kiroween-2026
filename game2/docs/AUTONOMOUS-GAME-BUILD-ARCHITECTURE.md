# The Last Tide: Autonomous Game Build Architecture

**Status:** implementation contract  
**Target:** `game2`  
**Game:** *The Last Tide: Secrets of Veyra*  
**Primary constraint:** bots must build a bounded complete game with little supervision, limited context, finite retries, and no uncontrolled review loops.

## 1. Credit budget and scope boundary

The project budget is **2,000 Kiro credits**, not 2,000 language-model tokens. Kiro consumes credits fractionally per request; short, focused requests usually cost less than long, complex requests. There is no stable token-to-credit conversion, so the control plane measures the balance reported by Kiro before and after each task instead of estimating tokens.

The 2,000-credit ceiling is a hard portfolio budget. It is enough to attempt a bounded Complete Game v1 only if tasks reuse existing code/assets, use deterministic automation for validation, avoid broad prompts, and stop failed branches instead of looping. The budget is not a guarantee that every listed milestone will fit. If actual consumption exceeds a milestone ceiling, the scheduler must reduce optional content or request a user decision; it must never silently spend another milestone's allocation.
The bots must build **Complete Game v1**, not the future production vision.

### Complete Game v1

- First-person adventure-puzzle game using the existing island, movement, collision, camera, HUD, weapon model, and six placed locations.
- One to four player-compatible domain model, with one local player and server-authoritative online rooms delivered by the final multiplayer milestone.
- Configurable 15-minute default expedition; production tuning may later use 45 minutes.
- Four selectable roles: Archaeologist, Professor, Pathfinder, Vanguard.
- Three clue routes: Tidal Shrine, Jungle Observatory, Cliff Mechanism.
- One deterministic environmental timeline: calm, rising tide, storm, last tide.
- Three wildlife behaviors: monkey thief, boar territory/charge, crocodile water territory.
- Four recoverable traps: pressure plates, dart lane, flood chamber, counterweight.
- One deterministic rival expedition agent.
- One simple commandable AI companion for missing capabilities or disconnected players.
- Central vault, Tempest Astrolabe, return-to-cove extraction, timeout failure, and one secret “restore” ending.
- Shared journal, objectives, interaction prompts, role ability status, timer, threat warning, and result screen.
- Existing geometry and primitives are sufficient. New generated terrain, custom character art, cinematics, voice acting, matchmaking service, monetization, accounts, and production deployment are outside v1.

A feature not listed above is forbidden unless the user changes this contract.

## 2. Non-negotiable engineering rules

1. The accepted event log is the source of truth for match progress. Projections, journals, HUD state, checkpoints, and snapshots are derived.
2. Rejected commands produce an error and append no event.
3. Domain rules use integer ticks, integer quantities, strings for potentially large values, injected seeded randomness, and injected ports. They never read wall-clock time, files, network, or global randomness.
4. Rapier and Three.js floats stay in adapters. Adventure rules consume quantized observations such as zone entry, interaction range, and integer millimetres where position is needed.
5. Each room owns every mutable object. No module-level mutable registry, timer, player map, random generator, or cache.
6. Optional features implement contracts and import no concrete sibling package.
7. Wire dependencies only in composition roots (`client-web` and the future server).
8. Persisted event and network message formats have explicit versions.
9. Large reads are streamed. Event repositories expose async iteration, not “load all”.
10. Libraries provide IDs, validation, WebSocket framing, encoding, hashing, and signatures. Pin exact versions.
11. Keep the existing user checkout untouched. Bots work in `.worktrees/last-tide-slice` on `feature/last-tide-slice` until review.
12. Never read, copy, upload, print, or log `game2/.env`, AWS credentials, SSH material, or Kiro credentials.

## 3. Runtime architecture

```text
Input/UI
  -> Client command adapter
  -> local prediction for movement only
  -> versioned transport
  -> authoritative Room
       -> command validation chain
       -> module decision function
       -> accepted domain events
       -> append-only EventRepository
       -> reducers/projectors
       -> room snapshot
  -> snapshot/event transport
  -> client projections, interpolation, HUD and views
```

### Command flow

1. Boundary validates shape and size with the existing validation library.
2. Room checks actor membership, command sequence, match phase, rate limit, and capability.
3. The owning module validates current state and emits zero or more events.
4. Zero events with a rejection result means nothing is appended.
5. Repository atomically appends events using expected room sequence.
6. Room applies events to projections in sequence order.
7. Server acknowledges the client command and broadcasts relevant changes.

### Event envelope v1

```ts
interface GameEventV1<TType extends string, TPayload> {
  readonly formatVersion: 1;
  readonly roomId: string;
  readonly sequence: string;
  readonly tick: string;
  readonly type: TType;
  readonly actorId?: string;
  readonly payload: TPayload;
}
```

`roomId`, event IDs, and player IDs enter through injected ID ports. Modules never generate IDs directly.

### Core room state

```ts
interface RoomState {
  readonly roomId: string;
  readonly tick: string;
  readonly phase: 'lobby' | 'expedition' | 'vault' | 'escape' | 'won' | 'failed';
  readonly deadlineTick: string;
  readonly party: ReadonlyMap<string, PartyMember>;
  readonly objectives: ObjectiveProjection;
  readonly inventory: InventoryProjection;
  readonly world: WorldProjection;
  readonly puzzles: PuzzleProjection;
  readonly traps: TrapProjection;
  readonly wildlife: WildlifeProjection;
  readonly rivals: RivalProjection;
  readonly journal: JournalProjection;
  readonly outcome?: MatchOutcome;
}
```

Reducers return new frozen state or controlled room-owned structures. The engine is unaware of game-specific event payloads beyond the registered module contract.

## 4. Package boundaries

### Existing packages retained

- `@game2/contracts`: shared immutable data, ports, commands, events, snapshots, module interfaces.
- `@game2/sim`: fixed-step player and weapon/tool simulation.
- `@game2/physics-rapier`: physics adapter.
- `@game2/terrain-assets`: collision and visual asset loading.
- `@game2/client-web`: browser composition root, rendering, input, audio and HUD.

### Game packages

- `@game2/engine`: room lifecycle, command routing, event application, snapshots, module registry.
- `@game2/mod-match-simple`: timer, phases, treasure possession, extraction and outcomes.
- `@game2/mod-journal`: projection from accepted clue/objective events.
- `@game2/mod-party-roles`: role selection, capabilities and missing-role fallback.
- `@game2/mod-interaction-inventory`: range-authorized interactions, item ownership and transfers.
- `@game2/mod-puzzles`: three authored puzzle state machines and vault puzzle.
- `@game2/mod-weather-tide`: deterministic phase schedule and world-state transitions.
- `@game2/mod-traps`: four trap state machines.
- `@game2/mod-wildlife`: deterministic animal state machines.
- `@game2/mod-rival`: rival objective agent.
- `@game2/mod-ai-companion`: commandable fallback companion.
- `@game2/server`: Node composition root and room scheduler.
- `@game2/transport-ws`: WebSocket adapter implementing contracts ports.
- `@game2/store-memory`: test/development event and snapshot repository.

Modules depend only on `contracts`. The engine, client, and server composition roots may depend on modules. A module must not import another module; coordination occurs through shared events and queries declared in `contracts`.

## 5. Module contract

```ts
interface GameModule<TState> {
  readonly id: string;
  initialState(context: InitialModuleContext): TState;
  decide(context: DecisionContext<TState>, command: GameCommand): DecisionResult;
  reduce(state: TState, event: GameEventV1<string, unknown>): TState;
  tick?(context: TickContext<TState>): readonly ProposedEvent[];
}

interface DecisionResult {
  readonly accepted: boolean;
  readonly events: readonly ProposedEvent[];
  readonly rejection?: { readonly code: string; readonly message: string };
}
```

The engine assigns sequence, tick, room and generated IDs after a decision is accepted. A module’s `tick` receives the current integer tick and seeded random port. It does not schedule timers.

## 6. Detailed game systems

### Match and timer

- `MatchConfig` contains `durationTicks`, phase thresholds, spawn zone and extraction zone.
- `StartMatch` freezes the admitted party and seed.
- Timer advances from authoritative fixed ticks.
- `MatchPhaseChanged` is emitted once per threshold.
- `TreasureClaimed` moves the match to `escape`.
- `PlayerEnteredExtraction` wins only when the Astrolabe carrier is present.
- Deadline emits `MatchFailed { reason: 'timeout' }` once.
- Terminal matches reject gameplay commands.
- Tests use a short injected duration and never wait on real time.

### Roles

Each role grants capability IDs rather than custom conditional code:

| Role | Capabilities |
|---|---|
| Archaeologist | `translate`, `authenticate`, `excavate` |
| Professor | `analyse`, `predict-tide`, `craft-antidote` |
| Pathfinder | `track`, `climb-route`, `place-rope` |
| Vanguard | `move-heavy`, `repair`, `fast-revive` |

For parties smaller than four, deterministic secondary kits cover missing mandatory capabilities. Specialists receive lower action cost or extra information; every mandatory puzzle remains solvable by every legal party size.

### Interactions and inventory

- Client performs a visual raycast and sends an interaction target ID.
- Authority verifies target state, zone and quantized range through an injected spatial query port.
- Items are unique IDs in exactly one location: world, player, mechanism or consumed.
- Transfer events atomically remove and add ownership.
- Duplicate pickup, impossible range and stale target commands are rejected without events.
- Carrying the Astrolabe changes movement through a derived status, not by mutating movement configuration globally.

### Puzzle model

Each puzzle is an authored finite state machine with data-driven clue text and solution parameters selected from a validated seeded variant.

A mandatory puzzle has:

1. Discoverable warning/context.
2. At least two clues.
3. A deduction the player can explain.
4. One or more deliberate interactions.
5. Clear feedback for correct and incorrect attempts.
6. Recovery after an incorrect attempt.
7. A terminal solved state emitted once.

#### Tidal Shrine

- Discover tide tablet and three weathered symbols.
- Journal records clue facts, never the final answer.
- Seed selects one validated ordering from an authored table.
- Player activates Moon, Wave and Shell pedestals.
- Wrong order resets pedestals, advances the nearby flood hazard and records no fake clue.
- Correct order emits `PuzzleSolved` and `LensRecovered('moon')`.

#### Jungle Observatory

- Recover two star fragments and observe a landmark bearing.
- Rotate three mirrors to an authored seeded alignment.
- Monkey may move one loose fragment to a known reachable perch.
- Solving emits `LensRecovered('stars')`.

#### Cliff Mechanism

- Read wind flags, repair one gear, and set counterweights.
- Boar can be avoided or lured to break a rotten barrier providing an alternate route.
- Solving emits `LensRecovered('sun')`.

#### Vault

- Requires any two lenses to open a decoy-risk route; all three identify the true route.
- Counterweight trap starts when the Astrolabe is removed.
- Claiming begins escape. Returning it before extraction creates the restore ending.

### Weather and tide

- Timeline is a pure function of authoritative tick and match configuration.
- Visual rain, lighting, sounds and water meshes are client projections.
- Rules receive discrete states only: `calm`, `rising`, `storm`, `last-tide`.
- Routes use authored open/closed states; terrain is never regenerated during a match.
- A phase transition toggles explicit interaction/collision IDs through an adapter.

### Traps

Every trap uses:

```text
safe -> warned -> armed -> triggered -> consequence -> recovering -> safe/disarmed
```

- Pressure plates: dust/plate visual warning; ordered crossing or weight countermeasure.
- Dart lane: holes and prior impacts warn; cover/timing/disarm countermeasures.
- Flood chamber: water marks warn; valve or alternate elevated route.
- Counterweight: chains and balance gauge warn; replacement weight or repair lock.

No trap causes unexplained permanent elimination. Consequences are injury, dropped item, route closure, disturbance increase or time loss. Solo recovery must always exist.

### Wildlife

Wildlife updates at a lower configured frequency than movement. It uses deterministic finite state machines and injected seeded choice among authored waypoints.

```text
idle -> notice -> investigate -> warn -> chase -> disengage -> return
```

- Monkey: observes, steals one eligible item, moves to reachable perch, trades for bait or drops on disengage.
- Boar: patrols territory, warns, charges on continued intrusion, can break tagged rotten barriers.
- Crocodile: occupies water territory according to tide, notices water movement, disengages on land boundary or bait diversion.

Animals never spawn in camera view, teleport, select unreachable destinations, or remove a mandatory quest item permanently. A stolen mandatory item always has a deterministic recovery route.

### Rival expedition

Use an authored objective state machine, not an open-ended planner:

```text
search clue -> travel -> inspect -> interfere/trade -> pursue vault -> contest treasure -> escape
```

The rival reads public world events and its own known clues. It cannot know undiscovered player information. Catch-up rules adjust travel delay within configured bounds but cannot teleport. Rival interference may add a decoy marker or temporarily occupy a route; it cannot make the game unsolvable.

### AI companion

Command vocabulary is intentionally small: follow, wait, move to marker, operate target, carry item, distract animal and revive. The companion executes a requested capability after authority validates path availability and role capability. It may point out discovered evidence but never chooses a puzzle answer.

### Player condition

- Conditions: healthy, injured, poisoned, incapacitated.
- Incapacitation allows rescue; solo mode returns the player to the last safe camp with deterministic time and item penalties.
- No player is removed from an active match.

## 7. Multiplayer architecture

### Authority

- Server owns match tick, physics validation, puzzle state, inventory, AI, traps and outcome.
- Clients send input sequences and high-level interaction commands.
- Clients may predict only their own movement and cosmetic tool feedback.
- Adventure actions appear only after acknowledgement.

### Rates

- Movement simulation: existing 60 Hz unless profiling requires a compatible configured rate.
- Adventure/AI decisions: 10 Hz or event-driven.
- Server snapshots: 15–20 Hz.
- Remote avatar rendering: buffered interpolation approximately 100 ms behind received state.

### Protocol

All messages use a discriminated `protocolVersion: 1`. Input contains monotonically increasing sequence strings. Snapshots acknowledge the last processed input. Validate message size, enum values, finite adapter numbers, sequence window and command frequency.

### Rooms

- One `Room` instance per match.
- Room dependencies: repository, snapshot store, transport hub, clock/tick source, lease, ID generator, seeded RNG factory, physics/spatial adapter and logger.
- Lobby admits one to four unique players.
- Disconnect reserves the slot, then activates companion control after a grace period.
- Reconnect restores the slot from authoritative state.
- Late join is allowed before the vault phase only.

### Known physics scalability defect

The current Rapier adapter steps the world while placing each character. This creates unnecessary work as player count grows. Before multiplayer, refactor the adapter to stage all kinematic translations and perform one world step per simulation tick. Preserve existing character-controller behavior and prove it with regression tests and a capacity benchmark. Do not increase room capacity beyond four based on headless physics numbers alone.

## 8. Client implementation

The browser client has four layers:

1. **Adapters:** input, WebSocket, byte source, clock and storage.
2. **Presentation model:** projections transformed into immutable view data.
3. **World views:** terrain, interaction markers, weather states, primitive animals/NPCs, trap indicators and effects.
4. **HUD:** timer, objective, prompt, journal, role, condition, carried item, connection and result.

Use existing meshes whenever possible:

- Existing weapon view becomes an expedition tool presentation; firing may remain only as a loud flare/tool action.
- Colored primitives and existing environment props represent pedestals, lenses, animals and rivals in v1.
- Interaction markers are data-driven positions at the six existing locations.
- No new large texture, model or audio dependency is allowed for v1.

The client must expose a developer scenario selector that starts deterministic short configurations for smoke testing. It must not bypass authority rules.

## 9. Persistence and recovery

### Repository ports

```ts
interface EventRepository {
  append(roomId: string, expectedSequence: string, events: readonly GameEventV1<string, unknown>[]): Promise<AppendResult>;
  stream(roomId: string, afterSequence?: string): AsyncIterable<GameEventV1<string, unknown>>;
}

interface SnapshotRepository {
  loadLatest(roomId: string): Promise<RoomSnapshot | undefined>;
  save(snapshot: RoomSnapshot): Promise<void>;
}
```

- Development uses injected memory adapters.
- Snapshot every configured number of accepted events and at phase transitions.
- Recovery loads one snapshot and streams later events.
- Snapshot is an optimization and can be deleted and rebuilt.
- Compaction never deletes the authoritative event log in v1.

## 10. Autonomous build control plane

Bots must not infer the next task from chat history. The repository contains the plan and machine-readable state.

### Required control files

```text
game2/.agents/autonomous/build-plan.json
game2/.agents/autonomous/build-state.json
game2/.agents/autonomous/decisions.md
game2/.agents/autonomous/reports/<task-id>.md
```

`build-state.json` is the only task scheduler state. It records task status, base commit, worktree, attempt count, last test command, result and blocker. Reports are capped at 40 lines.

### Task schema

```json
{
  "id": "M1-T1",
  "goal": "one observable outcome",
  "dependsOn": [],
  "allowedPaths": [],
  "forbiddenPaths": ["game2/.env"],
  "acceptanceCommands": [],
  "semanticChecks": [],
  "maxAttempts": 2,
  "review": "none|risk|milestone",
  "status": "pending|ready|running|passed|blocked|failed"
}
```

An agent may modify only `allowedPaths`. A required cross-boundary change becomes a decision request and stops the task.

### Scheduler algorithm

```text
read build-state
if terminal: stop
choose first ready task whose dependencies passed
verify clean task worktree/checkpoint
run one coder with compact task packet
run targeted deterministic commands
if pass: commit and mark passed
if fail and attempt=1: run one repair with only failure output and diff
if fail again: mark blocked and stop that dependency branch
if review required: run one reviewer once
if reviewer rejects: run one repair, rerun review once, then block
at milestone: run package tests/lint/build once
update progress and continue only while resource and token budgets permit
```

There is no “continue until approved” instruction anywhere.

## 11. Loop-prevention policy

### Hard limits

- Parallel agents: 1 on a 16 GB host.
- Coder attempts per task: 2 total.
- Review rounds: 1 initial review plus 1 verification after repair.
- Test reruns without a code/config change: 1.
- Full-suite runs: once per milestone and once before release.
- Wall time per task: 30 minutes.
- Files changed per task: target 6; hard stop at 12 unless task explicitly allows more.
- A bot cannot extend its own limits.

### Failure classification

| Failure | Action |
|---|---|
| Environment, auth, network, missing tool, OOM | Block immediately; no code repair |
| Compile or deterministic test failure caused by diff | One repair attempt |
| Flaky/non-reproducible test | Re-run once; then block as infrastructure issue |
| Reviewer style preference | Record, do not repair |
| Reviewer correctness/security issue | One repair and one verification |
| Scope ambiguity or new dependency | Decision request; stop |
| Existing unrelated failure | Record baseline evidence; do not modify unrelated code |

### Reviewer contract

A reviewer must return exactly:

```text
VERDICT: APPROVE | REJECT | INCONCLUSIVE
MUST_FIX:
- severity, file, observable failure, required behavior
EVIDENCE:
- command/test or exact reasoning
OPTIONAL:
- non-blocking suggestions
```

Only correctness, security, data loss, determinism, acceptance-test failure and contract violation may reject. Style, naming preference, speculative future scale and unrelated pre-existing findings cannot reject.

After two rejected reviews the task becomes `blocked`; the system does not grant another pass while the user sleeps.

## 12. Credit and context-minimization policy

1. Each task prompt is at most 250 words and references paths instead of pasting specifications.
2. An agent reads only the task packet, package manifest, directly affected contracts, allowed source files and failing test output.
3. Never inject full chat history, all specifications or previous reports.
4. Summaries contain changed files, behavior, command results and blocker only.
5. Tests, lint, builds, Git checks, task selection and retry decisions run without an LLM.
6. Mechanical scaffolding uses existing package templates and scripts.
7. No general “review the whole codebase” task.
8. Use the least expensive capable model for bounded coding. Use the strongest model only for the contracts/protocol review and final release review.
9. Cache one package map and one contracts summary; invalidate only when those files change.
10. Stop when acceptance passes. Do not refactor afterward.

### 2,000-credit allocation

| Budget area | Credit ceiling | Purpose |
|---|---:|---|
| Control plane and architecture reconciliation | 50 | Build-state files and task packets |
| M1 vertical slice | 200 | Match, journal, first puzzle, hazard, endings |
| M2 roles and inventory | 160 | Capabilities and party-size fallback |
| M3 complete puzzle/vault content | 240 | Two additional routes and vault |
| M4 weather, tide and traps | 180 | Deterministic environment pressure |
| M5 wildlife and conditions | 220 | Three animal FSMs and recovery |
| M6 rival and companion | 200 | Bounded autonomous characters |
| M7 authoritative server | 300 | Rooms, event store, protocol and transport |
| M8 multiplayer client | 250 | Prediction, interpolation and reconnect UI |
| M9 integration and release | 120 | Accessibility, endings and final gate |
| Contingency reserve | 80 | One approved critical repair only |
| **Total** | **2,000** | Hard ceiling |

These are ceilings rather than targets. Unused credits return to the reserve only after a milestone passes. A bot cannot transfer credits between milestones. The user may approve a transfer after seeing completed behavior, remaining work and current balance.

### Credit accounting

`build-state.json` records at workflow start and after every agent request:

```json
{
  "creditBudget": 2000,
  "creditBalanceAtStart": null,
  "creditBalanceLastSeen": null,
  "creditsConsumedMeasured": null,
  "milestoneCeilings": {},
  "activeMilestoneSpent": null,
  "reserveRemaining": 80
}
```

Values remain `null` when Kiro does not expose a reliable balance to the runner. In that case, the scheduler uses request-count limits as the fail-safe: one coder request per task, one repair request only after a deterministic failure, and reviews only where the milestone table requires them. It must not invent credit measurements.

### Automatic credit stops

- At 1,500 measured credits consumed: freeze new optional content and finish the active acceptance path.
- At 1,800 measured credits consumed: stop starting milestones; run only deterministic checks and prepare a handoff.
- At 1,920 measured credits consumed: reserve is protected. No model request runs without explicit user approval.
- If balance cannot be measured: stop after 24 coder requests, 8 repair requests, and 4 reviewer requests across the whole project, or earlier when milestone request limits are exhausted.
- A request that returns no usable patch still counts as an attempt.
- Context compaction, repeated explanation, status narration and review of unchanged code are not valid reasons to spend credits.

### Scope degradation order

If credits run short, preserve a complete playable path and remove features in this order:

1. Reduce cosmetic polish and optional journal prose.
2. Use one authored variant per secondary puzzle instead of several.
3. Simplify rival behavior to deterministic route competition.
4. Replace the commandable companion with deterministic missing-capability actions.
5. Keep only two wildlife types.
6. Deliver multiplayer-ready server contracts and a two-client smoke path; defer matchmaking polish.

Never remove the start, clue deduction, puzzle interactions, recoverable hazard, treasure, extraction, timeout ending, deterministic log, or room isolation. The result must remain a complete game loop rather than a collection of disconnected systems.

## 13. Milestone DAG

| ID | Deliverable | Depends on | Gate | Review |
|---|---|---|---|---|
| M0 | Baseline, worktree, control files, package map | — | existing tests/build | none |
| M1 | Match, journal, Tidal Shrine, one hazard, treasure/extraction vertical slice | M0 | success + timeout + rejection tests; playable smoke | milestone |
| M2 | Roles, capabilities, inventory and interaction authority | M1 | 1/2/3/4-player solvability matrix | risk |
| M3 | Observatory, Cliff Mechanism, vault and three-lens content | M2 | all authored variants solvable | milestone |
| M4 | Weather/tide and four traps | M3 | deterministic replay; no softlocks | risk |
| M5 | Wildlife and player conditions | M4 | FSM transition tests; mandatory-item recovery | milestone |
| M6 | Rival and AI companion | M5 | no hidden knowledge; command/fallback tests | risk |
| M7 | Server rooms, event store, protocol and WebSocket adapter | M2 | isolation, validation, reconnect and replay tests | risk |
| M8 | Multiplayer client prediction/interpolation and remote avatars | M7 | two-client latency smoke; no adventure prediction | milestone |
| M9 | Full game integration, accessibility and endings | M3–M8 | release matrix below | final |

A milestone can proceed around a blocked independent branch, but M9 cannot pass while a listed Complete Game v1 feature is blocked.

## 14. Acceptance matrix

### Domain

- Same seed, configuration and accepted commands produce byte-equivalent event sequences and projections.
- Rejected commands append nothing.
- Reload from event stream matches live state.
- Deleting snapshots does not change rebuilt state.
- Terminal match emits one outcome only.

### Gameplay

- Player can start at Shipwreck Cove, obtain clues, solve each route and open the vault.
- Every puzzle variant has a solver test for party sizes one through four.
- Every wrong puzzle action gives feedback and retains a recovery path.
- Every trap warns before its main consequence.
- Every mandatory item can be recovered.
- Claiming and extracting the Astrolabe wins.
- Deadline fails the expedition.
- Returning the Astrolabe after learning the truth produces the restore ending.

### Multiplayer

- Two rooms run simultaneously without shared state.
- One to four clients join; fifth is rejected without an event.
- Duplicate/out-of-order inputs are safely ignored or rejected.
- Disconnect/reconnect preserves player identity and inventory.
- AI fallback cannot duplicate a player or item.
- Malformed and oversized messages close or reject safely.

### Client

- HUD shows timer, objective, prompt, journal and outcome.
- Keyboard-only interaction is possible.
- Puzzle information does not rely on color or audio alone.
- Fatal asset/network errors show actionable messages.
- Existing movement, collision and respawn tests remain green.

### Performance

- Four server-controlled players fit comfortably inside the configured tick budget on the reference machine.
- Client frame time is profiled with four primitive remote avatars and active effects.
- Event stream is iterated, never loaded entirely.
- No per-player physics world step.

## 15. Risk register

| Risk | Detection | Required mitigation | Stop condition |
|---|---|---|---|
| Infinite fix/review loop | attempt/review count | hard limits in build-state | block after limits |
| Credit exhaustion | workflow budget threshold | compact packets, no broad review | checkpoint and stop |
| Host OOM | available memory below 2 GB local or provider threshold | one agent; 16 GB remote host | do not spawn/build |
| Uncommitted work loss | dirty original checkout | isolated worktree; path allowlist | stop on target mismatch |
| Secret exposure | access to `.env`, `.aws`, `.ssh` | forbidden paths; Linux sandbox; no credential mounts | terminate task and rotate exposed secret |
| Puzzle softlock | model checker/solver cannot reach solved state | authored finite variants and recovery transitions | reject milestone |
| Dynamic party deadlock | capability unavailable | secondary kits/AI fallback; solvability matrix | reject role milestone |
| Wildlife loses quest item | item has no reachable recovery state | eligible-item rules and fixed recovery perch | reject wildlife milestone |
| Rival cheats | acts on unknown clue or teleports | explicit knowledge and travel state | reject rival milestone |
| Float divergence | domain event differs across replay | integer rules; quantized adapter observations | reject deterministic gate |
| Physics scaling | tick cost rises with per-character world steps | batch movement and one world step | block multiplayer |
| Event log growth | unbounded materialization | async stream and snapshots | reject repository implementation |
| Client-authoritative cheating | client directly changes objective/item | server authority and validation | security rejection |
| Timer makes puzzles unfair | repeated timeout before meaningful choice | mode config and phase telemetry | product decision request |
| Generated asset inconsistency | scale/pivot/collision mismatch | no generated assets in v1; later asset contract | defer asset |
| Network disconnect during final puzzle | required actor absent | grace period then AI capability fallback | reject reconnect gate |
| Flaky browser smoke | inconsistent reruns | deterministic developer scenario and captured seed | infrastructure block |
| Scope growth | task requests unlisted feature | Complete Game v1 allowlist | reject task |

## 16. Remote overnight execution

Use the official KiroCrew cloud launcher rather than custom infrastructure.

- Recommended minimum: `light-x86`, 16 GB RAM, one worker.
- Use SSM transport and no inbound ports.
- Use a least-privilege launcher profile, never the root identity.
- Keep AWS and Kiro credentials outside agent-visible workspaces.
- Configure an eight-hour maximum session and budget alerts.
- Stop the instance after the nightly checkpoint; do not leave it 24/7 merely because the service supports it.
- Every task commits to the feature branch before the next task.
- No automatic merge, deployment, force push, branch deletion or AWS resource deletion.
- The morning report lists passed tasks, blocked tasks, commits, tests and estimated remaining work.

### Nightly sequence

```text
verify remote health and free memory
fetch feature branch
verify expected base and clean worktree
read build-state only
run ready tasks sequentially within budget
run milestone gate only when milestone tasks pass
commit progress
write morning report
stop the worker instance
```

A pending question, authentication prompt, failing environment, resource pressure or exhausted retry ends the night safely.

## 17. Compact agent prompts

### Coder

```text
Implement task <ID> from game2/.agents/autonomous/build-plan.json.
Read only its allowedPaths and directly imported contracts. Preserve architecture rules in AUTONOMOUS-GAME-BUILD-ARCHITECTURE.md. Do not touch forbidden or unrelated files. Run only acceptanceCommands. If an environment failure occurs, stop without changing code. Report changed files, behavior, commands and result in <=20 lines. Do not refactor after tests pass.
```

### Repair

```text
Repair task <ID>, attempt 2 of 2. Read its current diff and the attached failing command output only. Make the smallest correction within allowedPaths. Do not add features or suppress tests. Run the failed command and task acceptance commands once. If still failing, mark blocked and stop.
```

### Reviewer

```text
Review task <ID> against its semanticChecks and diff only. Reject solely for observable correctness, security, data-loss, determinism or contract failures. Ignore style and unrelated existing issues. Return the required VERDICT/MUST_FIX/EVIDENCE/OPTIONAL format. This review runs once; make every rejection concrete and testable.
```

## 18. Immediate implementation order

1. Pause the current local worker and checkpoint the untracked `mod-match-simple` and `mod-puzzle-tidal` work without merging.
2. Add control files and record the current attempt as M1.
3. Finish only M1 before starting another package.
4. Wire M1 into the existing bridge, client interactions and HUD.
5. Run targeted package tests, then one M1 build/lint/smoke gate.
6. Review M1 once. Apply at most one repair.
7. Present the playable slice and diff to the user.
8. Continue to M2 only after M1 is accepted and a realistic remaining credit budget is recorded.

This document governs autonomous implementation. Chat suggestions and agent-generated reports cannot silently expand or weaken it.
