// The texture step of `pnpm assets:prepare`: writes KTX2 files next to the plain copies of the textures and shrinks the plain copies.
// Nothing under <repo>/assets is touched; every output goes to the client's public folder.
import type { Document, NodeIO } from '@gltf-transform/core';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { compressGltfTextures, compressImage, gpuBytes, kindOfFileName } from '../src/texture-compression.ts';
import type { CompressGltfOptions, TextureCompressionConfig, TextureReport, TextureToolkit } from '../src/texture-compression.ts';

export interface TextureLine {
  readonly group: string;
  readonly report: TextureReport;
  /** Longest side the game drew this texture at before (it shrank some pictures itself after loading). */
  readonly gameShrankTo: number | undefined;
  /** False when the game made no mipmaps for this texture before. */
  readonly hadMipmaps: boolean;
}

export interface PrepareTexturesInput {
  readonly config: TextureCompressionConfig;
  readonly toolkit: TextureToolkit;
  readonly io: NodeIO;
  readonly terrainDocument: Document;
  readonly terrainTarget: string;
  /** Animal glTF files already copied to the public folder: folder and model file name. */
  readonly animals: readonly { readonly folder: string; readonly model: string }[];
  /** The tree file made by `pnpm assets:trees`; skipped when it does not exist yet. */
  readonly treesFile: string;
  readonly fppTarget: string;
  readonly rifleTarget: string;
  /** Kong's loose maps in `textures/`, shrunk to the animals' size. */
  readonly kongTarget: string;
  readonly panoramaTarget: string;
  readonly basisTarget: string;
  /** A file of the client package, used to find the `three` it installs (the transcoder files come from there). */
  readonly clientPackageJson: string;
}

const ktx2NameOf = (file: string): string => file.replace(/\.[A-Za-z0-9]+$/, '.ktx2');

/** The name of the KTX2 variant of a model: `scene.gltf` becomes `scene.ktx2.gltf`, `trees.glb` becomes `trees.ktx2.glb` (the client builds the same name). */
export const ktx2ModelName = (model: string): string => model.replace(/\.(gltf|glb)$/i, '.ktx2.$1');

async function writeKtx2Model(io: NodeIO, document: Document, folder: string, model: string, options: CompressGltfOptions, toolkit: TextureToolkit): Promise<TextureReport[]> {
  const reports = await compressGltfTextures(document, toolkit, options);
  const out = ktx2ModelName(model);
  // A .gltf gets its own binary file: writing re-lays out the buffers, so the plain model's `.bin` must not be replaced.
  if (/\.gltf$/i.test(out)) for (const buffer of document.getRoot().listBuffers()) buffer.setURI(out.replace(/\.gltf$/i, '.bin'));
  await io.write(join(folder, out), document);
  return reports;
}

/** Each loose picture of a folder becomes `<name>.ktx2` (flipped, as three.js flips plain pictures on load) and the plain copy is shrunk to the same size. */
async function compressFolder(folder: string, maxSize: number, uastcQuality: number, toolkit: TextureToolkit, isImage: (name: string) => boolean): Promise<TextureReport[]> {
  const reports: TextureReport[] = [];
  for (const name of readdirSync(folder).filter(isImage)) {
    const source = new Uint8Array(readFileSync(join(folder, name)));
    const done = await compressImage(name, source, toolkit, { kind: kindOfFileName(name), maxSize, flipY: true, uastcQuality });
    writeFileSync(join(folder, ktx2NameOf(name)), done.bytes);
    const plain = await toolkit.resize(source, maxSize, name.toLowerCase().endsWith('.png') ? 'png' : 'jpeg');
    writeFileSync(join(folder, name), plain.bytes);
    reports.push(done.report);
  }
  return reports;
}

/** Copies the Basis transcoder (JavaScript and WebAssembly) that the client's `three` ships, so the browser never fetches it from a CDN. */
function copyTranscoder(clientPackageJson: string, target: string): void {
  const require = createRequire(clientPackageJson);
  // `three` does not export its package.json; its main file is build/three.cjs, one folder below the package root.
  const basis = join(dirname(require.resolve('three')), '..', 'examples', 'jsm', 'libs', 'basis');
  mkdirSync(target, { recursive: true });
  for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm', 'README.md']) {
    if (!existsSync(join(basis, file))) throw new Error(`three does not ship ${join(basis, file)}`);
    cpSync(join(basis, file), join(target, file));
  }
}

/** Longest side the client shrank these plain pictures to after loading, before this step existed. */
const CLIENT_SHRANK: Readonly<Record<string, number>> = { 'Bark_baseColor.png': 2048, 'Bark2_baseColor.png': 2048, bark: 1024 };

