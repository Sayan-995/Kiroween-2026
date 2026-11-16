# Last Tide Vertical Slice — Implementation Progress

**Status:** Approved — Creating Worktree  
**Start:** 2026-11-15T17:44+05:30  
**Workflow ID:** (pending)  
**Branch:** feature/last-tide-slice  
**Base commit:** bbca7f38ef60ffa4fe09c8317dbf28c63a21a13e  
**Worktree:** E:\GitHub\Kiroween-2026\Kiroween-2026\.worktrees\last-tide-slice

---

## Scope Definition

### Handoff Requirements Summary
- **Game:** The Last Tide: Secrets of Veyra
- **Genre:** 1–4 player first-person adventure/puzzle expedition  
- **Session:** ~45 minutes to explore, collect clues, avoid hazards, find Tempest Astrolabe, reach ending
- **Roles:** Archaeologist, Professor/Naturalist, Pathfinder, Vanguard/Mechanist
- **Target:** Coherent playable vertical slice (not full production game)
- **Asset Reuse:** Existing terrain, controls, simulation, weapon/view assets, package structure
- **Preference:** Environmental interaction and avoidance over combat

### Expedition Core Status (Completed)
✅ **FEAT-001:** Deterministic event-sourced expedition engine with module registry, integer rules, seeded RNG, log/replay/verify, and property tests  
✅ **FEAT-002:** Six real-terrain zones validated and published: Shipwreck Cove, Tidal Shrine, Jungle Observatory, Cliff Settlement, True Vault, Decoy Vault  
✅ **FEAT-003:** Client bridge integrated into browser loop with HUD, F3 debug, F6 zone overlay  

**Current state:** Game runs as "Astrolabe Island" with deterministic rules engine, zone tracking, and existing shooter controls/assets. No puzzle, hazard, or expedition gameplay yet implemented.

---

## Proposed Vertical Slice Scope

### Core Loop (Minimal Viable Experience)
To demonstrate the expedition loop using existing assets, the vertical slice will include:

1. **Match Start & Phases** (simplified `match-flow`)
   - Spawn at Shipwreck Cove with timed objective (15-minute demo window)
   - Two phases: Investigation → Escape
   - Simple phase trigger: investigate one clue site → escape timer starts

2. **One Puzzle Chain** (genuine multi-step `puzzles-clues`)
   - Tidal Shrine location puzzle chain
   - **Step 1:** Discover rongorongo tablet clue
   - **Step 2:** Interpret inscription (requires reading/observation)
   - **Step 3:** Ordered player actions based on interpretation
   - **Step 4:** Shrine door opens, vault clue revealed
   - Journal entries track progress

3. **One Hazard** (recoverable `traps` or `wildlife`)
   - Environmental hazard with full consequence flow
   - **Warning:** Visible cue before trigger (markings, sound, movement)
   - **Trigger:** Player enters hazard zone
   - **Consequence:** Harm accumulation, temporary debuff
   - **Countermeasure:** Recoverable action (retreat, apply item, wait)
   - Not instantly fatal; demonstrates avoidance vs. recovery choice

4. **Vault & Treasure** (minimal `match-flow`)
   - True Vault entrance opens with puzzle solution
   - Astrolabe retrieval (simple pickup)
   - Escape phase starts

5. **Win/Fail Endings** (minimal `match-flow`)
   - **Win:** Return to Shipwreck Cove spawn with Astrolabe before timer
   - **Fail:** Timer expires, or player harm reaches threshold
   - Results screen with outcome and time

### Features EXCLUDED from Vertical Slice
- ❌ Multiplayer/networking (solo only)
- ❌ Multiple puzzle chains (only Tidal Shrine)
- ❌ Role differentiation (single "explorer" role with basic capabilities)
- ❌ AI companion
- ❌ Rival expedition
- ❌ Weather/tide simulation (static environment)
- ❌ Full inventory system (Astrolabe only)
- ❌ Complex trap sequences
- ❌ Multiple escape routes (one path only)
- ❌ Equipment choices
- ❌ Wildlife encounters (except one hazard demo)

