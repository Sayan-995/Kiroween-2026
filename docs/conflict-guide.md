# Conflict guide

This guide explains what happens when two actions race, how to choose a policy for each action, and how the built-in datatypes behave under concurrency. It is derived from `packages/conflict` and `packages/datatypes` and their tests. For defining actions, see the [author guide](author-guide.md). For where conflict sits in the pipeline, see the [architecture](architecture.md).

## 1. Base sequence and concurrency

The log gives every accepted action a sequence number (`seq`). When a client builds an action, it stamps the action with `baseSeq`: the last `seq` it had seen. `baseSeq` is the state the client believed it was acting on.

Two actions are concurrent when the second was built before the first was accepted. In log terms: entries exist with `seq > baseSeq` by the time the action is judged. The latest logged `seq` at that moment is the head (`headSeq`).

```
seq:    5          6 (Bob)      7 (Carol)
Alice builds on 5 ................ arrives here, headSeq = 7
```

Alice's action has `baseSeq = 5`, and entries 6 and 7 happened after it. A concurrency alone is not a conflict. It is a conflict only when those later entries touched something the action also touches. Touched paths (section 3) are how the engine tells the two apart.

A policy receives this input and nothing else:

| Field | Meaning |
| --- | --- |
| `paths` | Paths the action declares it touches (empty if none). |
| `baseSeq` | The `seq` the sender had seen. |
| `headSeq` | The latest logged `seq` in the room. |
| `changes` | A `ChangeLookup`: which of the given paths changed after a given `seq`. The blame index satisfies it through `changedSince`. |

It returns one of four decisions: `proceed`, `reject`, `proceedWithConflict` or `rebase`. Policies read only these inputs, so the same input always gives the same decision. Nothing in a policy reads the clock, randomness or the network.

The server runs this check for every action, after the built-in middleware (shape, rate limit, permissions, dedupe) and before `validate`. Each room keeps its own blame index, rebuilt from the log when the room opens, and answers `changes` from it. `createServer` uses `createConflictResolver()` unless you pass another resolver with `conflictResolver()` on the builder. A `reject` becomes a rejection with code `CONFLICT` that is never logged; a `rebase` is recorded in the entry; and `custom` conflict details arrive as `ctx.conflict`.

## 2. Policies

Set `policy` on each action spec. When it is omitted, the resolver uses `strict`. Set it explicitly anyway so the intent is visible.

### strict

Reject when any touched path changed after `baseSeq`.

- No declared paths: the action proceeds. It has nothing to conflict on.
- No touched path changed after `baseSeq`: the action proceeds.
- Otherwise it is rejected with code `CONFLICT`. `winningSeq` is the highest `seq` among the changes to the touched paths. The message names the winning entry and the conflicting paths, sorted.

Only paths the action touches count. A change to `/b` at `seq` 9 does not conflict with an action on `/a` built on `seq` 5. A change at exactly `baseSeq` does not conflict either, because the sender had already seen it.

Use `strict` for edits where the sender decided based on what it saw, such as renaming a card title.

### rebase

Never reject. The action applies to the latest state, as if the sender had built it on `headSeq`. The decision carries a record `{ policy: "rebase", appliedBaseSeq: headSeq }` (section 6).

Use `rebase` for deltas that commute, such as counter increments or adding a set member. The result does not depend on what came in between.

### custom

Never reject on its own. If a touched path changed after `baseSeq`, the action proceeds with conflict details, `{ winningSeq, paths }`, which reach `validate` and `apply` as `ctx.conflict`. Without a conflict it proceeds plainly and `ctx.conflict` is absent.

Use `custom` when only your rules can decide, for example "accept if the card has not moved to Done":

```ts
validate(state, action, ctx) {
  if (ctx.conflict !== undefined && state.cards[action.payload.id]?.column === "done") {
    return { ok: false, message: "card was closed meanwhile" };
  }
  return { ok: true };
},
```

`winningSeq` and `paths` are computed the same way as in `strict`: the highest changing `seq`, and the sorted, de-duplicated conflicting paths.

### Choosing

| The action is... | Policy |
| --- | --- |
| A replacement based on what the user saw | `strict` |
| A delta that commutes with others | `rebase` |
| Something only app rules can judge | `custom` |

### Unknown policy names

