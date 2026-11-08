# SyncEngine log format, version 1

This document specifies the on-disk and on-wire shape of a SyncEngine log, how hashes are computed, and how a reader decides whether to accept it. It is derived from `packages/contracts/src/log.ts`, `packages/log/src` and `packages/canonical/src`. Where this text and the code disagree, the code is the reference and this document is the bug.

The current format version is the string `"1"` (`LOG_FORMAT_VERSION`).

## 1. Principles

- The log is the source of truth. State, snapshots and indexes are derived and can be rebuilt by replaying it.
- Rejected actions are never logged. Every entry is an accepted action.
- Everything hashed is first reduced to canonical bytes (section 3). Two implementations that agree on the content agree on the hash.
- No wall-clock time appears in the format. `time` is a logical time supplied by the engine.
- Formats are versioned. Any change to the header, the entry hash input, or the canonical encoding bumps the version.

## 2. Records

A log is one header followed by a chain of entries. Checkpoints and receipts are side records that refer to entries by `seq`.

### 2.1 Header

The header is the first record of the chain.

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `appId` | non-empty string | yes | Application identifier. |
| `appVersion` | non-negative safe integer | yes | Application definition version. |
| `formatVersion` | string | yes | Log format version, currently `"1"`. |
| `hashAlgorithm` | non-empty string | yes | Name of the hash algorithm, resolved through a registry. The default is `"sha-256"`. |
| `signatureAlgorithm` | non-empty string | no | Present only when signing is used. |
| `seedCommitment` | non-empty string | no | Slot for the seed-commit module's commitment. |

Optional fields are omitted when absent. They are never written as `null` and never as `undefined`, because that would change the canonical bytes and so the header hash. `createHeader` enforces this and stamps `formatVersion` itself; callers cannot pick the version.

The header hash is the lowercase hex digest of the canonical header:

```
headerHash = hex(H(canon(header)))
```

The header hash is the `prevHash` of the first entry. Changing any header field, including `appVersion`, changes every entry hash after it.

### 2.2 Entry

| Field | Type | Meaning |
| --- | --- | --- |
| `seq` | safe integer, starts at 1 | Position in the log. Contiguous, no gaps. |
| `signedAction` | object | The action plus optional signature slot (see 2.3). |
| `prevHash` | hex string | Hash of the previous entry, or the header hash for `seq` 1. |
| `hash` | hex string | The entry hash (section 4). |
| `time` | safe integer | Logical time the entry was recorded. |

The writer assigns `seq` as `head + 1`. A supplied `seq` at or below the head is refused as `DUPLICATE_SEQ`. One above `head + 1` is refused as `OUT_OF_ORDER_SEQ`. Nothing is stored on failure, and stored entries are never changed or removed.

### 2.3 Signed action

| Field | Type | Meaning |
| --- | --- | --- |
| `action` | object | The client action (below). |
| `signature` | string | Optional. Signature over the canonical action, encoded as text such as base64. |
| `publicKey` | string | Optional. Key or key identifier, as defined by the signature algorithm. |

Action fields:

| Field | Type | Meaning |
| --- | --- | --- |
| `type` | string | Action type name, resolved against the application's action registry. |
| `payload` | JSON value | Application data. Large numbers are decimal strings. |
| `actionId` | string | Unique id, used for deduplication. |
| `baseSeq` | safe integer | Sequence number of the state the client built the action on. |
| `actor` | string | Acting identity. |

The whole `signedAction`, signature included, is covered by the entry hash.

### 2.4 Checkpoint

A checkpoint binds a sequence number to the derived state and to the chain head at that point.

| Field | Type | Meaning |
| --- | --- | --- |
| `seq` | safe integer | Sequence number the checkpoint describes. |
| `stateHash` | hex string | `hex(H(canon(state)))` of the application state after applying entry `seq`. |
| `entryHash` | hex string | The `hash` of entry `seq`. |
| `time` | safe integer | Logical time of the checkpoint. |

A verifier replays the log up to `seq`, hashes the resulting state with the same canonical rule, and compares. It fails at that `seq` if `entryHash` does not match the log or `stateHash` does not match the replayed state. Checkpoints are not part of the hash chain: an entry hash never covers a checkpoint, so a checkpoint can be added, dropped or recomputed without touching the chain. Snapshots stored by an implementation carry the same `stateHash` rule.

### 2.5 Receipt

