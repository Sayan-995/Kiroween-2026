// The mesh step of `pnpm assets:prepare`: writes a meshopt-compressed copy (`<name>.meshopt.gltf` / `.glb`) next to each glTF model
// the client draws, reads it back through the decoder and checks it against its source. A copy that fails the check is deleted,
// so the client loads the uncompressed file. It also runs on its own: `pnpm assets:meshes` (seconds, after one full prepare).
// Only files in the client's public folder are read and written. The collision file is never touched: it is built from the source model.
import type { Document, NodeIO } from '@gltf-transform/core';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkCompressedMeshes, compressMeshes, countMeshes, dropEmptyPrimitives, meshoptModelName } from '../src/mesh-compression.ts';
import type { MeshCheckProblem, MeshCodec, MeshCounts } from '../src/mesh-compression.ts';
import { ktx2ModelName } from './prepare-textures.ts';

export interface MeshReport {
  readonly source: string;
  readonly output: string;
  readonly keepOrder: boolean;
  /** False when the attributes kept their exact values (see `CompressMeshResult.quantized`). */
  readonly quantized: boolean;
  /** Primitives without vertices that were left out of the copy. */
  readonly emptyRemoved: number;
  /** Bytes of the model file and its .bin (textures are not counted; they are the same files for both). */
  readonly sourceBytes: number;
  readonly outputBytes: number;
  readonly before: MeshCounts;
  readonly after: MeshCounts;
  readonly problems: readonly MeshCheckProblem[];
}

/** Bytes of a model: a .glb is one file, a .gltf is the JSON and its external buffers. */
function modelBytes(file: string, document: Document): number {
  if (!/\.gltf$/i.test(file)) return statSync(file).size;
  let total = statSync(file).size;
  for (const buffer of document.getRoot().listBuffers()) {
    const uri = buffer.getURI();
    if (uri !== '' && !uri.startsWith('data:')) total += statSync(join(dirname(file), decodeURIComponent(uri))).size;
  }
  return total;
}

/** A model to compress, and whether its vertex and triangle order must stay as it is. */
export interface MeshJob {
  readonly file: string;
  readonly keepOrder: boolean;
}

/** Compresses one model next to itself and checks the copy. */
export async function compressModel(io: NodeIO, codec: MeshCodec, job: MeshJob): Promise<MeshReport> {
  const { file } = job;
  const options = { keepOrder: job.keepOrder, quantize: true };
  const outName = meshoptModelName(basename(file));
  const output = join(dirname(file), outName);
  const source = await io.read(file);
  const sourceBytes = modelBytes(file, source);
  const before = countMeshes(source);
  const document = await io.read(file);
  const { emptyRemoved, quantized } = await compressMeshes(document, codec, options);
  // A .gltf gets its own binary file, so the source's .bin is never replaced.
  if (/\.gltf$/i.test(outName)) for (const buffer of document.getRoot().listBuffers()) buffer.setURI(outName.replace(/\.gltf$/i, '.bin'));
  await io.write(output, document);
  const readBack = await io.read(output);
  // The copy has no empty primitives, so they are taken out of the source before comparing.
  dropEmptyPrimitives(source);
  const problems = checkCompressedMeshes(source, readBack, options);
  const report: MeshReport = { source: file, output, keepOrder: job.keepOrder, quantized, emptyRemoved, sourceBytes, outputBytes: modelBytes(output, readBack), before, after: countMeshes(readBack), problems };
  if (problems.length > 0) {
    rmSync(output, { force: true });
    if (/\.gltf$/i.test(output)) rmSync(output.replace(/\.gltf$/i, '.bin'), { force: true });
  }
  return report;
}

/** The plain model and its KTX2 copy, where they exist. */
export function modelVariants(file: string): string[] {
  return [file, join(dirname(file), ktx2ModelName(basename(file)))].filter((path) => existsSync(path));
}

/** Compresses every model of `jobs`. The `io` must have the meshopt encoder and decoder registered (see `createMeshIo`). */
export async function prepareMeshes(io: NodeIO, codec: MeshCodec, jobs: readonly MeshJob[]): Promise<MeshReport[]> {
  const reports: MeshReport[] = [];
  for (const job of jobs) reports.push(await compressModel(io, codec, job));
  return reports;
}

const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(2);
const shared = (counts: MeshCounts): string =>
  Object.entries(counts.sharedMaterials)
    .map(([name, n]) => `${name} x${n}`)
    .join(', ') || 'none';

