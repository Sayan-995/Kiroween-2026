// Copies the terrain, first-person weapon and sound assets for the client and derives the Collision_File from the unmodified glTF.
// Usage: pnpm assets:prepare    (reads <repo>/assets, writes game2/packages/client-web/public/assets)
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { NodeIO } from '@gltf-transform/core';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { buildCollisionFile, collisionSetSchema } from '../src/build.ts';
import { thinTrees, treeThinningSchema } from '../src/thin-trees.ts';
import { sha256Hex } from '../src/collision-file.ts';
import { createKtx2Toolkit } from '../src/ktx2-toolkit.ts';
import { textureCompressionSchema } from '../src/texture-compression.ts';
import { describeTextures, prepareTextures } from './prepare-textures.ts';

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
// Third-person character: the model and its animation clips, listed in config/tpp-assets.json.
const tppManifest = join(game2, 'config', 'tpp-assets.json');
const tppLicense = join(game2, 'config', 'tpp-license.txt');
const tppTarget = join(publicAssets, 'tpp');
// The rifle that the NPC carries. Only the four maps the client uses are copied (the pack also has a 40 MB ambient occlusion map).
const rifleSource = join(assetsRoot, 'M16');
const rifleModel = join(rifleSource, 'source', 'm16a3.fbx');
const rifleMaps = ['BaseColor', 'Metallic', 'Normal', 'Roughness'].map((name) => `m16_M16A3_${name}.png`);
const rifleTarget = join(publicAssets, 'm16');
// Animals that the player can change into: the model folders named in config/forms.json.
const formsManifest = join(game2, 'config', 'forms.json');
// The panorama that fills the view while the player changes form (an equirectangular picture).
const transformTexture = join(assetsRoot, 'Transformation', 'textures', 'texture_0.jpeg');
const transformTarget = join(publicAssets, 'transform');
// GPU-compressed (KTX2) copies of the textures are made next to the plain ones, see config/texture-compression.json.
const textureConfigPath = join(game2, 'config', 'texture-compression.json');
// Kong (game2/king-kong-2005): the FBX names its pictures by absolute paths, some missing, so the client builds the
// materials itself from these pictures. They are renamed so that the compression step tells normal maps from colour.
const kongSource = join(game2, 'king-kong-2005');
const kongModel = join(kongSource, 'source', 'Kong.fbx');
const kongClips: readonly string[] = ['Orc Idle.fbx', 'Mutant Walking.fbx', 'Running.fbx', 'Unarmed Turn Right 90.fbx', 'Mutant Jump Attack.fbx'];
const kongMaps: Readonly<Record<string, string>> = {
  'body_color.jpg': 'KongBody_D.jpg',
  'body_normal.jpg': 'KongBody_N.jpg',
  'fur_color.png': 'KongFur_D.png',
  'fur_normal.jpg': 'KongFur_N.jpg',
  'eyes_color.jpg': 'KongEyes_D.jpg',
  'eyes_normal.jpg': 'KongEyes_N.jpg',
};
const kongLicense = join(game2, 'config', 'kong-license.txt');
const kongTarget = join(publicAssets, 'kong');
const audioSource = join(assetsRoot, 'audio');
const audioTarget = join(publicAssets, 'audio');
const audioFile = /\.(mp3|wav|ogg|m4a)$/i;

function fail(message: string): never {
  console.error(`prepare failed: ${message}`);
  process.exit(1);
}

/**
 * The JSON part of a model: the whole file for a `.gltf`, the first chunk for a `.glb` (a binary glTF keeps its buffer
 * and usually its pictures inside, so it seldom refers to other files).
 */
function readGltfJson(path: string): unknown {
  const bytes = readFileSync(path);
  if (!/\.glb$/i.test(path)) return JSON.parse(bytes.toString('utf8'));
  // Header: magic "glTF", version, length; then the JSON chunk: length, type "JSON", data.
  if (bytes.length < 20 || bytes.readUInt32LE(0) !== 0x46546c67 || bytes.readUInt32LE(16) !== 0x4e4f534a) fail(`${path} is not a binary glTF file`);
  const jsonLength = bytes.readUInt32LE(12);
  return JSON.parse(bytes.subarray(20, 20 + jsonLength).toString('utf8'));
}

const configPath = join(game2, 'config', 'collision-set.json');
const configParsed = collisionSetSchema.safeParse(JSON.parse(readFileSync(configPath, 'utf8')));
if (!configParsed.success) fail(`invalid ${configPath}: ${configParsed.error.message}`);
// Tree thinning is optional: without config/tree-thinning.json the terrain is copied unchanged.
const thinningPath = join(game2, 'config', 'tree-thinning.json');
const thinningParsed = existsSync(thinningPath) ? treeThinningSchema.safeParse(JSON.parse(readFileSync(thinningPath, 'utf8'))) : undefined;
if (thinningParsed !== undefined && !thinningParsed.success) fail(`invalid ${thinningPath}: ${thinningParsed.error.message}`);

