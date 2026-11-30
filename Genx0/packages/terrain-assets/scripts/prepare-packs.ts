// Packs the prepared assets into a few download files (see config/asset-packs.json), so the client makes one request per pack.
// Usage: pnpm assets:packs    (reads and writes Genx0/packages/client-web/public; also run at the end of pnpm assets:prepare)
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import type { Zippable } from 'fflate';
import { ASSET_PACKS_FORMAT_VERSION, assetPacksConfigSchema, planAssetPacks } from '../src/asset-packs.ts';
import { sha256Hex } from '../src/collision-file.ts';

const here = dirname(fileURLToPath(import.meta.url));
const game2 = resolve(here, '..', '..', '..');
const publicRoot = join(game2, 'packages', 'client-web', 'public');
const publicAssets = join(publicRoot, 'assets');
const packsFolder = join(publicAssets, 'packs');
// Outside /assets, so it is not cached for a week like the asset files: a new build must be seen at once.
const manifestPath = join(publicRoot, 'asset-packs.json');
const configPath = join(game2, 'config', 'asset-packs.json');
/** Every entry gets the same time, so the same files always give the same pack and the same name. */
const FIXED_TIME = new Date('2026-01-01T00:00:00Z');

function fail(message: string): never {
  console.error(`assets:packs failed: ${message}`);
  process.exit(1);
}

function listFiles(folder: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) out.push(...listFiles(path));
    else out.push(relative(publicAssets, path).split(sep).join('/'));
  }
  return out;
}

if (!existsSync(publicAssets)) fail(`missing ${publicAssets}; run pnpm assets:prepare first`);
const parsed = assetPacksConfigSchema.safeParse(JSON.parse(readFileSync(configPath, 'utf8')));
if (!parsed.success) fail(`invalid ${configPath}: ${parsed.error.message}`);
const config = parsed.data;

// Old packs are removed first, so they are neither packed again nor left behind.
rmSync(packsFolder, { recursive: true, force: true });
rmSync(manifestPath, { force: true });
const plan = planAssetPacks(config, listFiles(publicAssets), (path) => readFileSync(join(publicAssets, path), 'utf8'));

mkdirSync(packsFolder, { recursive: true });
const written: { name: string; background: boolean; url: string; bytes: number; files: number }[] = [];
for (const pack of plan.packs) {
  if (pack.files.length === 0) fail(`pack "${pack.name}" has no files`);
  const entries: Zippable = {};
  // Stored, not compressed: the pictures, models and sounds are compressed already.
  for (const path of pack.files) entries[path] = [readFileSync(join(publicAssets, path)), { level: 0, mtime: FIXED_TIME }];
  const zip = zipSync(entries, { level: 0, mtime: FIXED_TIME });
  if (zip.byteLength > config.maxPackBytes) fail(`pack "${pack.name}" is ${zip.byteLength} bytes, over the limit of ${config.maxPackBytes}; move a folder to another pack`);
  const fileName = `${pack.name}.${sha256Hex(zip).slice(0, 12)}.zip`;
  writeFileSync(join(packsFolder, fileName), zip);
  written.push({ name: pack.name, background: pack.background, url: `/assets/packs/${fileName}`, bytes: zip.byteLength, files: pack.files.length });
}
writeFileSync(manifestPath, `${JSON.stringify({ version: ASSET_PACKS_FORMAT_VERSION, base: '/assets/', packs: written }, null, 2)}\n`);

for (const pack of written) console.log(`Pack ${pack.name}${pack.background ? ' (background)' : ''}: ${pack.files} files, ${(pack.bytes / 1e6).toFixed(1)} MB, ${pack.url}`);
console.log(`Left out (still served one by one): ${plan.leftOut.length} files`);
console.log(`Pack list written to ${manifestPath}`);
