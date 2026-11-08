# SyncEngine verification guide

This guide explains how to check that an exported log is intact, what a pass proves, and what it leaves open. It is derived from `packages/verify`, `tools/verify-cli`, the tamper assertions in `packages/test-kit/src/log-assertions.ts`, and their tests. For the stored format see the [log format](log-format.md). For where verification sits in the system see the [architecture](architecture.md). For writing optional steps see the [module guide](module-guide.md).

Verification is a read-only check. It never writes to a store and never repairs a log. Because the log is the source of truth, a verifier only needs the log and the application's rules.

## 1. The verification pipeline

`@syncengine/verify` runs an ordered list of steps over one log. This is a pipeline (`VerifyPipeline`) whose steps are interchangeable strategies behind the `VerifyStep` interface. The default order is fixed:

1. `hash-chain` (`HashChainStep`)
2. `replay` (`ReplayStep`)
3. `checkpoint` (`CheckpointStep`)
4. module-contributed steps, in the order given

The pipeline stops at the first step that fails. Later steps do not run. A step name in a result is therefore the earliest step in this order that found a problem, not necessarily the earliest entry in the log with a problem. A chain break at seq 10 is reported as `hash-chain` even if replay would have failed at seq 3.

### 1.1 Hash chain

Starting from the header hash, for each entry in order the step checks:

- `prevHash` equals the hash of the preceding record (the header hash for the first entry),
- the entry can be hashed (a malformed entry is reported as such),
- the hash recomputed from the entry contents equals the stored `hash`.

Editing, inserting, removing or reordering an entry fails at or just after the changed entry. Because the stored `hash` covers `seq`, `time`, the whole `signedAction` and `prevHash`, changing any one character of an entry is caught at that entry. The header is part of the chain, so changing a header field changes the expected `prevHash` of entry 1.

### 1.2 Replay

Replay rebuilds state from genesis with the application's own rules. For each entry it checks:

- `seq` is the previous `seq` plus one (otherwise `log gap: expected entry N`),
- the logged action still passes `validate` against the state before it,
- `apply` does not throw.

Initial state is created with `rngFor(0)`; each entry gets `rngFor(seq)`. The `rngFor` you pass must produce the same sequence as the source used when the entry was first applied, or replay can diverge. The server's default source is `rngForEntry(hashAlgorithm, room, seq)` from `@syncengine/canonical`, so pass `(seq) => rngForEntry(alg, roomId, seq)` with the room the log was written in. `roleOf(entry)` supplies the actor's role, since entries do not carry roles; it defaults to the empty string. Rules are deterministic, so a correct log always replays to the same state.

Replay checks that the log is consistent with the rules you supply. It does not know which version of the rules the writer ran. Verify with the app version that matches the header's `appVersion`.

### 1.3 Checkpoints

A checkpoint binds a `seq` to the chain hash and the derived state hash. `CheckpointStep` replays again and, for each checkpoint, checks:

- checkpoints arrive in strictly ascending `seq`,
- the `seq` exists in the log (`seq` 0 means the header hash),
- `entryHash` equals the hash of the entry at that `seq`,
- `stateHash` equals the hash of the canonical state replayed up to that `seq`.

The step is skipped when no checkpoints are supplied. It stops reading entries after the last checkpoint. A checkpoint beyond the end of the log fails at the checkpoint's `seq`.

Checkpoints are not covered by the hash chain, so a missing checkpoint is not detected. The step checks the checkpoints that are present.

### 1.4 Module-contributed steps

A module adds a check by implementing `VerifyStep` and passing it in `steps`:

```ts
interface VerifyStep {
  readonly name: string;
  run(ctx: VerifyContext): Promise<StepFailure | undefined>;
}
```

`run` resolves to `undefined` on success, or `{ failedAtSeq, reason }` on the first failure. The context gives the header, the hash algorithm, and fresh entry and checkpoint streams per call. Steps hold no state between runs. Module steps run after the built-ins and only if all built-ins pass. When one fails, the result carries that step's `name`. Pick a distinct name per step so a failure can be traced.

`VerifyPipeline.add(step)` returns a new pipeline with the step appended, for callers that build a pipeline by hand instead of using `verifyLog`.

## 2. Results and first-failing-sequence reporting

Every verification entry point returns a `VerifyOutcome`, one of three shapes:

```ts
{ ok: true }
{ ok: false; failedAtSeq: number; step: string; reason: string }
{ ok: false; code: "UNKNOWN_FORMAT" | "MALFORMED_INPUT"; reason: string }
```

