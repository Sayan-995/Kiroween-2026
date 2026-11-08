import { describe, expect, it } from "vitest";
import {
  CONTRACTS_VERSION,
  ENTRY_HASH_FIELDS,
  LOG_FORMAT_VERSION,
  type Checkpoint,
  type LogEntry,
  type LogExport,
  type LogHeader,
} from "./index.js";

describe("log types and constants", () => {
  it("exposes string version constants", () => {
    expect(typeof LOG_FORMAT_VERSION).toBe("string");
    expect(typeof CONTRACTS_VERSION).toBe("string");
  });

  it("fixes the entry hash field order", () => {
    expect([...ENTRY_HASH_FIELDS]).toEqual(["signedAction", "prevHash", "seq", "time"]);
  });

  it("composes a log export from header, entries and checkpoints", () => {
    const header: LogHeader = {
      appId: "app",
      appVersion: 1,
      formatVersion: LOG_FORMAT_VERSION,
      hashAlgorithm: "sha256",
    };
    const entry: LogEntry = {
      seq: 1,
      signedAction: {
        action: { type: "add", payload: { n: "9007199254740993" }, actionId: "a1", baseSeq: 0, actor: "u" },
      },
      prevHash: "h0",
      hash: "h1",
      time: 1,
    };
    const checkpoint: Checkpoint = { seq: 1, stateHash: "s", entryHash: "h1", time: 1 };
    const file: LogExport = {
      formatVersion: LOG_FORMAT_VERSION,
      header,
      entries: [entry],
      checkpoints: [checkpoint],
    };
    expect(file.entries[0]?.signedAction.signature).toBeUndefined();
    expect(file.checkpoints[0]?.entryHash).toBe(file.entries[0]?.hash);
  });
});
