import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// The viewer is a development tool. It serves the animal models straight from the repository's assets/animals folder,
// so the model is at /Eagle/scene.gltf and nothing is copied.
export default defineConfig({
  publicDir: fileURLToPath(new URL('../../assets/animals', import.meta.url)),
  server: { port: 5180 },
  build: { target: 'es2022' },
});