The second shape is a failure: the log was read and found wrong. `failedAtSeq` is the first failing sequence for the step named in `step`. Each step stops at its own first failure, so the number is the first entry that step rejects. The third shape is a refusal: the input could not be verified at all (section 4 and section 6).

Failure reasons used by the built-in steps include:

| Step | Reason |
| --- | --- |
| `hash-chain` | `prevHash does not match the preceding hash` |
| `hash-chain` | `entry hash does not match its contents` |
| `hash-chain` | `entry is malformed and cannot be hashed` |
| `replay` | `log gap: expected entry N` |
| `replay` | `logged action is invalid: <message>` |
| `replay` | `replay threw: <message>` and `initial state failed: <message>` (the latter at seq 1) |
| `checkpoint` | `checkpoint entryHash does not match the log` |
| `checkpoint` | `checkpoint stateHash does not match the replayed state` |
| `checkpoint` | `checkpoints are not in ascending seq order` |
| `checkpoint` | `checkpoint seq is not in the log` and `checkpoint seq is beyond the end of the log` |

## 3. Entry points and streaming large logs

| Function | Input |
| --- | --- |
| `verifyLog(source, options)` | A `LogSource`: header, entry stream, optional checkpoint stream. |
| `verifyStoredLog({ store, room, header, checkpoints? }, options)` | A `LogStore`, read through its stream. |
| `verifyExportLines(open, options)` | A newline-delimited export, supplied as a function that opens a fresh line stream. |
| `verifyExportFile(file, options)` | The parsed whole-file JSON form. |
| `server.verifyRoom(room)` | A room held by a `rooms` server. It fills in the store, header, hash algorithm, `rngFor`, checkpoints and the module steps registered with `verifyStep()`. |

`options` is `{ app, rngFor, hashAlgorithm, roleOf?, steps? }`. The hash algorithm is not read from the header by the verifier; you pass it, and it must be the algorithm the log was written with.

Large logs are never buffered. Each step reads its own fresh stream from the source, so a source must return a new stream on every call. The cost is one pass per step; memory is one entry and one state value at a time. The tests verify a 3000-entry export, and a generator of a million entries that is abandoned at the first bad entry: only a handful of entries are produced, because the first failure ends the run. For `verifyExportLines`, `open` is called once per pass, so a file-backed `open` should create a new reader each time.

Streaming uses the Repository port (`LogStore` read stream) when verifying a stored room, and an Adapter over a file when verifying an export. The verifier sees only streams.

## 4. Offline verification of an exported file

An export is self-contained. To verify it you need three things and nothing else:

- the exported file,
- the application's `AppDefinition` (the rules),
- the same hash algorithm and `rngFor` the writer used.

No server, store, network or clock is involved. Verification can run on a different machine, long after the room was closed.

Two file forms are accepted, both described in the log format:

- NDJSON, one record per line. Only the first non-blank line, which must be the header, is read before the format check. The rest is streamed.
- Whole-file JSON, parsed in one piece. Use this form only for logs that fit in memory.

Import checks structure, not hashes. Structural problems (bad JSON on a line, missing header, a repeated header, records out of order) surface as a `MALFORMED_INPUT` refusal, even when found part-way through the file. Hash problems surface as failures.

## 5. The test-kit tamper assertions

`@syncengine/test-kit` provides helpers to prove that your verification setup catches tampering. They throw `AssertionFailure` with a message that names what differed.

- `tamperEntry(entries, seq)` returns a copy of the entries where entry `seq` has its action payload replaced and its stored hash left alone. The input is not modified. It throws if `seq` is not in the log. The result must fail the hash chain at that `seq`.
- `assertTamperDetectedAt(outcome, seq, step?)` requires a failure reported at exactly `seq`. Pass `step` (for example `"hash-chain"`) to require which step caught it. A pass or a refusal fails the assertion.
- `assertVerifies(outcome)` requires `{ ok: true }`.

Typical use:

```ts
const tampered = tamperEntry(entries, 3);
const outcome = await verifyLog(sourceOf(tampered), options);
assertTamperDetectedAt(outcome, 3, "hash-chain");
```

`assertReplayEqualsLive` and `assertReconnectConvergence` live in the same module but check state equality, not log integrity.

## 6. Refusal of unknown format versions

`formatVersion` is an exact-match string. A reader supports only the versions it was built for (today `"1"`). A log with any other version is refused whole:

