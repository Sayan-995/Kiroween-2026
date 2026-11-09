import { parseArgs } from "node:util";

export type OutputFormat = "text" | "json";

export const OUTPUT_FORMATS: readonly OutputFormat[] = ["text", "json"];

export interface CliOptions {
  readonly logPath: string;
  readonly appPath: string;
  readonly format: OutputFormat;
  /** Room id the log was written in; seeds the default random source. */
  readonly room: string;
}

/** Parsed command line: either a request for help or the options to run with. */
export type ParsedArgs =
  | { readonly kind: "help" }
  | { readonly kind: "run"; readonly options: CliOptions };

/** Defined CLI failure. `code` is stable. */
export class CliError extends Error {
  override readonly name = "CliError";
  readonly code: "USAGE" | "LOG_UNREADABLE" | "APP_UNLOADABLE";
  constructor(code: CliError["code"], message: string) {
    super(message);
    this.code = code;
  }
}

/** Room id used when `--room` is not given. */
export const DEFAULT_ROOM = "default";

export const USAGE = [
  "Usage: verify-cli --app <module> [--room <id>] [--format text|json] <log-file>",
  "",
  "  <log-file>        exported log: NDJSON (.ndjson/.jsonl, default) or JSON (.json)",
  "  -a, --app <path>  module exporting the AppDefinition (default export or `app`)",
  "  -r, --room <id>   room id the log was written in (default: default); seeds ctx.rng",
  "  -f, --format <f>  output format: text (default) or json",
  "  -h, --help        show this help",
].join("\n");

function isFormat(value: string): value is OutputFormat {
  return (OUTPUT_FORMATS as readonly string[]).includes(value);
}

/** Parses argv (without the node and script entries). Throws `CliError("USAGE")` on bad input. */
export function parseCliArgs(argv: readonly string[]): ParsedArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        app: { type: "string", short: "a" },
        room: { type: "string", short: "r" },
        format: { type: "string", short: "f", default: "text" },
        help: { type: "boolean", short: "h" },
      },
    });
  } catch (error) {
    throw new CliError("USAGE", error instanceof Error ? error.message : String(error));
  }
  const { values, positionals } = parsed;
  if (values.help === true) return { kind: "help" };

  const format = values.format ?? "text";
  if (!isFormat(format)) throw new CliError("USAGE", `unknown format "${format}" (expected text or json)`);
  if (values.app === undefined) throw new CliError("USAGE", "missing required option --app");
  const [logPath, ...extra] = positionals;
  if (logPath === undefined) throw new CliError("USAGE", "missing log file path");
  if (extra.length > 0) throw new CliError("USAGE", `unexpected argument "${extra[0] ?? ""}"`);
  return { kind: "run", options: { logPath, appPath: values.app, format, room: values.room ?? DEFAULT_ROOM } };
}