const textureConfigParsed = existsSync(textureConfigPath) ? textureCompressionSchema.safeParse(JSON.parse(readFileSync(textureConfigPath, 'utf8'))) : undefined;
if (textureConfigParsed === undefined) fail(`missing ${textureConfigPath}`);
if (!textureConfigParsed.success) fail(`invalid ${textureConfigPath}: ${textureConfigParsed.error.message}`);

for (const required of [join(terrainSource, 'scene.gltf'), join(terrainSource, 'scene.bin'), join(terrainSource, 'license.txt'), fppModel, fppTextures, fppLicense, join(audioSource, 'license.txt')]) {
  if (!existsSync(required)) fail(`missing source file ${required}`);
}

if (!existsSync(transformTexture)) fail(`missing transformation panorama ${transformTexture}`);
if (!existsSync(tppManifest) || !existsSync(tppLicense)) fail('missing config/tpp-assets.json or config/tpp-license.txt');
const tppParsed = z
  .strictObject({
    sourceFolder: z.string().min(1),
    model: z.string().min(1),
    selfLight: z.number().min(0).max(1),
    rifleGrip: z.strictObject({
      position: z.tuple([z.number(), z.number(), z.number()]),
      axes: z.strictObject({
        x: z.tuple([z.number(), z.number(), z.number()]),
        y: z.tuple([z.number(), z.number(), z.number()]),
        z: z.tuple([z.number(), z.number(), z.number()]),
      }),
    }),
    clips: z.record(z.string(), z.string().min(1)),
  })
  .safeParse(JSON.parse(readFileSync(tppManifest, 'utf8')));
if (!tppParsed.success) fail(`invalid ${tppManifest}: ${tppParsed.error.message}`);
const tppSource = join(assetsRoot, tppParsed.data.sourceFolder);
const tppFiles: readonly string[] = [...new Set([tppParsed.data.model, ...Object.values(tppParsed.data.clips)])];
for (const name of tppFiles) {
  if (!existsSync(join(tppSource, name))) fail(`missing character file ${join(tppSource, name)}`);
}

for (const required of [kongModel, kongLicense, ...kongClips.map((name) => join(kongSource, 'animations', name)), ...Object.values(kongMaps).map((name) => join(kongSource, 'source', name))]) {
  if (!existsSync(required)) fail(`missing Kong file ${required}`);
}
for (const required of [rifleModel, ...rifleMaps.map((name) => join(rifleSource, 'textures', name))]) {
  if (!existsSync(required)) fail(`missing rifle file ${required}`);
}

// Animal models: every file the glTF refers to must exist before anything is written.
interface AnimalCopy {
  readonly from: string;
  readonly to: string;
  readonly files: readonly string[];
}
const animalCopies: AnimalCopy[] = [];
if (existsSync(formsManifest)) {
  const formsParsed = z
    .object({ forms: z.record(z.string(), z.object({ asset: z.object({ folder: z.string().min(1), model: z.string().min(1) }).optional() }).passthrough()) })
    .passthrough()
    .safeParse(JSON.parse(readFileSync(formsManifest, 'utf8')));
  if (!formsParsed.success) fail(`invalid ${formsManifest}: ${formsParsed.error.message}`);
  for (const [formId, form] of Object.entries(formsParsed.data.forms)) {
    // Only glTF models list their files; an FBX form (Kong) is copied by its own block below.
    if (form.asset === undefined || !/\.(gltf|glb)$/i.test(form.asset.model)) continue;
    const from = join(assetsRoot, form.asset.folder);
    const modelPath = join(from, form.asset.model);
    if (!existsSync(modelPath)) fail(`missing model file ${modelPath} (form ${formId})`);
    const gltf = readGltfJson(modelPath) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
    const referenced = [...(gltf.buffers ?? []), ...(gltf.images ?? [])].flatMap((entry) => (entry.uri === undefined || entry.uri.startsWith('data:') ? [] : [decodeURIComponent(entry.uri)]));
    const files = [form.asset.model, 'license.txt', ...referenced];
    for (const file of files) {
      if (!existsSync(join(from, file))) fail(`missing file ${join(from, file)} (form ${formId})`);
    }
    animalCopies.push({ from, to: join(publicAssets, form.asset.folder), files });
  }
}