- the outcome is `{ ok: false, code: "UNKNOWN_FORMAT", reason }`,
- the check runs before any entry is read (the tests confirm no entry is pulled),
- nothing is downgraded, guessed or partly verified.

Newer logs are never partly verified by an older build. Migrating is a separate, explicit tool. A header that is structurally broken is refused as `MALFORMED_INPUT` instead.

## 7. The verify-cli tool

`tools/verify-cli` (package `@syncengine/verify-cli`, binary `verify-cli`) wraps `verifyExportLines` and `verifyExportFile`. The `run(argv, io)` function takes injectable output sinks and returns the exit code, so it runs in tests without a process.

### 7.1 Usage

```
verify-cli --app <module> [--format text|json] <log-file>
```

| Argument | Meaning |
| --- | --- |
| `<log-file>` | Exported log. A `.json` extension is parsed as the whole-file form. Any other extension (for example `.ndjson` or `.jsonl`) is streamed as NDJSON. Required, exactly one. |
| `-a, --app <path>` | Module exporting the `AppDefinition`, as its default export or an export named `app`. Required. |
| `-f, --format <f>` | `text` (default) or `json`. |
| `-r, --room <id>` | Room id the log was written in (default `default`). Exports do not carry a room id, and the id seeds `ctx.rng`, so apps that use `ctx.rng` need the real id to replay. |
| `-h, --help` | Print usage and exit 0. |

The CLI uses SHA-256 and `rngForEntry(sha256, room, seq)` by default, the same source as the server. A log written with another algorithm, or an app whose `rngFor` was different, will not verify through the CLI as is. Embedders can inject `hashAlgorithm` and `rngFor` through `RunIo`.

### 7.2 Output

Text output:

- pass, on stdout: `verified: log is intact`
- failure, on stderr: `verification failed at seq N (step S): reason`
- refusal, on stderr: `refused: CODE: reason`
- argument or input error, on stderr: `error: message`, plus the usage text for argument errors

With `--format json`, the outcome is printed as one JSON object on stdout in every case, failures included. Input errors in JSON mode print `{"ok":false,"code":"...","reason":"..."}` on stderr. Use JSON when another program reads the result.

### 7.3 Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Verified, or `--help` shown. |
| 1 | Verification failed: tampering or a rules mismatch found at a sequence. |
| 2 | Usage error, unreadable log, app module that cannot be loaded, or a malformed export. |
| 3 | Unknown format version. |

Exit 3 is separate so scripts can tell "this build is too old for the file" from "the file is bad". Exit 1 means the log was read and found wrong; exit 2 means no verdict was reached.

## 8. What verification does and does not prove

A pass (`ok: true`) proves, relative to the header and the rules you supplied:

- the entries form one unbroken chain from the header, with no gap in `seq`,
- no entry or header field was changed after it was hashed, unless the chain was recomputed from that point,
- every logged action is valid under the supplied rules, and replay does not throw,
- every checkpoint present matches the chain and the replayed state.

It does not prove:

- Authorship. The built-in steps do not check signatures. An unsigned entry is accepted, and a signature that is present is covered by the hash but not verified. Signature checking is not part of this pipeline. It can be added as a module step, or done by the server when it accepts an action.
- Time of existence. Without an anchor, anyone holding the whole log can rewrite it and recompute every hash from the first change to the end. The chain detects edits against a head you already trust; it cannot tell you that the head is the original. An unanchored log proves internal consistency only. The built-in steps do not read or verify receipts, so anchoring needs the anchor adapter's own check.
- Completeness. Truncating the tail leaves a valid shorter chain. Dropped checkpoints and receipts are not noticed. Compare the head hash with a trusted copy or a receipt.
- Intent or origin. The log holds accepted actions only. Rejected actions are never logged and cannot be audited from it.
- Agreement with the original rules. Replay uses the rules you give it. A different app version or `rngFor` can fail a good log or pass a rewritten one that is consistent with those rules.
- Anything about a failure beyond the first. The report names one step and one sequence. After fixing or excluding that entry, run again.

The practical routine for a log you need to trust: keep a trusted head hash or anchor receipt from the time of writing, verify offline with the matching rules, and check that the verified head equals the trusted one.

## 9. Checklist

- Pass the writer's hash algorithm, rules version and `rngFor`.
- Return a fresh stream from every source call.
- Name module steps distinctly and let them fail with a precise `failedAtSeq`.
- Treat exit 1 as tampering or a rules mismatch, exit 2 as no verdict, and exit 3 as an unsupported format.
- Do not read a pass as proof of authorship or of an unaltered head.
