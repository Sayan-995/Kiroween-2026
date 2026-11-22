// Public entry point of @game2/terrain-assets: the Collision_File reader and its types.
// Safe for the browser: no glTF library and no Node API. The build-time tool is in `@game2/terrain-assets/build`.
export {
  COLLISION_FORMAT_VERSION,
  encodeCollisionBinary,
  encodeManifest,
  expectedByteLength,
  readCollisionFile,
  sha256Hex,
} from './collision-file.js';
export type { CollisionFileError, CollisionManifest } from './collision-file.js';
