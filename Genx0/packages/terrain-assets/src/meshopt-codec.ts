// The shipped MeshCodec: meshoptimizer's WebAssembly encoder and decoder.
// The version is pinned to the one whose decoder three.js ships (three/examples/jsm/libs/meshopt_decoder.module.js), so the browser decodes what this writes.
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import type { MeshCodec } from './mesh-compression.js';

export function createMeshoptCodec(): MeshCodec {
  return {
    async ready(): Promise<void> {
      await Promise.all([MeshoptEncoder.ready, MeshoptDecoder.ready]);
    },
    encoder: MeshoptEncoder,
    decoder: MeshoptDecoder,
  };
}
