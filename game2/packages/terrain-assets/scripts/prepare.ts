// Copies the terrain, first-person weapon and sound assets for the client and derives the Collision_File from the unmodified glTF.
// Usage: pnpm assets:prepare    (reads <repo>/assets, writes game2/packages/client-web/public/assets)
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { NodeIO } from '@gltf-transform/core';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCollisionFile, collisionSetSchema } from '../src/build.ts';
import { sha256Hex } from '../src/collision-file.ts';

const here = dirname(fileURLToPath(import.meta.url));
const game2 = resolve(here, '..', '..', '..');
const assetsRoot = resolve(game2, '..', 'assets');
const terrainSource = join(assetsRoot, 'terrain');
const fppSource = join(assetsRoot, 'Fpp_Fbx');
const fppModel = join(fppSource, 'source', 'HandWithGloves.fbx');
const fppTextures = join(fppSource, 'textures');
// The FBX pack ships no license file, so the credit of the same model is kept in game2/config.
const fppLicense = join(game2, 'config', 'fpp-license.txt');
const publicAssets = join(game2, 'packages', 'client-web', 'public', 'assets');
const terrainTarget = join(publicAssets, 'terrain');
const fppTarget = join(publicAssets, 'fpp');
const audioSource = join(assetsRoot, 'audio');
const audioTarget = join(publicAssets, 'audio');
const audioFile = /\.(mp3|wav|ogg|m4a)$/i;

function fail(message: string): never {
  console.error(`prepare failed: ${message}`);
  process.exit(1);
}

const configPath = join(game2, 'config', 'collision-set.json');
const configParsed = collisionSetSchema.safeParse(JSON.parse(readFileSync(configPath, 'utf8')));
if (!configParsed.success) fail(`invalid ${configPath}: ${configParsed.error.message}`);

for (const required of [join(terrainSource, 'scene.gltf'), join(terrainSource, 'scene.bin'), join(terrainSource, 'license.txt'), fppModel, fppTextures, fppLicense, join(audioSource, 'license.txt')]) {
  if (!existsSync(required)) fail(`missing source file ${required}`);
}

// Derive the collision data first, so that nothing is written when it fails.
const gltfBytes = readFileSync(join(terrainSource, 'scene.gltf'));
const sourceSha256 = sha256Hex(gltfBytes);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(join(terrainSource, 'scene.gltf'));
const built = buildCollisionFile(
  { document, sourceName: 'scene.gltf', sourceSha256, binaryName: 'terrain.collision.bin' },
  configParsed.data,
);
if (!built.ok) fail(`${built.error.code}: ${built.error.message}`);

mkdirSync(terrainTarget, { recursive: true });
// The weapon folder is generated, so it is replaced as a whole (this also drops files from older weapon packs).
rmSync(fppTarget, { recursive: true, force: true });
mkdirSync(join(fppTarget, 'textures'), { recursive: true });

cpSync(terrainSource, terrainTarget, { recursive: true });
// The FBX refers to its textures by absolute paths on the author's machine; the client maps them to textures/<name>.
cpSync(fppModel, join(fppTarget, 'weapon.fbx'));
cpSync(fppLicense, join(fppTarget, 'license.txt'));
for (const name of readdirSync(fppTextures)) {
  if (name.toLowerCase().endsWith('.png')) cpSync(join(fppTextures, name), join(fppTarget, 'textures', name));
}
// Sounds are generated like the weapon folder. Only files directly in assets/audio are copied, so a subfolder keeps unused files out of the game.
rmSync(audioTarget, { recursive: true, force: true });
mkdirSync(audioTarget, { recursive: true });
cpSync(join(audioSource, 'license.txt'), join(audioTarget, 'license.txt'));
const audioNames = readdirSync(audioSource).filter((name) => audioFile.test(name));
for (const name of audioNames) cpSync(join(audioSource, name), join(audioTarget, name));
cpSync(join(game2, 'config', 'spawn.json'), join(publicAssets, 'spawn.json'));
writeFileSync(join(terrainTarget, 'terrain.collision.json'), built.value.manifestText);
writeFileSync(join(terrainTarget, 'terrain.collision.bin'), built.value.binary);

const copiedSha256 = sha256Hex(readFileSync(join(terrainTarget, 'scene.gltf')));
if (copiedSha256 !== sourceSha256) fail('the copied scene.gltf does not match the source hash');

const m = built.value.manifest;
const r = (n: number): string => n.toFixed(2);
console.log(`Terrain copied to ${terrainTarget}`);
console.log(`First-person weapon copied to ${fppTarget}`);
console.log(`${audioNames.length} sound files copied to ${audioTarget}`);
console.log(`Collision: ${m.triangleCount} triangles, ${m.vertexCount} vertices, ${m.binary.byteLength} bytes`);
console.log(`Bounds: x ${r(m.bounds.min.x)}..${r(m.bounds.max.x)}, y ${r(m.bounds.min.y)}..${r(m.bounds.max.y)}, z ${r(m.bounds.min.z)}..${r(m.bounds.max.z)}`);
console.log(`Source scene.gltf sha256 ${sourceSha256}`);
