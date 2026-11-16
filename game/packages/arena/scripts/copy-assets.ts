// Copies only the files the Asset_Registry references into packages/arena/assets.
// Usage: node scripts/copy-assets.ts [--source <dir>] [--dest <dir>]
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ASSET_ENTRIES } from '../src/data/registry/entries.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');

function arg(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  const v = i >= 0 ? process.argv[i + 1] : undefined;
  return v !== undefined ? resolve(v) : fallback;
}

const source = arg('--source', resolve(pkg, '../../../assets'));
const dest = arg('--dest', join(pkg, 'assets'));

const referenced = new Set<string>();
for (const e of ASSET_ENTRIES) {
  if (!/\.(gltf|glb|png)$/i.test(e.sourcePath)) {
    throw new Error(`${e.id}: only glTF, GLB or PNG files may be referenced, got ${e.sourcePath}`);
  }
  referenced.add(e.sourcePath);
  const dir = dirname(e.sourcePath);
  for (const d of e.dependencies) referenced.add(`${dir}/${d}`.replace(/^\.\//, ''));
}

const missing = [...referenced].filter((p) => !existsSync(join(source, p)));
if (missing.length > 0) {
  console.error(`missing source files:\n${missing.map((m) => `  ${m}`).join('\n')}`);
  process.exit(1);
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full));
    else out.push(relative(dest, full).split('\\').join('/'));
  }
  return out;
}

// Remove files that are no longer referenced so the folder never holds unreferenced assets.
for (const f of listFiles(dest)) {
  if (!referenced.has(f)) rmSync(join(dest, f));
}

for (const p of [...referenced].sort()) {
  const target = join(dest, p);
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(join(source, p), target);
}

console.log(`copied ${referenced.size} files to ${dest}`);
