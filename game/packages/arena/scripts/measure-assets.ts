// Reads the real asset files with @gltf-transform/core and fails when the registry's triangle counts
// or dominant colours differ from the measured values.
// Usage: node scripts/measure-assets.ts [--root <assets dir>] [--print]
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_ENTRIES } from '../src/data/registry/entries.ts';
import { decodePng, hex, measureFile, parseHex, sampleBitmap } from './lib/measure.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');
const rootIdx = process.argv.indexOf('--root');
const rootArg = rootIdx >= 0 ? process.argv[rootIdx + 1] : undefined;
const root = rootArg !== undefined ? resolve(rootArg) : join(pkg, 'assets');
const print = process.argv.includes('--print');

/** Per-channel tolerance when comparing colours. */
const COLOR_TOLERANCE = 1;
/** Triangles of the Three.js primitives: PlaneGeometry (1 segment) and BoxGeometry (1 segment). */
const PRIMITIVE_TRIANGLES = { plane: 2, box: 12 } as const;

const errors: string[] = [];

function colorsDiffer(a: string, b: string): boolean {
  const ca = parseHex(a);
  const cb = parseHex(b);
  return ca.some((v, i) => Math.abs(v - (cb[i] as number)) > COLOR_TOLERANCE);
}

for (const e of ASSET_ENTRIES) {
  if (e.kind === 'model') {
    const m = await measureFile(join(root, e.sourcePath), e.material.baseColorTexture);
    if (print) console.log(e.id, JSON.stringify(m));
    if (m.triangles !== e.triangles) errors.push(`${e.id}: triangles registry ${e.triangles}, measured ${m.triangles}`);
    if (colorsDiffer(e.material.dominantColor, m.dominantColor)) {
      errors.push(`${e.id}: dominantColor registry ${e.material.dominantColor}, measured ${m.dominantColor}`);
    }
    if (e.id.startsWith('nature/Bush_')) {
      const [r, g, b] = parseHex(m.dominantColor);
      if (!(g > r && g > b)) errors.push(`${e.id}: bush dominant colour ${m.dominantColor} is not green`);
    }
    if (e.material.alphaCutoff !== undefined && m.alphaCutoff !== undefined && e.material.alphaCutoff !== m.alphaCutoff) {
      errors.push(`${e.id}: alphaCutoff registry ${e.material.alphaCutoff}, measured ${m.alphaCutoff}`);
    }
  } else {
    const expected = PRIMITIVE_TRIANGLES[e.kind];
    if (e.triangles !== expected) errors.push(`${e.id}: triangles registry ${e.triangles}, expected ${expected} for a ${e.kind}`);
    const swatch = e.material.swatchUv;
    if (swatch === undefined) {
      errors.push(`${e.id}: primitive without swatchUv`);
      continue;
    }
    const bmp = decodePng(readFileSync(join(root, e.sourcePath)));
    const [r, g, b] = sampleBitmap(bmp, swatch.u, swatch.v);
    const measured = hex(r, g, b);
    if (print) console.log(e.id, measured);
    if (colorsDiffer(e.material.dominantColor, measured)) {
      errors.push(`${e.id}: dominantColor registry ${e.material.dominantColor}, swatch measured ${measured}`);
    }
  }
}

if (errors.length > 0) {
  console.error(`asset measurement failed:\n${errors.map((x) => `  ${x}`).join('\n')}`);
  process.exit(1);
}
console.log(`measured ${ASSET_ENTRIES.length} assets: triangles and dominant colours match the registry`);
