# SyncEngine

<p align="center">
  <a href="https://www.youtube.com/watch?v=P30ILzDYK1E">
    <img src="https://img.youtube.com/vi/P30ILzDYK1E/maxresdefault.jpg" width="800" alt="SyncEngine demo video">
  </a>
  <br>
  <b>Watch the SyncEngine Demo</b>
</p>

A TypeScript template for apps where several people share live state and the history of that state matters.

You write three things: the rules (a pure `validate` and `apply`), a list of roles, and a UI. SyncEngine supplies the rest:

- rooms, connections, and reconnect that catches up by sequence number, with no lost or doubled events
- role checks, action validation and per-client rate limits, before anything reaches your rules
- a presence channel for cursors and positions that stays out of the log
- a hash-chained event log; state is always rebuilt from it
- replay and time travel to any step, with snapshots so jumps stay fast
- per-item history ("who changed this, and when")
- a standalone verifier that detects any edit to an exported log

Built for the Kiroween 2026 hackathon, Skeleton Crew category.


## Two apps, one template

### 1. Whiteboard

[View README](whiteboard/README.md)

![Whiteboard Demo](assets/aeroboard.gif)

**What it is:** Collaborative diagram editor with time travel and hand-gesture drawing.

- **Rules:** Shapes, connectors, claims, restore
- **Roles:** Host, editor, viewer (by invite link)
- **UI:** React, SVG canvas, MediaPipe hand tracking
- **Rules code:** ~700 lines

---

### 2. Genx0

[View README](Genx0/README.md)

![Genx0 Demo](assets/Genx0.gif)

**What it is:** Multiplayer battle royale where soldiers turn into animals.

- **Rules:** Health, hits, respawns, transformations, bites, pickups
- **Roles:** Players join a room by code
- **UI:** Three.js, Rapier physics
- **Rules code:** ~1,200 lines

---

Both run on the same core packages in `packages/` (about 7,800 lines).


## Quick start

You need Node.js 20 or newer and pnpm 12 (`corepack enable` turns it on).

```sh
pnpm install
pnpm build
```

Then follow the app you want:

- Whiteboard: [whiteboard/README.md](whiteboard/README.md), or try it at https://aeroboard.pages.dev
- Genx0: [Genx0/README.md](Genx0/README.md), or play at https://genx0.pages.dev

## Build your own app

An app is one object:

```ts
interface AppDefinition<S, A> {
  readonly id: string;
  readonly version: number;
  readonly actions: Readonly<Record<string, ActionSpec>>;
  initialState(ctx: InitContext): S;
  validate(state: S, action: A, ctx: Context): Result;
  apply(state: S, action: A, ctx: Context): S;
  describe?(action: A): string;
}
```

Rules must be deterministic: use `ctx.time` and `ctx.rng` instead of the wall clock and `Math.random`, whole numbers instead of floats, and no network or file access. That is what lets any log replay to exactly the same state.

The [author guide](docs/author-guide.md) walks through a complete app. The other guides cover [architecture](docs/architecture.md), [the log format](docs/log-format.md), [verification](docs/verification-guide.md), [conflicts](docs/conflict-guide.md) and [optional modules](docs/module-guide.md).

## Repository layout

```
packages/     the template core: contracts, canonical encoding, log, store, engine, rooms,
              gateway, transport, client, replay, blame, verify, conflict, datatypes, ephemeral, test-kit
modules/      optional add-ons: signing, seed-commit, anchor, SQLite persistence, optimistic client, summary
tools/        verify-cli (checks an exported log) and inspector
whiteboard/   app 1
Genx0/        app 2 (its own pnpm workspace)
docs/         guides for app authors
assets/       source art and sound for Genx0
.kiro/        Kiro specs and steering for the template and the whiteboard
Genx0/.kiro/  Kiro specs for the game
```

## Checks

From the repository root:

```sh
pnpm build
pnpm lint
pnpm typecheck:tests     # type-checks test files, which tsc -b excludes
pnpm test
```

Property-based tests (fast-check) check the central promise: the same log always rebuilds the same state and the same hashes.

## Built with Kiro

The whole repository was planned and built with Kiro.

- **Specs:** `.kiro/specs/syncengine-core` (130 tasks), `.kiro/specs/whiteboard-creation`, the bugfix spec `.kiro/specs/whiteboard-must-fix-bugs` (12 bugs, 65 tasks), and six game specs in `Genx0/.kiro/specs`.
- **Steering:** `.kiro/steering/project-principles.md` (determinism, ports and adapters, pinned libraries), `.kiro/steering/commit-per-feature.md`, and `AGENTS.MD`.
- **Skills:** five custom skills in `.agents/skills/` for comparing designs, slicing work, and quizzing the team on each slice.
- **MCP:** the Playwright MCP server, so Kiro could play both apps in real browser tabs.

More detail: [kiro.md](kiro.md).

Thank you to the Kiro team !!

## License and credits

Code: [MIT](LICENSE.md). Third-party assets keep their own licenses: see [CREDITS.md](CREDITS.md).