A receipt is evidence from an anchor service that a digest existed at a point in time. It is not part of the hash chain.

| Field | Type | Meaning |
| --- | --- | --- |
| `seq` | safe integer | Sequence number of the entry or checkpoint whose digest was anchored. |
| `digest` | string | The anchored digest. |
| `anchor` | string | Name of the anchor adapter that issued the receipt. |
| `proof` | JSON value | Adapter-defined proof. |

An anchor adapter publishes a digest and later verifies the returned receipt. The log format does not interpret `proof`; it only carries it.

## 3. Canonical serialization

All hashed values are serialized with the JSON Canonicalization Scheme, RFC 8785 (JCS), and the resulting text is encoded as UTF-8. The implementation is `canonicalize` and `canonicalizeToString` in `@syncengine/canonical`.

Rules:

- No insignificant whitespace. Separators are `,` and `:` only.
- Object members are sorted by key, comparing UTF-16 code units, as RFC 8785 requires. This is not locale order and not UTF-8 byte order.
- Strings use JSON escaping: short escapes for `\b \t \n \f \r \" \\`, lowercase `\u00xx` for other control characters, and no escaping of `/` or of non-ASCII characters. Lone surrogates are written as `\udxxx`.
- Arrays keep their order.
- `true`, `false` and `null` are written literally.

### 3.1 Numbers

Only safe integers are valid numbers: integers with absolute value at most 2^53 - 1. They are written as plain decimal digits, with an optional leading `-`. Negative zero is written as `0`.

There are no floats anywhere in the format. A value that cannot be a safe integer is carried as a decimal string. That applies to any integer outside the safe range and to any fractional quantity, which applications scale into integers or encode as strings.

```json
{ "balance": "9007199254740993", "count": 3 }
```

The canonicalizer rejects, with a stable error code and the path of the offending value:

| Code | Cause |
| --- | --- |
| `NOT_SAFE_INTEGER` | A finite number that is fractional or beyond the safe range. |
| `NON_FINITE_NUMBER` | `NaN`, `Infinity` or `-Infinity`. |
| `UNSUPPORTED_TYPE` | `undefined`, `bigint`, `symbol` or `function`. |
| `UNSUPPORTED_VALUE` | A sparse array hole, or an object that is not a plain object or `null`-prototype object. |
| `CIRCULAR_REFERENCE` | A value that contains itself. |

Because `undefined` is rejected rather than dropped, an object with an `undefined` member does not hash. Omit the key instead.

### 3.2 Hash output

The hash function is a `HashAlgorithm`: a name and a `digest(bytes)` function. The default is SHA-256, registered under `"sha-256"`, provided by the audited `@noble/hashes` library. The format never stores raw digests: every hash is the lowercase hexadecimal encoding of the digest. For SHA-256 that is 64 characters.

The header's `hashAlgorithm` names the algorithm for the whole log. A reader resolves it through a registry and refuses the log if the name is unknown (`UNKNOWN_ALGORITHM`). Registering a second algorithm under an existing name is refused (`DUPLICATE_ALGORITHM`). Hash agility therefore does not need a format change: a new algorithm is a new name.

## 4. Entry hash

```
hash = hex(H(canon({ signedAction, prevHash, seq, time })))
```

The input is an object with exactly these four fields. The order is fixed by `ENTRY_HASH_FIELDS`:

1. `signedAction`
2. `prevHash`
3. `seq`
4. `time`

The `hash` field itself is never part of its own input. Under JCS the member order in the canonical bytes is by key, so the listed order is the order in which the input is assembled, and the canonical form is what is hashed. Extra fields on an entry object, if present, are not covered by the hash.

Chain rule:

- Entry 1: `prevHash` equals `headerHash`.
- Entry n for n greater than 1: `prevHash` equals `hash` of entry n - 1.

Verification walks entries in order from the header. The first problem found is reported with its zero-based index and `seq`:

| Reason | Meaning |
| --- | --- |
| `PREV_HASH_MISMATCH` | `prevHash` is not the expected previous hash. Checked first. |
| `HASH_MISMATCH` | The stored `hash` does not match the recomputed hash. |

Sequence continuity is enforced by the writer and re-checked on import (section 6.3), not by the chain walk.

Editing, inserting, removing or reordering any entry breaks the chain at or immediately after that entry.

## 5. Export file shape

An export carries one log in one of two equivalent forms. Both encode every record with canonical JSON, so identical content gives identical bytes.