### Implementation Modules (New Packages)
1. `@game2/mod-match-simple` — phases, timer, endings
2. `@game2/mod-puzzle-tidal` — single shrine puzzle
3. `@game2/mod-hazard-demo` — one avoidance hazard
4. `@game2/mod-journal` — minimal journal UI for clues

---

## Engineering Approach

### Repository Safety
- **Preserve uncommitted work:** All modified and untracked files in baseline will remain untouched
- **Worktree strategy:** Create `E:\GitHub\Kiroween-2026\Kiroween-2026-last-tide-slice` worktree from current HEAD
- **Spec access:** Read uncommitted specs from original checkout (read-only)
- **Never read:** `game2/.env`

### Architecture Compliance
- ✅ Strict TypeScript monorepo with pnpm
- ✅ Follow SyncEngine workspace principles
- ✅ Deterministic fixed-tick rules (inject clocks, seeded RNG)
- ✅ Log as source of truth
- ✅ Inject stores, transports, clocks, leases
- ✅ Instance-scoped state — NO module-level mutable state
- ✅ Packages depend on contracts, not siblings
- ✅ Avoid hand-written crypto/IDs/encoding/networking
- ✅ **Match duration injected via MatchConfig** (15 min default, configurable for tests)
- ✅ **Reuse existing terrain/assets** — no new island geometry

### Verification Plan
- [ ] `pnpm build` passes
- [ ] `pnpm lint` passes  
- [ ] `pnpm test` passes
- [ ] Smoke test: spawn at Shipwreck Cove
- [ ] Smoke test: navigate to Tidal Shrine, complete puzzle, get clue
- [ ] Smoke test: trigger hazard and see harm feedback
- [ ] Smoke test: reach vault, retrieve Astrolabe
- [ ] Smoke test: return to spawn → win ending
- [ ] Smoke test: let timer expire → fail ending

---

## Pre-Implementation Review

### Conflicts with Existing Specifications

**Conflict 1: Match Duration**  
- Handoff: ~45 minutes
- match-flow spec: 20-30 minutes (ends at minute 40)
- **Resolution for slice:** 15-minute demo (enough for one puzzle + escape)

**Conflict 2: Puzzle Complexity**  
- puzzles-clues spec: Three chains (Shrine, Observatory, Settlement), party-size variants, capability checks
- **Resolution for slice:** One chain (Shrine only), no variants (solo only), basic interact

**Conflict 3: Hazards**  
- Full specs include: wildlife territories, trap families, Warning_Cues, Harm accumulation, Return_To_Camp
- **Resolution for slice:** One demo hazard with simple avoid/trigger outcome

**Conflict 4: Endings**  
- match-flow spec: Four escape routes, Rival interactions, alternative endings
- **Resolution for slice:** One route (return to spawn), two outcomes (win/timeout)

### Dependencies on Unimplemented Specs

The vertical slice will create **stub modules** for these full-spec features:

- `party-roles` → Stub: single "explorer" role with all capabilities at `kit` level
- `interaction-inventory` → Stub: Astrolabe as carriable flag, no full inventory
- `player-condition` → Stub: simple harm counter (0-100), fail at 100
- `senses-disturbance` → Skip: no wildlife pressure system
- `weather-tide` → Skip: static mid-tide, clear weather
- `traps` / `wildlife` → Minimal: one demo hazard entity

---

## Acceptance Tests (Before Implementation)

### Test 1: Match Start
- [ ] Player spawns at Shipwreck Cove designated spawn point
- [ ] HUD shows "Investigation" phase and 15:00 timer counting down
- [ ] F3 debug shows expedition tick and phase state
- [ ] F6 shows all six zone outlines

### Test 2: Puzzle Completion
- [ ] Player can navigate to Tidal Shrine zone (HUD zone name updates)
- [ ] Interaction prompt appears at puzzle Binding_Key location
- [ ] Submitting puzzle command advances puzzle state
- [ ] Journal entry appears with clue piece (vault bearing)
- [ ] Phase changes to "Escape" after puzzle solved

### Test 3: Hazard Avoidance
- [ ] Warning cue visible before hazard trigger zone
- [ ] Bypassing hazard: no harm
- [ ] Triggering hazard: harm counter increases, HUD feedback
- [ ] Harm reaches 100: fail ending triggered