The resolver holds policies by name. A name it does not know throws `UnknownPolicyError` rather than falling back silently. You can pass your own list of policies and your own `defaultPolicy` to `createConflictResolver`; the default list is strict, rebase and custom.

## 3. Touched paths

`paths(payload)` on the action spec returns the state paths the action touches, for example `["/cards/12/title"]`. The engine resolves it with `resolveTouchedPaths`:

- A spec without `paths` touches nothing, so the result is empty.
- The result is a fresh array, de-duplicated, in first-seen order. The spec's own array is never mutated.

Choose paths at the granularity you want conflicts at. A path per field (`/cards/12/title`) lets two people edit different fields of one card without conflict. A path per object (`/cards/12`) makes them conflict. The map and list datatypes key items by ID, so a path under one item stays stable when other items change (section 7).

Actions that use `rebase` do not need `paths`, since rebase never compares them. Under `strict` and `custom`, an action with no paths never conflicts.

`paths` runs on the server, on clients and in replay, so it must be deterministic like the rest of your rules.

## 4. ConflictError and the winning entry

When a policy rejects, the resolver throws `ConflictError`. It carries:

- `rejection`: the value returned to the sender, `{ ok: false, code: "CONFLICT", message, winningSeq, details }`. `details` has `winningSeq` and `paths` as strings (paths joined with commas).
- `winningSeq`: the `seq` of the entry that won over the action.

The sender can read `winningSeq` to fetch or look at the entry that beat its action, then decide whether to retry on fresh state. The winning entry is always a real, logged entry, so it can be inspected in the log.

Retry after catching up. A retry gets a new `baseSeq` from the client's updated state. Rejected actions are not remembered by dedupe, so a retry is evaluated again and may be accepted.

## 5. Conflict rejections are not logged

A rejected action never enters the log. This holds for every rejection, including conflicts. There is no entry for it, no `seq` is consumed, and the hash chain does not change. The sender gets the `CONFLICT` rejection and nothing else changes.

This is why replay is simple. The log holds only accepted actions, and each was accepted against the state it saw then. Replay never has to re-decide a conflict.

## 6. Rebase recording and identical replay

A `rebase` decision carries `{ policy: "rebase", appliedBaseSeq }`, where `appliedBaseSeq` is the `headSeq` the action was actually applied on. It is the base used for the decision, not the sender's original `baseSeq`.

Replay applies entries in `seq` order, each against the state that exists at that point, and does not run conflict checks again. A rebased action therefore sees the same state it saw live: the state after `appliedBaseSeq`, which is also the state just before its own entry. Because `rebase` is deterministic (the same `headSeq` gives the same record), live and replayed runs give identical state.

Two consequences:

- The rebase record is the audit trail for why a late action landed on newer state. The original sender `baseSeq` stays in the action itself.
- Your `apply` for a `rebase` action must be written as a delta against current state ("add 3"), not as an absolute result ("set to 8").

At the time of writing, `LogEntry` has no field for the rebase record, and the hashed fields are fixed by the log format. Persisting the record in the entry is a format change and needs a format version bump. Until then the record is part of the decision, and replay's correctness relies on in-order application, as above.

## 7. Reconnect and buffered actions

When the connection drops, the client keeps pending actions. Behaviour, from `createActionSender`:

- `submit` builds the action with the current `baseSeq` and stores it. If the client is not connected or is still catching up, the action waits and is not sent.
- On reconnect, the client rejoins from its last seen `seq`. The server streams the entries after it. When catch-up completes (`done`), the client flushes the buffered actions.
- Flushed actions keep their original `baseSeq`. They are not rewritten to the new head. That is what makes the policies meaningful after an offline period: a `strict` action edited offline conflicts with whatever others changed meanwhile, and a `rebase` action lands on the latest state.
- Actions already sent but not acknowledged when the connection dropped are marked unsent and sent again after rejoin. They carry the same `actionId`, so dedupe returns the earlier result instead of logging twice.

A buffered action can therefore get a `CONFLICT` rejection after reconnect. The `submit` promise resolves with that rejection, and the app decides whether to rebuild and resend.

## 8. Datatypes under concurrency

`@syncengine/datatypes` are pure functions over JSON with no engine dependency. They are meant to be called from `apply`. Each takes the current value and returns a new one without mutating inputs. All concurrent behaviour below follows from one fact: actions apply in log order, so every replica applies the same operations in the same order.