export function describeMeshes(reports: readonly MeshReport[], root: string): string[] {
  const lines: string[] = ['model (O = order kept, X = values exact)       MB before -> after   primitives   triangles   vertices before -> after   materials on more than one primitive'];
  let before = 0;
  let after = 0;
  for (const r of reports) {
    const name = r.source.startsWith(root) ? r.source.slice(root.length + 1).replace(/\\/g, '/') : r.source;
    lines.push(
      `${`${name}${r.keepOrder ? ' O' : ''}${r.quantized ? '' : ' X'}`.padEnd(45)} ${mb(r.sourceBytes).padStart(6)} -> ${mb(r.outputBytes).padStart(5)}   ${String(r.before.primitives).padStart(3)} -> ${String(r.after.primitives).padEnd(3)}   ${String(r.after.triangles).padStart(8)}   ${String(r.before.vertices).padStart(7)} -> ${String(r.after.vertices).padEnd(7)}   ${shared(r.before)}`,
    );
    if (r.emptyRemoved > 0) lines.push(`  ${r.emptyRemoved} primitive(s) without vertices left out (nothing to draw)`);
    if (r.problems.length > 0) {
      lines.push(`  CHECK FAILED, copy deleted (the client loads the uncompressed file): ${r.problems.length} problem(s)`);
      for (const p of r.problems.slice(0, 10)) lines.push(`    ${p.mesh}: ${p.message}`);
    } else {
      before += r.sourceBytes;
      after += r.outputBytes;
    }
  }
  lines.push(`meshopt copies total ${mb(before)} -> ${mb(after)} MB (checked by reading each copy back through the decoder)`);
  return lines;
}

/**
 * The glTF models the client draws, under the public assets folder, with their KTX2 copies: the terrain (order kept, see
 * `CompressMeshOptions.keepOrder`), the trees, the water slab and the animal forms. The FBX models (characters, weapon, rifle) are not glTF and are left as they are.
 */
export function drawnModels(publicAssets: string, animals: readonly { readonly folder: string; readonly model: string }[]): MeshJob[] {
  const terrain = modelVariants(join(publicAssets, 'terrain', 'scene.gltf')).map((file) => ({ file, keepOrder: true }));
  const others = [join(publicAssets, 'trees', 'trees.glb'), join(publicAssets, 'water', 'water.glb'), ...animals.filter((a) => /\.(gltf|glb)$/i.test(a.model)).map((a) => join(publicAssets, a.folder, a.model))]
    .flatMap(modelVariants)
    .map((file) => ({ file, keepOrder: false }));
  return [...terrain, ...others];
}

/** Animal model folders named in config/forms.json. */
export function animalModels(formsManifest: string): { folder: string; model: string }[] {
  if (!existsSync(formsManifest)) return [];
  const parsed = JSON.parse(readFileSync(formsManifest, 'utf8')) as { forms?: Record<string, { asset?: { folder?: unknown; model?: unknown } }> };
  return Object.values(parsed.forms ?? {}).flatMap((form) => (typeof form.asset?.folder === 'string' && typeof form.asset.model === 'string' ? [{ folder: form.asset.folder, model: form.asset.model }] : []));
}

/** A reader and writer that knows every extension and can encode and decode meshopt buffers. */
export async function createMeshIo(codec: MeshCodec): Promise<NodeIO> {
  const { NodeIO } = await import('@gltf-transform/core');
  const { ALL_EXTENSIONS } = await import('@gltf-transform/extensions');
  await codec.ready();
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': codec.encoder, 'meshopt.decoder': codec.decoder });
}

// Standalone run.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const game2 = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const publicAssets = join(game2, 'packages', 'client-web', 'public', 'assets');
  const { createMeshoptCodec } = await import('../src/meshopt-codec.ts');
  if (!existsSync(join(publicAssets, 'terrain', 'scene.gltf'))) {
    console.error(`prepare-meshes failed: ${join(publicAssets, 'terrain', 'scene.gltf')} is missing (run "pnpm assets:prepare" once first)`);
    process.exit(1);
  }
  const codec = createMeshoptCodec();
  const io = await createMeshIo(codec);
  const reports = await prepareMeshes(io, codec, drawnModels(publicAssets, animalModels(join(game2, 'config', 'forms.json'))));
  for (const line of describeMeshes(reports, publicAssets)) console.log(line);
  if (reports.some((r) => r.problems.length > 0)) process.exit(1);
}
