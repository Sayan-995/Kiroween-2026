// Builds the shipped arena GLB from data/default-layout.json and the showdown-60 preset.
import { readFileSync } from 'node:fs';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SHOWDOWN_60, createNobleHasher, resolve } from '../../src/data/config/index.js';
import { createLayoutParser } from '../../src/data/layout/index.js';
import { createAssetRegistry } from '../../src/data/registry/registry.js';
import { createLayoutSchema } from '../../src/data/schema/layout-schema.js';
import type { FileSink } from '../../src/ports/file-sink.js';
import { createExporter } from '../../src/render/exporter.js';
import type { ExportError, ExportReport } from '../../src/render/exporter-types.js';
import { createNodeAssetLoader } from '../../src/render/node-asset-loader.js';

const pkg = resolvePath(dirname(fileURLToPath(import.meta.url)), '../..');

export const DEFAULT_LAYOUT_PATH = resolvePath(pkg, 'data/default-layout.json');
export const ARENA_GLB_PATH = resolvePath(pkg, 'data/arena.glb');

export type ExportOutcome =
  | { readonly ok: true; readonly report: ExportReport }
  | { readonly ok: false; readonly errors: readonly (ExportError | { readonly message: string })[] };

/** Exports the default Layout to `target` through `sink`. Builds its own registries on every call. */
export async function exportArenaGlb(sink: FileSink, target: string): Promise<ExportOutcome> {
  const hasher = createNobleHasher();
  const registry = createAssetRegistry();
  const arena = resolve(SHOWDOWN_60, hasher);
  const layoutSchema = createLayoutSchema({ registry, hasher });

  const parsed = createLayoutParser().parse(readFileSync(DEFAULT_LAYOUT_PATH, 'utf8'));
  if (!parsed.ok) return { ok: false, errors: parsed.errors.map((e) => ({ message: JSON.stringify(e) })) };

  const loader = createNodeAssetLoader({ registry, assetRoot: resolvePath(pkg, 'assets') });
  const result = await createExporter({ registry, arena, layoutSchema, hasher }).export(parsed.value, loader, sink, target);
  return result.ok ? { ok: true, report: result.value } : { ok: false, errors: result.errors };
}
