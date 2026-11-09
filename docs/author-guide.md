# SyncEngine author guide

This guide shows how to build an application on SyncEngine. The snippets come from the shared counter in `examples/basic-app` (`src/counter.ts` and `src/e2e.test.ts`). For the design see `docs/architecture.md`; for the stored format see `docs/log-format.md`.

## 1. The model in one minute

Clients send actions. The server checks each action against your rules and, if accepted, appends it to a hash-chained log. The log is the source of truth. Room state is a fold of the log through your `apply` function, so it can always be rebuilt by replay. Rejected actions are never logged.

You write one object, an `AppDefinition<S, A>`, where `S` is your state type and `A` is a union of your action types. Everything else (storage, transport, ordering, conflicts, verification) is injected or provided.

## 2. Defining an AppDefinition

The contract lives in `@syncengine/contracts`:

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

- `id` names the application. It is written to the log header.
- `version` is the rules version. Bump it when a change would make an old log replay differently.
- `actions` maps each action `type` to an `ActionSpec` (section 3). A type that is not listed is rejected.
- `initialState` builds the state of a new room.
- `validate` decides whether an action is allowed in the current state. Return `{ ok: true }` or `{ ok: false, message }`.
- `apply` returns the next state. It runs only after `validate` passes. Never mutate the input state; return a new value.
- `describe` is optional. It gives a short human-readable label, used by blame and summaries.

State and actions must be plain JSON values. Here is the whole counter:

```ts
import type { AppDefinition, Result } from "@syncengine/contracts";

export interface CounterState { readonly value: number }
export type CounterAction =
  | { readonly type: "increment"; readonly payload: { readonly by: number } }
  | { readonly type: "decrement"; readonly payload: { readonly by: number } };

const delta = (a: CounterAction): number =>
  a.type === "increment" ? a.payload.by : -a.payload.by;

export const counterApp: AppDefinition<CounterState, CounterAction> = {
  id: "shared-counter",
  version: 1,
  actions: {
    increment: { policy: "rebase", schema: stepSchema },
    decrement: { policy: "rebase", schema: stepSchema },
  },
  initialState: () => ({ value: 0 }),
  validate(state, action): Result {
    const next = state.value + delta(action);
    return Math.abs(next) > COUNTER_LIMIT
      ? { ok: false, message: `counter would leave [-${COUNTER_LIMIT}, ${COUNTER_LIMIT}]` }
      : { ok: true };
  },
  apply: (state, action) => ({ value: state.value + delta(action) }),
  describe: (action) => `${action.type} by ${action.payload.by}`,
};
```

## 3. Action specs: schema, policy and paths

Each entry in `actions` is an `ActionSpec`:

```ts
interface ActionSpec {
  readonly policy?: "strict" | "rebase" | "custom";
  paths?(payload: unknown): string[];
  readonly schema: Schema;
}
```

### Schema

`schema` checks the payload shape before your rules run. It is a port: any object with `safeParse(value: unknown)` returning `{ success: true }` or `{ success: false, message }` works, so you can wrap a validator library or write a small one. It must be pure. The counter's version:

```ts
const stepSchema: Schema = {
  safeParse(value) {
    if (typeof value !== "object" || value === null) {
      return { success: false, message: "payload must be an object" };
    }
    const by = (value as { by?: unknown }).by;
    if (typeof by !== "number" || !Number.isSafeInteger(by) || by < 1 || by > COUNTER_LIMIT) {
      return { success: false, message: `by must be an integer in [1, ${COUNTER_LIMIT}]` };
    }
    return { success: true };
  },
};
```

A failed schema produces a rejection with code `INVALID_SHAPE`, and nothing is logged. Use the schema for shape and `validate` for rules that depend on state.

### Policy

A client sends each action with the sequence number of the state it saw (its base). If other entries were accepted since, the action is concurrent with them, and the policy says what happens:

- `strict`: reject the action if any later entry touched the same paths.
- `rebase`: accept it and apply it to the current state. Use this when the action is a delta that commutes, like the counter's increments.
- `custom`: let the action proceed and expose the conflict details to `validate` and `apply` as `ctx.conflict` (`winningSeq` and the shared `paths`).

The conflict resolver defaults to `strict` when `policy` is omitted. Set it explicitly anyway. The [conflict guide](conflict-guide.md) covers the rules in detail.

### Paths

`paths(payload)` returns the state paths the action touches, for example `["/cards/12/title"]`. Conflict policies compare these between concurrent actions, and the blame index records them per path. The counter omits `paths` because its actions use `rebase` and never need to compare paths.

## 4. Determinism rules

`validate`, `apply`, `initialState`, `paths` and `describe` run on the server, on clients and again during replay and verification. They must give the same result everywhere, forever. Do not use:

- Wall-clock time: no `Date.now()`, `new Date()`, `performance.now()`. Use `ctx.time` (logical time).
- Unseeded randomness: no `Math.random()`, `crypto.randomUUID()`. Use `ctx.rng.nextInt(maxExclusive)`.
  `ctx.rng` comes from `rngForEntry(alg, room, seq)` in `@syncengine/canonical`: it hashes `{ room, seq, counter }` with the log's hash algorithm and uses rejection sampling, so results are unbiased. `maxExclusive` must be a positive safe integer of at most 2^48. Servers, clients, replay and the verifier must all use this function with the same room id, or draws differ.
