// Writes data/default-layout.json from the default Seed and the showdown-60 preset.
// Usage: node --experimental-transform-types scripts/generate-default.ts (or `pnpm generate:default`)
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

const { generateDefaultLayoutText, DEFAULT_SEED } = await import(
  pathToFileURL(resolve(pkg, 'src/data/generator/default-layout.ts')).href
);

const out = resolve(pkg, 'data/default-layout.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, generateDefaultLayoutText());
console.log(`wrote ${out} (seed ${DEFAULT_SEED}, preset showdown-60)`);
