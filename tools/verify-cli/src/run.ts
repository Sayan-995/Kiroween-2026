import { canonicalize, createSha256 } from "@syncengine/canonical";
import type { HashAlgorithm, SeededRng } from "@syncengine/contracts";
import { verifyExportFile, verifyExportLines } from "@syncengine/verify";
import type { VerifyOutcome } from "@syncengine/verify";
import { CliError, USAGE, parseCliArgs } from "./args.js";
import type { OutputFormat } from "./args.js";
import { loadAppDefinition, loadLog } from "./load.js";

/** Process exit codes. */
export const EXIT = {
  VERIFIED: 0,
  FAILED: 1,
  USAGE: 2,
  UNKNOWN_FORMAT: 3,
} as const;

/** Injectable environment: output sinks and the verification inputs the log does not carry. */
export interface RunIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly hashAlgorithm?: HashAlgorithm;
  /** Must match the random source used when the log was written. Defaults to a seq-keyed hashed source. */
  readonly rngFor?: (seq: number) => SeededRng;
}

function defaultRngFor(alg: HashAlgorithm): (seq: number) => SeededRng {
  return (seq) => {
    let counter = 0;
    return {
      nextInt(maxExclusive) {
        const digest = alg.digest(canonicalize({ seq, counter: counter++ }));
        let n = 0;
        for (let i = 0; i < 6; i++) n = n * 256 + (digest[i] ?? 0);
        return n % maxExclusive;
      },
    };
  };
}

function render(outcome: VerifyOutcome, format: OutputFormat): string {
  if (format === "json") return JSON.stringify(outcome);
  if (outcome.ok) return "verified: log is intact";
  if ("code" in outcome) return `refused: ${outcome.code}: ${outcome.reason}`;
  return `verification failed at seq ${outcome.failedAtSeq} (step ${outcome.step}): ${outcome.reason}`;
}

function exitCodeOf(outcome: VerifyOutcome): number {
  if (outcome.ok) return EXIT.VERIFIED;
  if ("code" in outcome) return outcome.code === "UNKNOWN_FORMAT" ? EXIT.UNKNOWN_FORMAT : EXIT.USAGE;
  return EXIT.FAILED;
}

/** Runs the CLI for `argv` (without node and script entries) and returns the exit code. */
export async function run(argv: readonly string[], io: RunIo): Promise<number> {
  let format: OutputFormat = "text";
  try {
    const parsed = parseCliArgs(argv);
    if (parsed.kind === "help") {
      io.stdout(USAGE);
      return EXIT.VERIFIED;
    }
    const { options } = parsed;
    format = options.format;
    const [log, app] = await Promise.all([loadLog(options.logPath), loadAppDefinition(options.appPath)]);
    const hashAlgorithm = io.hashAlgorithm ?? createSha256();
    const verifyOptions = { app, hashAlgorithm, rngFor: io.rngFor ?? defaultRngFor(hashAlgorithm) };
    const outcome =
      log.kind === "lines"
        ? await verifyExportLines(log.open, verifyOptions)
        : await verifyExportFile(log.file, verifyOptions);
    const text = render(outcome, format);
    // JSON is machine output and always goes to stdout; text failures go to stderr.
    if (outcome.ok || format === "json") io.stdout(text);
    else io.stderr(text);
    return exitCodeOf(outcome);
  } catch (error) {
    if (!(error instanceof CliError)) throw error;
    io.stderr(format === "json" ? JSON.stringify({ ok: false, code: error.code, reason: error.message }) : `error: ${error.message}`);
    if (error.code === "USAGE") io.stderr(USAGE);
    return EXIT.USAGE;
  }
}
