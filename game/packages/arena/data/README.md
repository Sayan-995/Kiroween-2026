# Shipped data

`default-layout.json` is the one shipped default Layout. It is generated from the default Seed `20261031` (`DEFAULT_SEED` in `src/data/generator/default-layout.ts`) and the `showdown-60` preset, then printed by the canonical Layout printer.

Regenerate it with `pnpm generate:default`. `test/default-layout.test.ts` fails if regenerating gives different bytes from the shipped file.