### 5.1 JSON form

One JSON object:

```json
{
  "formatVersion": "1",
  "header": { "appId": "app", "appVersion": 1, "formatVersion": "1", "hashAlgorithm": "sha-256" },
  "entries": [ { "seq": 1, "signedAction": {}, "prevHash": "...", "hash": "...", "time": 1 } ],
  "checkpoints": [ { "seq": 1, "stateHash": "...", "entryHash": "...", "time": 1 } ],
  "receipts": [ { "seq": 1, "digest": "...", "anchor": "name", "proof": {} } ]
}
```

- `formatVersion` appears at the top level and inside `header`. Both must be the supported version.
- `entries`, `checkpoints` and `receipts` are arrays and are all required. An empty list is `[]`.
- Each array is in strictly ascending `seq` order.

This form is built in memory. Prefer the line form for large logs.

### 5.2 Newline-delimited form

One canonical JSON record per line, UTF-8. Lines are separated by `\n`. The exporter yields lines without a terminator and the caller joins them. Each record is an object tagged by `kind`:

```
{"formatVersion":"1","header":{...},"kind":"header"}
{"entry":{...},"kind":"entry"}
{"checkpoint":{...},"kind":"checkpoint"}
{"kind":"receipt","receipt":{...}}
```

Keys appear in canonical order, so `kind` is not always first on the line. Readers must not rely on key position.

Record order:

1. Exactly one `header` record, first.
2. All `entry` records.
3. All `checkpoint` records.
4. All `receipt` records.

The exporter pulls entries from the log reader one at a time, so exporting does not hold the whole log in memory. Blank lines are ignored on import.

### 5.3 Equivalence

The two forms carry the same header, entries, checkpoints and receipts. Converting one to the other loses nothing. The hashes in the entries do not depend on the form.

## 6. Versioning and refusal

### 6.1 Rule

`formatVersion` is an exact-match string, not a range and not an ordered number. A reader supports exactly the versions it was built for. Today that is `"1"`.

A change to any of the following bumps `LOG_FORMAT_VERSION`:

- header fields or the header hashing rule,
- the entry hash input fields or their order,
- the canonical encoding rules,
- the shape of exports.

Adding a new hash algorithm name does not bump the version, because it is selected by `header.hashAlgorithm`.

### 6.2 Refusal

A log with any other `formatVersion` is refused whole, with `HeaderError` code `UNSUPPORTED_FORMAT_VERSION`. The reader does not guess, downgrade, or skip. The version is checked before any entry is read:

- JSON form: the top-level `formatVersion` and `header.formatVersion` are both checked first.
- Line form: only the first non-blank line is read before the check, and it must be the `header` record.
- Export: a header with an unsupported version is refused on the first pull, before any record is produced.

Newer logs are therefore never partially read by an older build. A migration is a separate, explicit tool that reads the old version and writes the new one.

### 6.3 Other import errors

After the version check, the header is validated: `appId` and `hashAlgorithm` must be non-empty strings and `appVersion` must be a safe integer. Body records are validated lazily as they are consumed. Import never writes to a store.

| Code | Cause |
| --- | --- |
| `MALFORMED_INPUT` | Not an object, bad JSON on a line, a missing or mistyped field, a repeated `header` record, or a `seq` that is not a positive safe integer. |
| `MISSING_HEADER` | Empty input, or the first record is not a `header`. |
| `UNKNOWN_RECORD_KIND` | A `kind` other than `entry`, `checkpoint` or `receipt`. |
| `SEQ_NOT_ASCENDING` | Within one kind, a `seq` that does not exceed the previous one. |

Import checks structure, not hashes. After import, run chain verification (section 4) and checkpoint verification (section 2.4) before trusting the content.

## 7. Verification summary

A log is valid when all of the following hold:

1. `formatVersion` is supported.
2. `header.hashAlgorithm` resolves in the reader's registry.
3. Entry `seq` values run 1, 2, 3, and so on without gaps.
4. The chain from `headerHash` is intact (`PREV_HASH_MISMATCH` and `HASH_MISMATCH` do not occur).
5. Every checkpoint's `entryHash` equals the log's hash at that `seq`, and its `stateHash` equals the hash of the replayed state.
6. Every receipt verifies with the anchor adapter named in `anchor`, where an anchor is trusted.

Steps 1 to 4 need only the log. Step 5 needs the application's rules to replay. Step 6 needs the anchor.
