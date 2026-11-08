import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname } from "node:path";
import { createInterface } from "node:readline";
import type { LogEntry, LogHeader } from "@syncengine/contracts";
import { importLogFile, importLogLines } from "@syncengine/log";
import type { ImportedLog } from "@syncengine/log";

export type InspectorErrorCode = "LOG_UNREADABLE" | "BAD_RANGE" | "NO_APP";

/** Defined inspector failure. `code` is stable. */
export class InspectorError extends Error {
  readonly code: InspectorErrorCode;
  constructor(code: InspectorErrorCode, message: string) {
    super(message);
    this.name = "InspectorError";
    this.code = code;
  }
}

/** A re-openable exported log: every `open` yields a fresh, validated import. */
export interface LogSource {
  open(): Promise<ImportedLog>;
}

/** Streams the non-empty lines of a file; the file is released when iteration ends. */
export async function* readLines(path: string): AsyncGenerator<string, void, undefined> {
  const stream = createReadStream(path, { encoding: "utf8" });
  const reader = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of reader) {
      if (line.length > 0) yield line;
    }
  } finally {
    reader.close();
    stream.destroy();
  }
}

/**
 * Opens an exported log. A `.json` file is parsed once; anything else is read as the
 * newline-delimited form and streamed again on each `open`. The header is validated here.
 */
export async function openSource(path: string): Promise<{ readonly header: LogHeader; readonly source: LogSource }> {
  let source: LogSource;
  try {
    if (!(await stat(path)).isFile()) throw new Error("not a file");
    if (extname(path).toLowerCase() === ".json") {
      const file = JSON.parse(await readFile(path, "utf8")) as unknown;
      source = { open: async () => importLogFile(file) };
    } else {
      source = { open: () => importLogLines(readLines(path)) };
    }
    const first = await source.open();
    await first.records.return(undefined);
    return { header: first.header, source };
  } catch (error) {
    if (error instanceof Error && error.name === "ImportError") throw error;
    if (error instanceof Error && error.name === "HeaderError") throw error;
    throw new InspectorError(
      "LOG_UNREADABLE",
      `cannot read log "${path}": ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

/** Entries of an import in ascending `seq` order, skipping other record kinds. */
export async function* entriesOf(imported: ImportedLog): AsyncGenerator<LogEntry, void, undefined> {
  for await (const record of imported.records) {
    if (record.kind === "entry") yield record.entry;
  }
}
