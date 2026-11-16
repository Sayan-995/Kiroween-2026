import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const pkg = dirname(fileURLToPath(import.meta.url));
const dataDir = join(pkg, 'data');
const SERVED_DATA_FILES = ['default-layout.json', 'arena.glb'] as const;

/** Serves `data/default-layout.json` and `data/arena.glb` under `/data/` in dev and copies them into the build. */
function dataFiles(): Plugin {
  return {
    name: 'arena-data-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const name = SERVED_DATA_FILES.find((f) => req.url?.split('?')[0] === `/data/${f}`);
        const file = name === undefined ? undefined : join(dataDir, name);
        if (file === undefined || !existsSync(file)) return next();
        res.setHeader('Content-Type', name === 'arena.glb' ? 'model/gltf-binary' : 'application/json');
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const name of SERVED_DATA_FILES) {
        const file = join(dataDir, name);
        if (existsSync(file)) this.emitFile({ type: 'asset', fileName: `data/${name}`, source: readFileSync(file) });
      }
    },
  };
}

export default defineConfig({
  root: resolve(pkg, 'src/viewer'),
  base: './',
  publicDir: resolve(pkg, 'assets'),
  plugins: [dataFiles()],
  server: { fs: { allow: [pkg] } },
  build: { outDir: resolve(pkg, 'dist-viewer'), emptyOutDir: true },
});
