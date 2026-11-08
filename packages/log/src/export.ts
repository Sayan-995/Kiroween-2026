/**
 * Log export (R12). Two forms of the same content:
 * - `exportLog` builds the file shape `{ formatVersion, header, entries,
 *   checkpoints, receipts }` in memory;
 * - `exportLogLines` streams newline-delimited records, header first, so a
 *   large log is never fully held in memory.
 *
 * Every record is serialized with the canonical encoder, so output bytes are
 * identical for identical content. Import is a separate concern.
 */
import { canonicalizeToString } from "@syncengine/canonical";
import type { CanonicalValue } from "@syncengine/canonical";
import type { Checkpoint, LogEntry, LogExport, LogHeader, Receipt } from "@syncengine/contracts";
import { assertSupportedFormat } from "./header.js";
import type { LogReader } from "./reader.js";

/** The exported log file: the contracts export shape plus anchor receipts. */
export interface LogFile extends LogExport {
  readonly receipts: readonly Receipt[];
}

/** One record of the newline-delimited form. The first record is always `header`. */
export type LogRecord =
  | { readonly kind: "header"; readonly formatVersion: string; readonly header: LogHeader }
  | { readonly kind: "entry"; readonly entry: LogEntry }
  | { readonly kind: "checkpoint"; readonly checkpoint: Checkpoint }
  | { readonly kind: "receipt"; readonly receipt: Receipt };

export interface ExportLogOptions {
  readonly reader: LogReader;
  readonly header: LogHeader;
  /** Checkpoints in ascending `seq` order; omitted means none. */
  readonly checkpoints?: Iterable<Checkpoint> | AsyncIterable<Checkpoint>;
  /** Receipts in ascending `seq` order; omitted means none. */
  readonly receipts?: Iterable<Receipt> | AsyncIterable<Receipt>;
}

/** Canonical JSON text of one record (no line terminator). */
function encodeRecord(record: LogRecord): string {
  return canonicalizeToString(record as unknown as CanonicalValue);
}

/** Streams records: header, then entries, checkpoints, receipts. */
async function* records(options: ExportLogOptions): AsyncGenerator<LogRecord, void, undefined> {
  assertSupportedFormat(options.header);
  yield { kind: "header", formatVersion: options.header.formatVersion, header: options.header };
  for await (const entry of options.reader.all()) yield { kind: "entry", entry };
  if (options.checkpoints) for await (const checkpoint of options.checkpoints) yield { kind: "checkpoint", checkpoint };
  if (options.receipts) for await (const receipt of options.receipts) yield { kind: "receipt", receipt };
}

/**
 * Streams the export as lines of canonical JSON, one record per line, header
 * first. Lines carry no terminator; join them with "\n" when writing a file.
 * Throws `HeaderError` (`UNSUPPORTED_FORMAT_VERSION`) on the first pull when
 * the header's format version is not this build's.
 */
export async function* exportLogLines(options: ExportLogOptions): AsyncGenerator<string, void, undefined> {
  for await (const record of records(options)) yield encodeRecord(record);
}

/** Builds the whole export file in memory. Prefer `exportLogLines` for large logs. */
export async function exportLog(options: ExportLogOptions): Promise<LogFile> {
  const entries: LogEntry[] = [];
  const checkpoints: Checkpoint[] = [];
  const receipts: Receipt[] = [];
  for await (const record of records(options)) {
    if (record.kind === "entry") entries.push(record.entry);
    else if (record.kind === "checkpoint") checkpoints.push(record.checkpoint);
    else if (record.kind === "receipt") receipts.push(record.receipt);
  }
  return { formatVersion: options.header.formatVersion, header: options.header, entries, checkpoints, receipts };
}
