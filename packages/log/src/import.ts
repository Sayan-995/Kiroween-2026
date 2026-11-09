/**
 * Log import (R12). Reads the two export forms (`LogFile` object and the
 * newline-delimited line stream) and yields validated records. The format
 * version is checked before any entry is looked at; an unknown version is
 * refused with `HeaderError` (`UNSUPPORTED_FORMAT_VERSION`). Import never
 * writes to a store: appending stays with the writer.
 */
import type { LogHeader } from "@syncengine/contracts";
import { assertSupportedFormat } from "./header.js";
import type { LogRecord } from "./export.js";

export type ImportErrorCode =
  | "MALFORMED_INPUT"
  | "MISSING_HEADER"
  | "UNKNOWN_RECORD_KIND"
  | "SEQ_NOT_ASCENDING";

/** Defined import failure. `code` is stable. */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  constructor(code: ImportErrorCode, message: string) {
    super(`log import: ${message}`);
    this.name = "ImportError";
    this.code = code;
  }
}

/** An accepted import: the verified header and the remaining records, pulled lazily. */
export interface ImportedLog {
  readonly header: LogHeader;
  /** Entry, checkpoint and receipt records, each kind in strictly ascending `seq`. */
  readonly records: AsyncGenerator<Exclude<LogRecord, { kind: "header" }>, void, undefined>;
}

type BodyRecord = Exclude<LogRecord, { kind: "header" }>;

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requireObject(value: unknown, what: string): Record<string, unknown> {
  if (!isObject(value)) throw new ImportError("MALFORMED_INPUT", `${what} must be an object`);
  return value;
}

/** Checks the version first (typed refusal), then the remaining header fields. */
function acceptHeader(formatVersion: unknown, headerValue: unknown): LogHeader {
  const header = requireObject(headerValue, "header");
  if (typeof formatVersion !== "string" || typeof header.formatVersion !== "string") {
    throw new ImportError("MALFORMED_INPUT", "formatVersion must be a string");
  }
  assertSupportedFormat({ formatVersion } as LogHeader);
  assertSupportedFormat(header as unknown as LogHeader);
  for (const key of ["appId", "hashAlgorithm"] as const) {
    if (typeof header[key] !== "string" || header[key] === "") {
      throw new ImportError("MALFORMED_INPUT", `header.${key} must be a non-empty string`);
    }
  }
  if (!Number.isSafeInteger(header.appVersion)) {
    throw new ImportError("MALFORMED_INPUT", "header.appVersion must be a safe integer");
  }
  return header as unknown as LogHeader;
}

function seqOf(kind: BodyRecord["kind"], payload: unknown): number {
  const seq = requireObject(payload, kind).seq;
  if (typeof seq !== "number" || !Number.isSafeInteger(seq) || seq < 1) {
    throw new ImportError("MALFORMED_INPUT", `${kind}.seq must be a positive safe integer`);
  }
  return seq;
}

/** Validates one body record and tracks the last `seq` seen per kind. */
function checkBody(value: unknown, last: Map<string, number>): BodyRecord {
  const rec = requireObject(value, "record");
  const kind = rec.kind;
  if (kind === "header") throw new ImportError("MALFORMED_INPUT", "header record appears more than once");
  if (kind !== "entry" && kind !== "checkpoint" && kind !== "receipt") {
    throw new ImportError("UNKNOWN_RECORD_KIND", `unknown record kind ${JSON.stringify(kind)}`);
  }
  const seq = seqOf(kind, rec[kind]);
  const prev = last.get(kind);
  if (prev !== undefined && seq <= prev) {
    throw new ImportError("SEQ_NOT_ASCENDING", `${kind} seq ${seq} does not follow ${prev}`);
  }
  last.set(kind, seq);
  return rec as unknown as BodyRecord;
}

async function* bodyOfFile(file: Record<string, unknown>): AsyncGenerator<BodyRecord, void, undefined> {
  const last = new Map<string, number>();
  for (const [key, kind] of [
    ["entries", "entry"],
    ["checkpoints", "checkpoint"],
    ["receipts", "receipt"],
  ] as const) {
    const list = file[key];
    if (!Array.isArray(list)) throw new ImportError("MALFORMED_INPUT", `${key} must be an array`);
    for (const item of list) yield checkBody({ kind, [kind]: item }, last);
  }
}

/**
 * Imports the in-memory file form. Version and header are checked before this
 * returns; structure of the records is checked as `records` is consumed.
 */
export function importLogFile(input: unknown): ImportedLog {
  const file = requireObject(input, "file");
  const header = acceptHeader(file.formatVersion, file.header);
  return { header, records: bodyOfFile(file) };
}

function parseLine(line: string): unknown {
  try {
    return JSON.parse(line) as unknown;
  } catch {
    throw new ImportError("MALFORMED_INPUT", "line is not valid JSON");
  }
}

async function* bodyOfLines(
  iterator: AsyncIterator<string> | Iterator<string>,
): AsyncGenerator<BodyRecord, void, undefined> {
  const last = new Map<string, number>();
  for (let step = await iterator.next(); step.done !== true; step = await iterator.next()) {
    if (step.value.trim() === "") continue;
    yield checkBody(parseLine(step.value), last);
  }
}

/**
 * Imports the newline-delimited form. Only the first non-blank line is read
 * before this resolves: it must be the header, and its version is checked then.
 * The rest is parsed lazily as `records` is consumed.
 */
export async function importLogLines(lines: AsyncIterable<string> | Iterable<string>): Promise<ImportedLog> {
  const iterator =
    Symbol.asyncIterator in lines ? lines[Symbol.asyncIterator]() : (lines as Iterable<string>)[Symbol.iterator]();
  let step = await iterator.next();
  while (step.done !== true && step.value.trim() === "") step = await iterator.next();
  if (step.done === true) throw new ImportError("MISSING_HEADER", "input is empty");
  const first = requireObject(parseLine(step.value), "first record");
  if (first.kind !== "header") throw new ImportError("MISSING_HEADER", "first record must be the header");
  const header = acceptHeader(first.formatVersion, first.header);
  return { header, records: bodyOfLines(iterator) };
}
