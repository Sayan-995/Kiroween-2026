# SyncEngine project principles

- Language: TypeScript (strict), pnpm workspace monorepo. Layout follows docs and `.kiro/specs/syncengine-core/design.md`.
- The log is the source of truth; everything else is derived and rebuildable.
- Determinism: rules never use wall-clock time, unseeded randomness, floats, network or files. Large numbers are strings.
- Scalability is required for every package: inject stores, transports, clocks and leases; no module-level mutable singletons; isolate state per room; stream large reads.
- Use SOLID and ports-and-adapters. Packages depend on `contracts` ports, not concrete siblings.
- Use design patterns where they fit and name them in docs only, never in code comments: Strategy, Chain of Responsibility, Observer, Event Sourcing, Repository, Adapter, Pipeline, Factory, Registry, Builder.
- Do not hand-write general-purpose primitives (cryptographic hashes and signatures, encoding, UTF-8, WebSocket framing, SQL drivers, ID generation). Use a well-maintained, audited library with an exact pinned version, and wrap it behind a `contracts` port when it is a swappable dependency.
- Core stays small; optional features are modules that depend only on `contracts`.
- Log and hash formats are versioned; changes bump the format version.
- Rejected actions are never logged.
