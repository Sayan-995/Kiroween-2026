// Writes data/arena.glb from data/default-layout.json and the showdown-60 preset.
// Usage: node --experimental-transform-types scripts/export-glb.ts (or `pnpm export:glb`)
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkg = resolve(here, '..');

// The sources import siblings as `./x.js`; map those to the `.ts` files so Node can run them directly.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (/^\.\.?\//.test(specifier) && specifier.endsWith('.js') && context.parentURL !== undefined) {
      const ts = new URL(specifier.replace(/\.js$/, '.ts'), context.parentURL);
      if (existsSync(fileURLToPath(ts))) return nextResolve(ts.href, context);
    }
    return nextResolve(specifier, context);
  },
});

const load = (path: string) => import(pathToFileURL(resolve(pkg, path)).href);
const [config, layoutMod, registryMod, schemaMod, exporterMod, loaderMod, sinkMod] = await Promise.all([
  load('src/data/config/index.ts'),
  load('src/data/layout/index.ts'),
  load('src/data/registry/registry.ts'),
  load('src/data/schema/layout-schema.ts'),
  load('src/render/exporter.ts'),
  load('src/render/node-asset-loader.ts'),
  load('src/render/node-file-sink.ts'),
]);

const hasher = config.createNobleHasher();
const registry = registryMod.createAssetRegistry();
const layoutSchema = schemaMod.createLayoutSchema({ registry, hasher });
const arena = config.resolve(config.SHOWDOWN_60, hasher);

const parsed = layoutMod.createLayoutParser().parse(readFileSync(resolve(pkg, 'data/default-layout.json'), 'utf8'));
if (!parsed.ok) {
  console.error('data/default-layout.json is invalid:', JSON.stringify(parsed.errors, null, 2));
  process.exit(1);
}

const exporter = exporterMod.createExporter({ registry, arena, layoutSchema, hasher });
const loader = loaderMod.createNodeAssetLoader({ registry, assetRoot: resolve(pkg, 'assets') });
const out = resolve(pkg, 'data/arena.glb');
const result = await exporter.export(parsed.value, loader, new sinkMod.NodeFileSink(), out);
if (!result.ok) {
  console.error('GLB export failed:', JSON.stringify(result.errors, null, 2));
  process.exit(1);
}
const r = result.value;
console.log(`wrote ${out} (${r.bytes} bytes, ${r.triangles} triangles, ${r.nodes} nodes, ${r.meshes} meshes, ${r.materials} materials)`);