### Test 4: Vault & Treasure
- [ ] True Vault entrance interaction enabled after puzzle
- [ ] Astrolabe retrieval updates player state (carrying flag)
- [ ] HUD shows Astrolabe carrier indicator

### Test 5: Win Ending
- [ ] Return to Shipwreck Cove spawn with Astrolabe before timer
- [ ] Match ends with "Success" result screen
- [ ] Result shows: time elapsed, outcome, clue found

### Test 6: Fail Ending
- [ ] Timer expires without returning Astrolabe: "Time Up" result
- [ ] Harm reaches 100: "Expedition Lost" result
- [ ] Result screen shows outcome and stats

---

## Decisions Log

### Decision 1: Scope
**Context:** Handoff asks for "smallest feature set that demonstrates the loop"  
**Decision:** Single puzzle, one hazard, one escape route, 15-minute timer  
**Rationale:** Proves timed objective progression, clues, pressure, treasure, explicit endings without building full expedition systems  
**Approved by:** (pending user)

### Decision 2: Multiplayer Foundations
**Context:** Handoff asks "whether multiplayer foundations fit this cycle"  
**Decision:** Solo-only for vertical slice; engine already multiplayer-ready (supports 1-4 party members)  
**Rationale:** Simulation is deterministic and party-size-agnostic per expedition-core. Networking is separate concern (`multiplayer-rooms` spec). Slice proves single-player loop first.  
**Approved by:** (pending user)

### Decision 3: Worktree Path
**Context:** Preserve uncommitted work, use dedicated feature branch  
**Decision:** `.worktrees/last-tide-slice` with branch `feature/last-tide-slice`  
**Rationale:** Keeps worktrees organized in repo structure, clear branch name, doesn't interfere with original checkout  
**Approved by:** User (2026-11-15T17:44)

### Decision 4: Puzzle Design
**Context:** User requires "genuine puzzle chain" not waypoint collection  
**Decision:** Tidal Shrine: clue discovery → interpretation → ordered action → opening  
**Rationale:** Multi-step reasoning demonstrates puzzle mechanics, not just interaction prompts  
**Approved by:** User (2026-11-15T17:44)

### Decision 5: Hazard Design
**Context:** User requires recoverable consequence flow  
**Decision:** Hazard: warning → trigger → consequence → countermeasure  
**Rationale:** Demonstrates avoidance choice and recovery mechanics  
**Approved by:** User (2026-11-15T17:44)

### Decision 6: Configurable Duration
**Context:** 15-minute default but tests need fast timeouts  
**Decision:** Inject match duration as MatchConfig parameter  
**Rationale:** Tests can set 60-second timer, smoke tests use 15 minutes  
**Approved by:** User (2026-11-15T17:44)

### Decision 7: Architecture Future-Proofing
**Context:** Exclude multiplayer but keep architecture clean  
**Decision:** Instance-scoped state, injected dependencies, no module-level mutable state  
**Rationale:** Engine already supports 1-4 party members; slice uses one without breaking architecture  
**Approved by:** User (2026-11-15T17:44)

### Decision 8: Merge Policy
**Context:** Implementation in feature branch  
**Decision:** Stop after tests/build/smoke evidence; do not merge into main  
**Rationale:** User retains approval control over integration  
**Approved by:** User (2026-11-15T17:44)

---

## Files Changed

### Module: match-simple ✅ COMPLETED

**Created files:**
1. `packages/mod-match-simple/package.json`
2. `packages/mod-match-simple/tsconfig.json`
3. `packages/mod-match-simple/eslint.config.js`
4. `packages/mod-match-simple/vitest.config.ts`
5. `packages/mod-match-simple/src/index.ts` (253 lines)
6. `packages/mod-match-simple/src/test-helpers.ts`
7. `packages/mod-match-simple/test/match-simple.test.ts` (12 tests)

**Features implemented:**
- Phase management (`investigation` → `escape` → `ended`)
- Configurable timer via `MatchConfig.tuning['match-simple.durationSeconds']`
- `pickup-treasure` command (validates member in `true-vault` zone)
- `return-to-spawn` command (validates treasure carrier in `shipwreck-cove`)
- Timer system (checks every 60 ticks for timeout)
- Outcomes: `victory`, `timeout`, `none`
- Query exports for phase, outcome, elapsed time, remaining time, treasure carrier

