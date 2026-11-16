# Last Tide implementation handoff

## User request
Develop `E:\GitHub\Kiroween-2026\Kiroween-2026\game2` into the proposed adventure-puzzle game. Use as few tokens and new assets as practical; reuse the current terrain, controls, simulation, weapon/view assets, and package structure.

## Agreed direction
- Working title: **The Last Tide: Secrets of Veyra**.
- First-person adventure/puzzle expedition for 1–4 players; four is ideal, smaller parties supported through secondary kits or later AI assistance.
- A party has about 45 minutes to explore an island, collect and interpret clues, avoid wildlife and traps, locate the Tempest Astrolabe, and reach a clear success/failure ending.
- Roles/capabilities: Archaeologist, Professor/Naturalist, Pathfinder, Vanguard/Mechanist.
- The first implementation should be a coherent playable vertical slice, not an attempt at the complete production game.
- Prefer environmental interaction and avoidance over combat. The existing weapon may be retained only where useful or adapted later.

## Scope guidance
Inspect the existing code and the substantial uncommitted specifications under:
- `game2/.kiro/specs/`
- `game2/.agents/tasks/expedition-core/`

Choose the smallest feature set that demonstrates the loop using existing assets. It should include a start, timed objective progression, clues/puzzle interactions, hazards or pressure, treasure discovery, and explicit win/failure feedback. Decide from the existing specs whether multiplayer foundations fit this cycle or whether the simulation should first be multiplayer-ready locally.

## Repository safety
- Repository root: `E:\GitHub\Kiroween-2026\Kiroween-2026`
- Previous observed branch/base: `main` at `bbca7f38ef60ffa4fe09c8317dbf28c63a21a13e`; verify before work.
- The checkout contains many modified and untracked files. Preserve all user work.
- Use a worktree for implementation. Read needed uncommitted specs from the original checkout without overwriting them.
- Never read, expose, or log `game2/.env`.

## Engineering constraints
- Strict TypeScript and pnpm workspace monorepo.
- Follow existing architecture and SyncEngine workspace principles.
- Deterministic fixed-tick rules. Inject clocks and seeded randomness; no rule-level wall-clock, unseeded randomness, network, files, or floats where prohibited.
- The log is the source of truth. Derived state must be rebuildable.
- Inject stores, transports, clocks, and leases. No module-level mutable singleton state. Isolate state per room.
- Packages depend on contracts ports, not concrete siblings.
- Avoid hand-written cryptography, IDs, encoding, networking framing, and other general-purpose primitives.
- Rejected actions are not logged. Version persisted/log/hash formats.
- Minimize dependencies, code volume, generated assets, and unrelated refactoring.

## Completion proof
- Actual playable code, not only documents.
- Relevant build, test, and lint commands pass.
- Document and perform a smoke test proving the expedition can start and reach both a success and a failure ending.

## Instruction for the receiving KiroCrew session
The user has authorized implementation. Launch an implementation workflow from this handoff, inspect the referenced specs/code inside workflow agents, and keep the user informed of approval questions or blockers.
