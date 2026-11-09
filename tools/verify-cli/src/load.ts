import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, resolve } from "node:path";
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";
import type { AppDefinition } from "@syncengine/contracts";
import type { LinesSource } from "@syncengine/verify";
import { CliError } from "./args.js";

/** A log ready for the verifier: streamed lines (NDJSON) or the parsed in-memory file form. */
export type LoadedLog =
  | { readonly kind: "lines"; readonly open: LinesSource }
  | { readonly kind: "file"; readonly file: unknown };

/**
 * Streams a file line by line. The file and reader are released when iteration ends, whether it
 * completes, throws, or the consumer stops early.
 */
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
 * Opens an exported log. A `.json` file is parsed whole; anything else is treated as NDJSON and
 * re-opened as a fresh stream on every call of `open`.
 */
export async function loadLog(path: string): Promise<LoadedLog> {
  try {
    if (!(await stat(path)).isFile()) throw new Error("not a file");
    if (extname(path).toLowerCase() === ".json") {
      return { kind: "file", file: JSON.parse(await readFile(path, "utf8")) as unknown };
    }
  } catch (error) {
    throw new CliError("LOG_UNREADABLE", `cannot read log "${path}": ${error instanceof Error ? error.message : String(error)}`);
  }
  return { kind: "lines", open: () => readLines(path) };
}

function isAppDefinition(value: unknown): value is AppDefinition<unknown, unknown> {
  if (typeof value !== "object" || value === null) return false;
  const app = value as Record<string, unknown>;
  return (
    typeof app.id === "string" &&
    typeof app.version === "number" &&
    typeof app.initialState === "function" &&
    typeof app.validate === "function" &&
    typeof app.apply === "function"
  );
}

/** Imports the module at `path` and returns its default export or its `app` export. */
export async function loadAppDefinition(path: string): Promise<AppDefinition<unknown, unknown>> {
  let mod: Record<string, unknown>;
  try {
    mod = (await import(pathToFileURL(resolve(path)).href)) as Record<string, unknown>;
  } catch (error) {
    throw new CliError("APP_UNLOADABLE", `cannot load app module "${path}": ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const candidate of [mod.default, mod.app]) {
    if (isAppDefinition(candidate)) return candidate;
  }
  throw new CliError("APP_UNLOADABLE", `module "${path}" exports no AppDefinition (default export or "app")`);
}