// Derive the collision data first, so that nothing is written when it fails.
const gltfBytes = readFileSync(join(terrainSource, 'scene.gltf'));
const sourceSha256 = sha256Hex(gltfBytes);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const document = await io.read(join(terrainSource, 'scene.gltf'));
// Thin the trees before the collision file is built, so the removed trunks stop blocking movement too.
const thinning = thinningParsed?.success === true ? thinTrees(document, thinningParsed.data) : undefined;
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
// With thinning, the model the client draws is the thinned document, written over the copied scene.gltf and scene.bin.
if (thinning !== undefined) await io.write(join(terrainTarget, 'scene.gltf'), document);
// The FBX refers to its textures by absolute paths on the author's machine; the client maps them to textures/<name>.
cpSync(fppModel, join(fppTarget, 'weapon.fbx'));
cpSync(fppLicense, join(fppTarget, 'license.txt'));
for (const name of readdirSync(fppTextures)) {
  if (name.toLowerCase().endsWith('.png')) cpSync(join(fppTextures, name), join(fppTarget, 'textures', name));
}
// The character folder is generated too, so it is replaced as a whole.
rmSync(tppTarget, { recursive: true, force: true });
mkdirSync(tppTarget, { recursive: true });
for (const name of tppFiles) cpSync(join(tppSource, name), join(tppTarget, name));
cpSync(tppManifest, join(tppTarget, 'manifest.json'));
cpSync(tppLicense, join(tppTarget, 'license.txt'));
rmSync(rifleTarget, { recursive: true, force: true });
mkdirSync(join(rifleTarget, 'textures'), { recursive: true });
cpSync(rifleModel, join(rifleTarget, 'rifle.fbx'));
for (const name of rifleMaps) cpSync(join(rifleSource, 'textures', name), join(rifleTarget, 'textures', name));
// Animal folders are generated too, so each is replaced as a whole.
for (const animal of animalCopies) {
  rmSync(animal.to, { recursive: true, force: true });
  for (const file of animal.files) {
    mkdirSync(dirname(join(animal.to, file)), { recursive: true });
    cpSync(join(animal.from, file), join(animal.to, file));
  }
}
rmSync(kongTarget, { recursive: true, force: true });
mkdirSync(join(kongTarget, 'textures'), { recursive: true });
cpSync(kongModel, join(kongTarget, 'Kong.fbx'));
for (const name of kongClips) cpSync(join(kongSource, 'animations', name), join(kongTarget, name));
cpSync(kongLicense, join(kongTarget, 'license.txt'));
for (const [target, source] of Object.entries(kongMaps)) cpSync(join(kongSource, 'source', source), join(kongTarget, 'textures', target));
// The panorama of the change of form.
rmSync(transformTarget, { recursive: true, force: true });
mkdirSync(transformTarget, { recursive: true });
cpSync(transformTexture, join(transformTarget, 'panorama.jpeg'));
// Sounds are generated like the weapon folder. Only files directly in assets/audio are copied, so a subfolder keeps unused files out of the game.
rmSync(audioTarget, { recursive: true, force: true });
mkdirSync(audioTarget, { recursive: true });
cpSync(join(audioSource, 'license.txt'), join(audioTarget, 'license.txt'));
const audioNames = readdirSync(audioSource).filter((name) => audioFile.test(name));
for (const name of audioNames) cpSync(join(audioSource, name), join(audioTarget, name));
cpSync(join(game2, 'config', 'spawn.json'), join(publicAssets, 'spawn.json'));
writeFileSync(join(terrainTarget, 'terrain.collision.json'), built.value.manifestText);
writeFileSync(join(terrainTarget, 'terrain.collision.bin'), built.value.binary);

// KTX2 textures, the shrunk plain copies and the transcoder. The terrain document is changed by this step, so nothing may use it afterwards.
const textureLines = await prepareTextures({
  config: textureConfigParsed.data,
  toolkit: createKtx2Toolkit(),
  io,
  terrainDocument: document,
  terrainTarget,
  animals: animalCopies.map((animal) => ({ folder: animal.to, model: animal.files[0] ?? '' })),
  treesFile: join(publicAssets, 'trees', 'trees.glb'),
  fppTarget,
  rifleTarget,
  kongTarget,
  panoramaTarget: transformTarget,
  basisTarget: join(publicAssets, 'basis'),
  clientPackageJson: join(game2, 'packages', 'client-web', 'package.json'),
});

const copiedSha256 = sha256Hex(readFileSync(join(terrainTarget, 'scene.gltf')));
if (thinning === undefined && copiedSha256 !== sourceSha256) fail('the copied scene.gltf does not match the source hash');

const m = built.value.manifest;
const r = (n: number): string => n.toFixed(2);
console.log(`Terrain copied to ${terrainTarget}`);
console.log(`First-person weapon copied to ${fppTarget}`);
console.log(`Third-person character (${tppFiles.length} files) copied to ${tppTarget}`);
console.log(`Rifle copied to ${rifleTarget}`);
console.log(`Kong copied to ${kongTarget}`);
console.log(`${animalCopies.length} animal model folder(s) copied to ${join(publicAssets, 'animals')}`);
console.log(`${audioNames.length} sound files copied to ${audioTarget}`);
for (const line of describeTextures(textureLines)) console.log(line);
console.log(`Collision: ${m.triangleCount} triangles, ${m.vertexCount} vertices, ${m.binary.byteLength} bytes`);
console.log(`Bounds: x ${r(m.bounds.min.x)}..${r(m.bounds.max.x)}, y ${r(m.bounds.min.y)}..${r(m.bounds.max.y)}, z ${r(m.bounds.min.z)}..${r(m.bounds.max.z)}`);
console.log(`Source scene.gltf sha256 ${sourceSha256}`);
if (thinning !== undefined) {
  console.log(`Trees: ${thinning.treesBefore - thinning.treesRemoved} of ${thinning.treesBefore} kept (${thinning.treesRemoved} removed with ${thinning.leafCardsRemoved} leaf cards, ${thinning.trianglesRemoved} triangles)`);
  console.log(`Thinned scene.gltf sha256 ${copiedSha256}`);
}
