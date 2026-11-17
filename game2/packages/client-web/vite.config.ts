import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The workspace packages are linked from ../, and the SyncEngine packages from the repository root,
// so the dev server must be allowed to read the whole repository.
export default defineConfig({
  resolve: {
    // `@syncengine/transport` exports its Node server adapter from the same entry point as its browser adapter,
    // and that adapter imports `node:crypto`. The browser never calls it, so a stand-in is enough (see SPIKE-SYNCENGINE.md).
    alias: { 'node:crypto': fileURLToPath(new URL('./src/shims/node-crypto.ts', import.meta.url)) },
  },
  // `host: true` listens on the local network too, so friends on the same Wi-Fi can open the "Network" address.
  server: { host: true, port: 5173, fs: { allow: [fileURLToPath(new URL('../../..', import.meta.url))] } },
  build: { target: 'es2022' },
});