- Floats: no fractional numbers in state or payloads, and no division that can produce them. Use integers (in smallest units, such as cents).
- Network or files: no `fetch`, sockets, `fs`. Anything external must arrive inside the action payload.
- Hidden state: no module-level mutable variables, no mutation of inputs, no reliance on object key order beyond what JSON gives you.

Numbers that can pass `Number.MAX_SAFE_INTEGER` must be decimal strings. The canonical encoder rejects unsafe integers. The counter caps its value at `COUNTER_LIMIT` so plain numbers stay exact; when you cannot cap, use the counter datatype (section 6), which keeps its value as a string.

Why it matters: replay and verification re-run your code against the log. A rule that depends on the clock or on luck produces a different state on replay, and verification fails.

## 5. Using Context

`validate` and `apply` receive a `Context`. Everything in it is derived from the log, so replay sees the same values:

```ts
interface Context {
  readonly actor: ActorId;     // who sent the action
  readonly role: Role;         // the actor's role in the room
  readonly seq: Seq;           // the seq the entry takes if accepted
  readonly time: LogicalTime;  // logical time recorded for the entry
  readonly rng: SeededRng;     // nextInt(maxExclusive), seeded from log data
  readonly conflict?: ConflictDetails; // only with a custom policy
}
```

`initialState` receives an `InitContext` with `rng` and `time` only. Example: a card game shuffles with `ctx.rng` and stamps moves with `ctx.actor`, with no clock or `Math.random()`.

```ts
apply(state, action, ctx) {
  const pick = ctx.rng.nextInt(state.deck.length); // same pick on replay
  return { ...state, hand: { ...state.hand, [ctx.actor]: state.deck[pick] } };
}
```

Roles feed permissions. By default every `member` may submit any action. Restrict with `.permissions({ member: ["increment"], admin: ["*"] })` on the server builder; `"*"` matches every action type.

## 6. Datatypes

`@syncengine/datatypes` offers pure functions for common state shapes: `counter`, `register`, `set`, `map`, `list` (with `position` helpers for ordering). They have no engine dependency, take JSON in and return new JSON, and are safe to call inside `apply`. They are built so that concurrent edits merge sensibly.

```ts
import { counter } from "@syncengine/datatypes";

counter.add("9007199254740993", 2); // "9007199254740995", a decimal string
counter.zero;                       // "0"
```

`counter.add` accepts safe integers or decimal strings and always returns a canonical decimal string, so it is exact for any size. Invalid input throws `CounterError`; catch it in `validate` or check inputs in your schema, so `apply` never throws on an accepted action. Check each datatype's exports for its own error type.

## 7. Creating a server

`createServer(app)` from `@syncengine/rooms` returns a builder. Only the clock is required. Other parts default to in-process versions (memory store, in-process lease, SHA-256).

```ts
import { createSha256 } from "@syncengine/canonical";
import { createServer } from "@syncengine/rooms";
import { createMemoryLogStore } from "@syncengine/store";

const server = createServer(counterApp)
  .clock(clock)                      // required: a Clock port
  .store(createMemoryLogStore())     // LogStore port; swap for a durable one
  .hashAlgorithm(createSha256())
  .permissions({ member: ["*"] })
  .rateLimit({ capacity: 100, refillTokens: 100, refillInterval: 1000 })
  .build();
```

Other builder methods: `lease`, `rng`, `nodeId`, `leaseTtl`, `idleTimeout`, `maxRooms`, `use` (extra middleware), `onHookError`, `ephemeralRateLimit`, and `module` (install an optional module from `modules/`). Derived data is configured with `conflictResolver` (default `createConflictResolver()`), `snapshotStore` with `snapshotPolicy`, `checkpointStore` with `checkpointPolicy`, `receiptStore` and `verifyStep`. The policies come from `@syncengine/replay` (`everyNEntries`, `onClose`, `anyOf`, `never`) and default to `never`. Each `build()` makes an independent server with its own state, so you can run many in one process.

The built server exposes:

- `join(roomId, actor, role?)`: opens the room if needed and sets the actor's role.
- `submit(roomId, signedAction)`: returns an outcome, either `{ ok: true, entry }` or a rejection with a code.
- `room(roomId)`: the open room, with its current `state`.
- `stateAt.at(roomId, seq)`: the state as of `seq`, rebuilt from the log (from the nearest snapshot when a `snapshotStore` is set).
- `ephemeral`: the hub for transient per-room messages, never logged.
- `exportRoom(roomId)`: streams the room's export lines (header, entries, checkpoints, receipts).
- `verifyRoom(roomId)`: verifies the stored log, then any module verify steps.
- `evictIdle()`, `close()`.

To serve real clients, use `createGateway` from `@syncengine/gateway`. It wraps a raw `Transport`, authenticates each join, serves catch-up, replay and ephemeral messages, submits actions and fans accepted entries out:

```ts
import { createGateway } from "@syncengine/gateway";

const gateway = createGateway({
  transport,      // a Transport, such as the WebSocket server adapter
  server,         // the built server
  store,          // the same LogStore the server uses, for catch-up
  authenticator: {
    // Map the credentials a client sent with its join to an actor and role.
    // Return undefined to refuse the join.
    authenticate: async (_conn, { roomId, credentials }) => lookup(roomId, credentials),
  },
});
gateway.start();
```

`lookup` returns `{ actor, role }` or `undefined`. The gateway replaces the `actor` on every action with the authenticated one, so a client cannot act as someone else, and it refuses actions, replays and ephemeral messages from connections that have not joined. The client side passes the matching `credentials` option to `createSyncClient`. Optional gateway settings are `pageSize` for catch-up pages and `hasRoom` to refuse unknown rooms. Call `gateway.stop()` to close every connection.

## 8. Using SyncClient

`createSyncClient` from `@syncengine/client` keeps a local mirror of a room and sends actions:

```ts
import { createSyncClient } from "@syncengine/client";

const client = createSyncClient<CounterState, CounterAction>({
  roomId: "counter-room",
  actor: "alice",
  app: counterApp,
  rngFor: (seq) => rngForEntry(sha, "room-1", seq), // same function and room id as the server
  newActionId: () => `alice-${++n}`,
  scheduler,                       // schedules reconnect timers
  createTransport: () => new MyClientTransport(),
});

client.onChange((state, seq) => render(state, seq));
client.start();

const result = await client.submit({ type: "increment", payload: { by: 5 } });
if (result.ok) console.log("accepted at", result.seq);
else console.log("rejected:", result.rejection.code);

client.close();
```

- `submit` resolves when the server answers. It never throws on a rejection; check `result.ok`.
- `getState()` returns the mirrored state, which follows the log. It applies entries in order using the same `app`.
- `onChange(listener)` fires after each applied entry and returns an unsubscribe function.
- `onStateChange(listener)` reports connection lifecycle changes. The client reconnects with backoff and rejoins from its last seen seq.
- `requestReplay(seq)` asks the server for the room state after `seq`; the gateway answers it from `server.stateAt`.
- `sendEphemeral(payload)`, `onEphemeral(listener)` and `onEphemeralError(listener)` carry transient data such as cursors. It is relayed to other members, rate limited, and never logged or mirrored.
- Pass `credentials` in the options when the gateway's authenticator needs them; they are sent with every join.
- If the client sees a gap in sequence numbers, it rejoins to catch up.

Pass `sign` to attach signatures when you use the `signing` module.

## 9. Testing with test-kit

`@syncengine/test-kit` provides deterministic stand-ins and assertions:

- `FakeClock`: a clock you advance by hand (`new FakeClock(1_000)`, `clock.advance(10)`).
- `FakeTransport`: an in-memory `Transport` with `connect()`, `clientSend`, `drain` and `drop`.
- `SeededRng`: `new SeededRng(sha, seed)`, repeatable randomness for tests. `SeededRng.forEntry(sha, room, seq)` gives exactly what the server draws for that entry.
- `assertReplayEqualsLive`: replaying the log gives the live state.
- `assertReconnectConvergence`: every replica reaches the server's state and seq.
- `assertVerifies`, `assertTamperDetectedAt`, `tamperEntry`: verify an exported log and check that a changed entry is caught.
- `assertRebasedOnto`, `assertBlameEqualsBruteForce`: conflict and blame checks.

The fastest test needs no network. Build a server with a `FakeClock` and call `submit` directly, then check the state:

```ts
const server = createServer(counterApp).clock(new FakeClock(1_000)).build();
await server.join("room", "alice");
const outcome = await server.submit("room", signedAction); // a SignedAction built for "increment by 5"
expect(outcome.ok).toBe(true);
expect((await server.room("room")).state).toEqual({ value: 5 });
```

Add the checks that matter for any app:

1. A property test for `apply`: any sequence of valid actions keeps your invariants.
2. Replay equals live: `assertReplayEqualsLive` with a `StateReconstructor` from `@syncengine/replay`.
3. Invalid actions are rejected and the log head does not move.
4. Exported log verifies (`verifyExportFile` from `@syncengine/verify`), and `tamperEntry` is detected with `assertTamperDetectedAt`.

`examples/basic-app/src/e2e.test.ts` does all of this with three clients acting at once. It builds the server, a gateway with a simple `Authenticator` and `FakeTransport`, and three `SyncClient`s using public packages only. Copy its `harness()` for a full end-to-end setup.

## 10. Checklist

- `id` and `version` set; `version` bumped on rule changes.
- Every action type has a `schema` and an explicit `policy`.
- `paths` provided where concurrent edits to different parts should not conflict.
- No clock, randomness, floats, network or file access in rules; large numbers are strings.
- State and actions are plain JSON; `apply` returns new values.
- `validate` returns a message that helps the user fix the problem.
- Tests cover replay equality and tamper detection.