export async function prepareTextures(input: PrepareTexturesInput): Promise<TextureLine[]> {
  const { config, toolkit } = input;
  const lines: TextureLine[] = [];
  const add = (group: string, reports: readonly TextureReport[], gameShrankTo?: number, hadMipmaps = true): void => {
    for (const report of reports) lines.push({ group, report, gameShrankTo: gameShrankTo ?? CLIENT_SHRANK[report.name], hadMipmaps });
  };
  const q = config.uastcQuality;

  copyTranscoder(input.clientPackageJson, input.basisTarget);

  add('terrain', await writeKtx2Model(input.io, input.terrainDocument, input.terrainTarget, 'scene.gltf', { maxSize: config.terrain.maxSize, keepAsImage: config.terrain.keepAsImage, uastcQuality: q }, toolkit));

  if (existsSync(input.treesFile)) {
    const trees = await input.io.read(input.treesFile);
    const name = input.treesFile.slice(Math.max(input.treesFile.lastIndexOf('/'), input.treesFile.lastIndexOf('\\')) + 1);
    add('trees', await writeKtx2Model(input.io, trees, dirname(input.treesFile), name, { maxSize: config.trees.maxSize, keepAsImage: config.trees.keepAsImage, uastcQuality: q }, toolkit));
  } else {
    console.warn(`No ${input.treesFile} yet (run "pnpm assets:trees"); the trees keep plain textures.`);
  }

  for (const animal of input.animals) {
    if (!/\.gltf$/i.test(animal.model)) continue;
    const document = await input.io.read(join(animal.folder, animal.model));
    add('animals', await writeKtx2Model(input.io, document, animal.folder, animal.model, { maxSize: config.animals.maxSize, keepAsImage: {}, uastcQuality: q }, toolkit));
  }

  const isPng = (name: string): boolean => /\.png$/i.test(name);
  add('first-person weapon', await compressFolder(join(input.fppTarget, 'textures'), config.firstPerson.maxSize, q, toolkit, isPng));
  // The game drew the rifle's maps through a canvas at 1024 pixels before.
  add('rifle', await compressFolder(join(input.rifleTarget, 'textures'), config.rifle.maxSize, q, toolkit, isPng), 1024);
  add('kong', await compressFolder(join(input.kongTarget, 'textures'), config.animals.maxSize, q, toolkit, (name) => /\.(png|jpe?g)$/i.test(name)));
  // The panorama was uploaded at full size without mipmaps before.
  add('panorama', await compressFolder(input.panoramaTarget, config.panorama.maxSize, q, toolkit, (name) => /\.jpe?g$/i.test(name)), undefined, false);
  return lines;
}

const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(2);

/** A table of file sizes and GPU memory before and after, and the totals. GPU memory is computed from the sizes, not measured. */
export function describeTextures(lines: readonly TextureLine[]): string[] {
  const out: string[] = ['texture                                   file MB before -> after   GPU MB before (size) -> after (size), computed'];
  let fileBefore = 0;
  let fileAfter = 0;
  let gpuBefore = 0;
  let gpuAfter = 0;
  for (const { group, report, gameShrankTo, hadMipmaps } of lines) {
    const cap = gameShrankTo ?? Number.POSITIVE_INFINITY;
    const scale = Math.min(1, cap / Math.max(1, report.sourceWidth, report.sourceHeight));
    const drawnW = Math.max(1, Math.round(report.sourceWidth * scale));
    const drawnH = Math.max(1, Math.round(report.sourceHeight * scale));
    const beforeGpu = gpuBytes(drawnW, drawnH, 'rgba8', hadMipmaps);
    const afterGpu = gpuBytes(report.outputWidth, report.outputHeight, report.outcome === 'ktx2' ? 'block16' : 'rgba8');
    fileBefore += report.sourceBytes;
    fileAfter += report.outputBytes;
    gpuBefore += beforeGpu;
    gpuAfter += afterGpu;
    out.push(
      `${`${group}/${report.name}`.padEnd(42)} ${mb(report.sourceBytes).padStart(7)} -> ${mb(report.outputBytes).padStart(6)}   ${mb(beforeGpu).padStart(7)} (${drawnW}x${drawnH}) -> ${mb(afterGpu).padStart(6)} (${report.outputWidth}x${report.outputHeight} ${report.outcome})`,
    );
  }
  out.push(`TOTAL files ${mb(fileBefore)} -> ${mb(fileAfter)} MB; GPU texture memory ${mb(gpuBefore)} -> ${mb(gpuAfter)} MB (computed: RGBA8 before, 4x4 block format after when compressed, mipmaps included where made)`);
  return out;
}
