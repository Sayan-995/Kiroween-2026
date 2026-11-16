import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

interface PackageJson {
  readonly dependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
  readonly optionalDependencies?: Record<string, string>;
  readonly bin?: string | Record<string, string>;
}

const readJson = (path: string): PackageJson =>
  JSON.parse(readFileSync(path, "utf8")) as PackageJson;

const manifest = readJson(join(packageDir, "package.json"));

const allDependencies = (): [string, string][] =>
  [
    manifest.dependencies,
    manifest.devDependencies,
    manifest.peerDependencies,
    manifest.optionalDependencies,
  ].flatMap((group) => Object.entries(group ?? {}));

// A plain exact version such as 1.2.3 or 1.2.3-beta.1.
const EXACT = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
// An aliased exact version such as npm:@typescript/typescript6@6.0.2.
const EXACT_ALIAS = /^npm:(?:@[^/@\s]+\/)?[^/@\s]+@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

describe("package configuration", () => {
  it("declares at least one dependency", () => {
    expect(allDependencies().length).toBeGreaterThan(0);
  });

  it("pins every dependency to an exact version", () => {
    const offenders = allDependencies().filter(
      ([, spec]) => !EXACT.test(spec) && !EXACT_ALIAS.test(spec),
    );
    expect(offenders).toEqual([]);
  });

  it("uses no range operators in any dependency version", () => {
    const offenders = allDependencies().filter(([, spec]) =>
      /[\^~*<>=|\sx]|latest|\|\|/.test(spec.replace(/^npm:/, "").replace(/^@?[^@]+@/, "")),
    );
    expect(offenders).toEqual([]);
  });

  it("has no SyncEngine dependency", () => {
    const offenders = allDependencies().filter(
      ([name, spec]) => /syncengine/i.test(name) || /syncengine/i.test(spec),
    );
    expect(offenders).toEqual([]);
  });

  it("passes tsc --noEmit in strict mode", () => {
    const typescriptDir = join(packageDir, "node_modules", "typescript");
    const bin = readJson(join(typescriptDir, "package.json")).bin;
    const rel = typeof bin === "string" ? bin : Object.values(bin ?? {})[0];
    expect(rel).toBeDefined();

    const result = spawnSync(
      process.execPath,
      [join(typescriptDir, rel as string), "--noEmit", "-p", "tsconfig.json"],
      { cwd: packageDir, encoding: "utf8" },
    );
    expect(`${result.stdout}${result.stderr}`.trim()).toBe("");
    expect(result.status).toBe(0);

    const base = readFileSync(join(packageDir, "..", "..", "tsconfig.base.json"), "utf8");
    expect(JSON.parse(base).compilerOptions.strict).toBe(true);
  }, 120_000);
});
