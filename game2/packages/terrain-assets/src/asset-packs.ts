// Decides which prepared asset files go into which download pack. Pure: the file list and the glTF text are passed in.
import { z } from 'zod';

/** Layout of the pack list the client reads (`asset-packs.json`). A change of its fields bumps this. */
export const ASSET_PACKS_FORMAT_VERSION = 1;

export const assetPacksConfigSchema = z.strictObject({
  version: z.literal(1),
  /** Largest pack in bytes. Cloudflare Pages serves files of at most 25 MiB. */
  maxPackBytes: z.number().int().min(1),
  packs: z
    .array(
      z.strictObject({
        name: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
        /** False: the game needs this pack to start, and downloads it before. True: downloaded after the start, in the background. */
        background: z.boolean(),
        /** First-level folders of the prepared assets whose files go into this pack. */
        folders: z.array(z.string().min(1)),
        /** Single files directly in the assets folder. */
        files: z.array(z.string().min(1)),
      }),
    )
    .min(1),
});
export type AssetPacksConfig = z.infer<typeof assetPacksConfigSchema>;

export interface PackPlan {
  readonly name: string;
  readonly background: boolean;
  /** Paths relative to the assets folder, with `/`, sorted. */
  readonly files: readonly string[];
}

export interface AssetPackPlan {
  readonly packs: readonly PackPlan[];
  /** Files the game may still ask for one by one (fallback copies), left out of every pack. */
  readonly leftOut: readonly string[];
}

const MODEL = /\.(gltf|glb)$/i;
const IMAGE = /\.(png|jpe?g)$/i;
/** Files no loader reads at start: licences and notes, shown on demand. */
const NOT_LOADED = /\.(txt|md)$/i;

const dirOf = (path: string): string => {
  const slash = path.lastIndexOf('/');
  return slash < 0 ? '' : path.slice(0, slash + 1);
};

/** `a/b/../c.png` becomes `a/c.png`. */
function normalize(path: string): string {
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (part === '..') out.pop();
    else if (part !== '.' && part !== '') out.push(part);
  }
  return out.join('/');
}

/** `scene.ktx2.meshopt.gltf` gives `{ key: 'dir/scene.gltf', rank: 0 }`. A lower rank is the copy the client tries first. */
function modelVariant(path: string): { readonly key: string; readonly rank: number } {
  const dir = dirOf(path);
  const name = path.slice(dir.length);
  const ext = name.slice(name.lastIndexOf('.'));
  let stem = name.slice(0, -ext.length);
  const meshopt = stem.endsWith('.meshopt');
  if (meshopt) stem = stem.slice(0, -'.meshopt'.length);
  const ktx2 = stem.endsWith('.ktx2');
  if (ktx2) stem = stem.slice(0, -'.ktx2'.length);
  // The client tries KTX2 with meshopt, then KTX2 alone, then the plain file (see `gltfCandidatesOf` in client-web).
  const rank = ktx2 && meshopt ? 0 : ktx2 ? 1 : meshopt ? 3 : 2;
  return { key: `${dir}${stem}${ext}`, rank };
}

/** Files a glTF refers to (buffers and images), relative to the assets folder. A `.glb` refers to nothing outside. */
function referencesOf(path: string, readText: (path: string) => string): string[] {
  if (!path.toLowerCase().endsWith('.gltf')) return [];
  const json = JSON.parse(readText(path)) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
  return [...(json.buffers ?? []), ...(json.images ?? [])].flatMap((entry) =>
    entry.uri === undefined || entry.uri.startsWith('data:') ? [] : [normalize(dirOf(path) + decodeURIComponent(entry.uri))],
  );
}

/**
 * Puts each prepared file into the pack its folder belongs to, keeping only the copy the client loads first:
 * the KTX2 and meshopt glTF (with the buffers and pictures it names) instead of the plain ones, and a `.ktx2` instead of
 * the picture of the same name. Every left-out copy still exists on its own, so the client can fall back to it.
 */
export function planAssetPacks(config: AssetPacksConfig, files: readonly string[], readText: (path: string) => string): AssetPackPlan {
  const present = new Set(files);
  const best = new Map<string, { path: string; rank: number }>();
  for (const path of files) {
    if (!MODEL.test(path)) continue;
    const { key, rank } = modelVariant(path);
    const current = best.get(key);
    if (current === undefined || rank < current.rank) best.set(key, { path, rank });
  }
  const chosenModels = new Set([...best.values()].map((entry) => entry.path));
  const wanted = new Set<string>();
  const ownedByModels = new Set<string>();
  for (const path of files) {
    if (!MODEL.test(path)) continue;
    const refs = referencesOf(path, readText);
    for (const ref of refs) ownedByModels.add(ref);
    if (chosenModels.has(path)) for (const ref of refs) wanted.add(ref);
  }

  const keep = (path: string): boolean => {
    if (NOT_LOADED.test(path)) return false;
    if (MODEL.test(path)) return chosenModels.has(path);
    if (wanted.has(path)) return true;
    if (ownedByModels.has(path)) return false;
    // A loose picture with a compressed copy of the same name: the client asks for the `.ktx2` file.
    if (IMAGE.test(path) && present.has(path.replace(IMAGE, '.ktx2'))) return false;
    return true;
  };

  const packs = config.packs.map((pack) => ({ name: pack.name, background: pack.background, folders: new Set(pack.folders), files: new Set(pack.files), out: [] as string[] }));
  const leftOut: string[] = [];
  for (const path of [...files].sort()) {
    const folder = path.includes('/') ? path.slice(0, path.indexOf('/')) : undefined;
    const pack = packs.find((p) => (folder === undefined ? p.files.has(path) : p.folders.has(folder)));
    if (pack !== undefined && keep(path)) pack.out.push(path);
    else leftOut.push(path);
  }
  return { packs: packs.map((p) => ({ name: p.name, background: p.background, files: p.out })), leftOut };
}
