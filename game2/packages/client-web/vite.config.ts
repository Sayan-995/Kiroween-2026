import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The workspace packages are linked from ../, so the dev server must be allowed to read the whole game2 folder.
export default defineConfig({
  server: { port: 5173, fs: { allow: [fileURLToPath(new URL('../..', import.meta.url))] } },
  build: { target: 'es2022' },
});