| Datatype | Concurrent behaviour | Suggested policy |
| --- | --- | --- |
| Register | Last write in log order wins | `strict`, or `rebase` if overwriting is intended |
| Counter | All increments count | `rebase` |
| Set | Add and remove are idempotent; last operation per member wins | `rebase` |
| Map | Each key behaves as a register; entries do not affect each other | `strict` on `$.<id>`, or `rebase` |
| Ordered list | Concurrent inserts into one gap both survive, ordered by `seq` | `rebase` for insert, `strict` for move |

### Register

`register.set(current, next)` returns `next`. The current value is ignored. If two sets race, the later entry wins on every replica. Values must be JSON with safe integers only. Floats, `undefined`, `NaN` and non-plain objects throw `RegisterError`. Put large numbers in decimal strings.

### Counter

State is a canonical decimal string, such as `"-12"`, so it never becomes a float or loses precision. `counter.add(current, delta)` accepts safe integers or decimal strings and uses exact integer arithmetic. Addition is commutative and associative, so concurrent additions all count, whatever order they apply in. Invalid input throws `CounterError` (`INVALID_COUNTER_VALUE`). The zero value is `counter.zero` (`"0"`).

### Set

State is a sorted array of unique strings (sorted by UTF-16 code unit, independent of locale), so equal sets serialize identically. `set.add` and `set.remove` are idempotent: adding a present member or removing an absent one changes nothing. When an add and a remove of the same member race, the one later in the log decides. Non-string members throw `SetError`.

### Map

State is a plain object keyed by entry ID, with keys sorted. Each entry is addressed by its own key, so the blame path `$.<id>` stays stable when other entries change. Two actions that update different keys never touch the same path, so under `strict` they do not conflict. Updates to the same key behave like a register. `map.remove` of an absent key is a no-op. Keys must be non-empty strings (`MapError`). A key such as `__proto__` is stored as data.

### Ordered list

State is an object keyed by item ID. Each item is `{ pos, value }`. Order is by `pos`, then by ID. Because items are keyed by ID, a path such as `$.<id>.value` survives inserts, moves and removals of other items.

Operations:

- `list.insertAfter(current, afterId, id, value, seq)` inserts after `afterId` (`null` for the start). It throws `LIST_ID_EXISTS` if the ID is taken and `LIST_ID_NOT_FOUND` if `afterId` does not exist.
- `list.move(current, id, afterId, seq)` repositions an existing item and keeps its ID and value. Moving an item after itself leaves it in place.
- `list.remove(current, id)` is a no-op for an absent item.
- `list.ids` and `list.values` read the items in list order.

Pass the entry's `seq` (from `ctx`) as the last argument of `insertAfter` and `move`. If the target ID is gone by the time a concurrent action applies, the call throws a `ListError`, so check with `validate` where you can.

#### Deterministic position keys

A position is a string over a base-62 alphabet (`0-9A-Za-z`) that sorts by plain UTF-16 order, so every replica orders the list the same way. `positionBetween(before, after, seq)` returns a key strictly between its neighbours (`null` means the list start or end). It uses only its inputs: no clock and no randomness.

The key is a midpoint of the neighbours plus a fixed-width suffix encoding the `seq`. Two clients that insert into the same gap get different `seq` values from different log entries, so their keys differ and sort by `seq`. Both inserts survive, the earlier entry first, and every replica agrees.

```
list: A(pos "V...")   B(pos "k...")
Alice inserts X after A  -> entry 8, pos = mid(A,B) + seq(8)
Bob   inserts Y after A  -> entry 9, pos = mid(A,B) + seq(9)
Result everywhere: A, X, Y, B
```

Keys never end in the lowest digit, and the midpoint is never a proper prefix of the upper neighbour, so there is always room to insert between two keys. Position keys with an invalid alphabet or whose `before` does not sort strictly before `after` throw `PositionError`.

## 9. Checklist

- Declare `policy` on every action. Pick `rebase` only for deltas that commute.
- Declare `paths` at the granularity you want conflicts at. `strict` and `custom` need them.
- Write `rebase` actions as deltas, never as absolute values.
- For `custom`, read `ctx.conflict` in `validate`, and keep that rule deterministic.
- Pass `ctx` seq to list inserts and moves.
- Use the counter, set, map and list datatypes for state that is edited concurrently, and decimal strings for large numbers.
- Handle `CONFLICT` on the client: read `winningSeq`, catch up, rebuild the action and retry.
