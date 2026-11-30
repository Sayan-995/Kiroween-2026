import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The linked SyncEngine packages live in the repository root, outside game2.
export default defineConfig({
  resolve: {
    // `@syncengine/transport` also exports its Node server adapter, which imports `node:crypto`.
    alias: { 'node:crypto': fileURLToPath(new URL('./src/shims/node-crypto.ts', import.meta.url)) },
  },
  server: { port: 5199, fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] } },
  build: { target: 'es2022' },
});
