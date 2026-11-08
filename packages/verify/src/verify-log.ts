import type { Checkpoint, HashAlgorithm, LogEntry, LogHeader, LogStore, RoomId } from "@syncengine/contracts";
import { HeaderError, ImportError, LogReader, assertSupportedFormat, importLogFile, importLogLines } from "@syncengine/log";
import { CheckpointStep } from "./checkpoint-step.js";
import { HashChainStep } from "./hash-chain-step.js";
import { VerifyPipeline } from "./pipeline.js";
import type { CheckpointSource, EntrySource, VerifyResult, VerifyStep } from "./pipeline.js";
import { ReplayStep } from "./replay-step.js";
import type { ReplayStepOptions } from "./replay-step.js";

/** The log could not be verified at all: the input was refused before or while being read. */
export interface VerifyRefusal {
  readonly ok: false;
  /** `UNKNOWN_FORMAT` for an unsupported format version, `MALFORMED_INPUT` for a broken export. */
  readonly code: "UNKNOWN_FORMAT" | "MALFORMED_INPUT";
  readonly reason: string;
}

/** Either the pipeline's verdict (first failing seq, step and reason) or a refusal. */
export type VerifyOutcome = VerifyResult | VerifyRefusal;

export interface VerifyLogOptions<S, A> extends ReplayStepOptions<S, A> {
  readonly hashAlgorithm: HashAlgorithm;
  /** Module-contributed steps. They run after the built-in steps and only if those pass. */
  readonly steps?: readonly VerifyStep[];
}

/** A log to verify. Each source call must return a fresh stream. */
export interface LogSource {
  readonly header: LogHeader;
  readonly entries: EntrySource;
  readonly checkpoints?: CheckpointSource;
}

/** Opens a fresh line stream of an NDJSON export on every call. */
export type LinesSource = () => AsyncIterable<string> | Iterable<string>;

function refusalOf(error: unknown): VerifyRefusal {
  if (error instanceof HeaderError) {
    const code = error.code === "UNSUPPORTED_FORMAT_VERSION" ? "UNKNOWN_FORMAT" : "MALFORMED_INPUT";
    return { ok: false, code, reason: error.message };
  }
  if (error instanceof ImportError) return { ok: false, code: "MALFORMED_INPUT", reason: error.message };
  throw error;
}

async function guarded(run: () => Promise<VerifyOutcome>): Promise<VerifyOutcome> {
  try {
    return await run();
  } catch (error) {
    return refusalOf(error);
  }
}

/**
 * Verifies a streaming source with the default pipeline: hash chain, replay, checkpoints, then
 * any module steps. Refuses an unsupported format version before reading a single entry.
 */
export function verifyLog<S, A>(source: LogSource, options: VerifyLogOptions<S, A>): Promise<VerifyOutcome> {
  return guarded(() => {
    assertSupportedFormat(source.header);
    const pipeline = new VerifyPipeline([
      new HashChainStep(),
      new ReplayStep(options),
      new CheckpointStep(options),
      ...(options.steps ?? []),
    ]);
    return pipeline.run({
      header: source.header,
      hashAlgorithm: options.hashAlgorithm,
      entries: source.entries,
      ...(source.checkpoints !== undefined && { checkpoints: source.checkpoints }),
    });
  });
}

/** Verifies a log held in a `LogStore`; entries are read through the store's stream. */
export function verifyStoredLog<S, A>(
  input: {
    readonly store: LogStore;
    readonly room: RoomId;
    readonly header: LogHeader;
    readonly checkpoints?: CheckpointSource;
  },
  options: VerifyLogOptions<S, A>,
): Promise<VerifyOutcome> {
  const reader = new LogReader({ store: input.store, room: input.room });
  return verifyLog(
    {
      header: input.header,
      entries: () => reader.all(),
      ...(input.checkpoints !== undefined && { checkpoints: input.checkpoints }),
    },
    options,
  );
}

/**
 * Verifies a newline-delimited export. The file is re-opened per step pass, so nothing but the
 * current line is held. Only the header line is read before the format version is checked.
 */
export function verifyExportLines<S, A>(open: LinesSource, options: VerifyLogOptions<S, A>): Promise<VerifyOutcome> {
  return guarded(async () => {
    const { header } = await importLogLines(open());
    return verifyLog(
      {
        header,
        entries: async function* (): AsyncGenerator<LogEntry, void, undefined> {
          for await (const record of (await importLogLines(open())).records) {
            if (record.kind === "entry") yield record.entry;
          }
        },
        checkpoints: async function* (): AsyncGenerator<Checkpoint, void, undefined> {
          for await (const record of (await importLogLines(open())).records) {
            if (record.kind === "checkpoint") yield record.checkpoint;
          }
        },
      },
      options,
    );
  });
}

/** Verifies the in-memory export file form (`LogFile`). */
export function verifyExportFile<S, A>(file: unknown, options: VerifyLogOptions<S, A>): Promise<VerifyOutcome> {
  return guarded(() => {
    const { header } = importLogFile(file);
    return verifyLog(
      {
        header,
        entries: async function* (): AsyncGenerator<LogEntry, void, undefined> {
          for await (const record of importLogFile(file).records) if (record.kind === "entry") yield record.entry;
        },
        checkpoints: async function* (): AsyncGenerator<Checkpoint, void, undefined> {
          for await (const record of importLogFile(file).records) {
            if (record.kind === "checkpoint") yield record.checkpoint;
          }
        },
      },
      options,
    );
  });
}
