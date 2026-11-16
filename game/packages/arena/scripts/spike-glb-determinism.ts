// Spike: byte-identical GLB export. Run: node scripts/spike-glb-determinism.ts
// With --emit it prints the SHA-256 of one normalised export (used for the separate-process runs).
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  checkGlb,
  exportNormalised,
  exportRaw,
  buildFixtureScene,
  loadPaletteBytes,
  sha256Hex,
} from "./glb-spike-lib.ts";

async function main(): Promise<void> {
  if (process.argv.includes("--emit")) {
    process.stdout.write(sha256Hex(await exportNormalised()));
    return;
  }

  const rawA = sha256Hex(await exportRaw(buildFixtureScene()));
  const rawB = sha256Hex(await exportRaw(buildFixtureScene()));
  const a = await exportNormalised();
  const b = await exportNormalised();
  const inProcess = sha256Hex(a) === sha256Hex(b);

  const self = fileURLToPath(import.meta.url);
  const child = (): string => {
    const r = spawnSync(process.execPath, [self, "--emit"], { encoding: "utf8" });
    if (r.status !== 0) throw new Error(`child failed: ${r.stderr}`);
    return r.stdout.trim();
  };
  const c1 = child();
  const c2 = child();
  const crossProcess = c1 === c2 && c1 === sha256Hex(a);

  const checks = await checkGlb(a, loadPaletteBytes());
  const report = {
    rawExportsIdentical: rawA === rawB,
    normalisedInProcessIdentical: inProcess,
    normalisedCrossProcessIdentical: crossProcess,
    bytes: a.length,
    sha256: sha256Hex(a),
    checks,
  };
  console.log(JSON.stringify(report, null, 2));
  const ok =
    inProcess && crossProcess && Object.values(checks).every((v) => v === true);
  process.exit(ok ? 0 : 1);
}

void main();