**Architecture verified:**
- No module-level mutable state
- Instance-scoped via `ExpeditionModule` pattern
- Injected dependencies through `ModuleContext`
- Commands rejected (not logged) when validation fails
- Events drive all state changes

---

## Files Changed (Continued)

---

## Test Results
(None yet — planning phase)

---

## Blockers
~~1. User approval required: Vertical slice scope, worktree path, and decision to proceed~~ ✅ **APPROVED 2026-11-15T17:44**  
2. **Resource constraint:** Host memory critically low (~0.8 GB free) — using light resource settings

---

## Current Step
~~**Creating worktree and verifying expedition-core baseline**~~ ✅ **COMPLETED**

### Baseline Verification Results

**Worktree Created:**
- Path: `E:\GitHub\Kiroween-2026\Kiroween-2026\.worktrees\last-tide-slice`
- Branch: `feature/last-tide-slice`
- Base: `bbca7f38ef60ffa4fe09c8317dbf28c63a21a13e`
- Status: Clean (no uncommitted changes in worktree)

**Expedition-Core Implementation (FEAT-001, FEAT-002, FEAT-003):**

Packages present:
- `@game2/expedition` — deterministic rules engine
- `@game2/contracts` — expedition ports and types
- `@game2/client-web` — client bridge

Expedition engine files (11 source files):
1. `core-module.ts` — built-in core state slice
2. `engine.ts` — factory and main engine
3. `int-math.ts` — integer helpers
4. `log-memory.ts` — in-memory log store
5. `pipeline.ts` — tick order and command validation
6. `registry.ts` — module graph validation
7. `replay.ts` — replay and verify
8. `rng.ts` — seeded RNG adapter
9. `state-hash.ts` — canonical JSON + SHA-256
10. `zone-config.ts` — zone validation
11. `index.ts` — public exports

Contract files (10 files):
- `command.ts`, `event.ts`, `ids.ts`, `log-store.ts`, `match-config.ts`, `module.ts`, `numbers.ts`, `pose.ts`, `rng.ts`, `zones.ts`

Client bridge files (4 files):
- `match-bridge.ts` — creates match, runs ticks
- `expedition-hud.ts` — phase/time/zone/rejection UI
- `presentation.ts` — observer registry
- `zone-overlay.ts` — F6 wireframe

Test files present:
- Expedition: 5 test files (`benchmark`, `building-blocks`, `engine`, `properties`, `replay`)
- Client: 2 test files (`expedition-bridge`, `zones-on-terrain`)

Zone config: `config/expedition/zones.json` present (6 zones validated per FEAT-002)

**MatchConfig.tuning field:** ✅ Already exists — can inject match duration without schema change

**Architecture confirmed:**
- No module-level mutable state in expedition package
- Instance-scoped engine with injected dependencies
- Supports 1-4 party members (slice will use 1)
- Module registry ready for new modules

**Resource constraint:** Memory critically low (0.8 GB), spawn gate paused. Using light steps only; deferring full build/test until implementation complete or memory frees.

---

## Current Step
**Implementing puzzle-tidal module (clue discovery, interpretation, ordered activation)**

---

## Remaining Work
~~1. User review and approval of this plan~~ ✅ **APPROVED with adjustments**  
2. **IN PROGRESS:** Create worktree at `E:\GitHub\Kiroween-2026\Kiroween-2026\.worktrees\last-tide-slice` on branch `feature/last-tide-slice`
3. **IN PROGRESS:** Verify expedition-core baseline — record exact implemented files and build/test results
4. Implement minimal modules in priority order:
   - `@game2/mod-match-simple` (phases, configurable timer, endings)
   - `@game2/mod-puzzle-tidal` (multi-step Tidal Shrine chain)
   - `@game2/mod-hazard-demo` (warning → trigger → consequence → countermeasure)
   - `@game2/mod-journal` (minimal journal UI for clues)
5. Client integration for puzzle interactions and journal UI
6. Run verification suite (light settings)
7. Execute all acceptance tests
8. Document smoke test results
9. **STOP** — do not merge into main

---

**Next Step:** Present this plan to user for approval before implementation begins.
