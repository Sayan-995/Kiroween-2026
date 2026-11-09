import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CliError, PACKAGE_NAME, loadAppDefinition, loadLog, parseCliArgs, readLines } from "./index.js";

describe("verify-cli", () => {
  it("exposes its package name", () => {
    expect(PACKAGE_NAME).toBe("@syncengine/verify-cli");
  });
});

describe("parseCliArgs", () => {
  it("parses path, app and format", () => {
    expect(parseCliArgs(["--app", "app.js", "-f", "json", "log.ndjson"])).toEqual({
      kind: "run",
      options: { logPath: "log.ndjson", appPath: "app.js", format: "json", room: "default" },
    });
  });
  it("reads --room", () => {
    const parsed = parseCliArgs(["--room", "r1", "-a", "app.js", "log.ndjson"]);
    expect(parsed.kind === "run" && parsed.options.room).toBe("r1");
  });

  it("defaults the format to text", () => {
    const parsed = parseCliArgs(["log.ndjson", "-a", "app.js"]);
    expect(parsed.kind === "run" && parsed.options.format).toBe("text");
  });

  it("returns help without requiring other arguments", () => {
    expect(parseCliArgs(["--help"])).toEqual({ kind: "help" });
  });

  it.each([
    [["log.ndjson"]],
    [["--app", "a.js"]],
    [["--app", "a.js", "a", "b"]],
    [["--app", "a.js", "--format", "xml", "a"]],
    [["--bogus", "--app", "a.js", "a"]],
  ])("rejects bad usage %j", (argv) => {
    expect(() => parseCliArgs(argv)).toThrow(CliError);
    try {
      parseCliArgs(argv);
    } catch (error) {
      expect((error as CliError).code).toBe("USAGE");
    }
  });
});

describe("loading", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "verify-cli-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("streams non-empty lines, handling CRLF, and can be re-opened", async () => {
    const path = join(dir, "a.ndjson");
    await writeFile(path, '{"a":1}\r\n\r\n{"b":2}\n');
    const loaded = await loadLog(path);
    expect(loaded.kind).toBe("lines");
    if (loaded.kind !== "lines") return;
    for (let pass = 0; pass < 2; pass++) {
      const lines: string[] = [];
      for await (const line of loaded.open()) lines.push(line);
      expect(lines).toEqual(['{"a":1}', '{"b":2}']);
    }
  });

  it("releases the file when the consumer stops early", async () => {
    const path = join(dir, "big.ndjson");
    await writeFile(path, `${'{"x":1}\n'.repeat(50_000)}`);
    for await (const line of readLines(path)) {
      expect(line).toBe('{"x":1}');
      break;
    }
    // Deleting a still-open file fails on Windows, so success shows the handle was released.
    await rm(path);
  });

  it("parses a .json export whole", async () => {
    const path = join(dir, "a.json");
    await writeFile(path, '{"formatVersion":1}');
    expect(await loadLog(path)).toEqual({ kind: "file", file: { formatVersion: 1 } });
  });

  it("reports a missing or malformed log as LOG_UNREADABLE", async () => {
    await expect(loadLog(join(dir, "missing.ndjson"))).rejects.toMatchObject({ code: "LOG_UNREADABLE" });
    const bad = join(dir, "bad.json");
    await writeFile(bad, "{nope");
    await expect(loadLog(bad)).rejects.toMatchObject({ code: "LOG_UNREADABLE" });
  });

  it("loads an AppDefinition from the default or named export", async () => {
    const body = "{ id: 'x', version: 1, actions: {}, initialState() { return 0; }, validate() { return { ok: true }; }, apply(s) { return s; } }";
    const byDefault = join(dir, "default.mjs");
    const byName = join(dir, "named.mjs");
    await writeFile(byDefault, `export default ${body};`);
    await writeFile(byName, `export const app = ${body};`);
    expect((await loadAppDefinition(byDefault)).id).toBe("x");
    expect((await loadAppDefinition(byName)).version).toBe(1);
  });

  it("rejects modules that are missing or export no app", async () => {
    const none = join(dir, "none.mjs");
    await writeFile(none, "export const other = 1;");
    await expect(loadAppDefinition(none)).rejects.toMatchObject({ code: "APP_UNLOADABLE" });
    await expect(loadAppDefinition(join(dir, "absent.mjs"))).rejects.toMatchObject({ code: "APP_UNLOADABLE" });
  });
});
