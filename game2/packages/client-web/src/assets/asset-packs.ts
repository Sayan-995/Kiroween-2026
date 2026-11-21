import { unzipSync } from 'fflate';

/**
 * The prepared assets come in a few download packs (see config/asset-packs.json and `pnpm assets:packs`), so a pack is
 * one request instead of dozens. Once a pack is unpacked, `resolve` turns the URL of any file in it into an in-memory
 * copy; every other URL, and every URL before its pack has arrived, is returned unchanged and loads from the server.
 */
export interface AssetPackInfo {
  readonly name: string;
  /** False: the game needs it to start. True: it is downloaded after the start. */
  readonly background: boolean;
  /** Size of the pack file. */
  readonly bytes: number;
}

export interface AssetPacks {
  /** The packs, in the order of the pack list. */
  readonly packs: readonly AssetPackInfo[];
  /** Downloads and unpacks one pack. `onBytes` is told each piece that arrives. Rejects when the download fails. */
  load(name: string, onBytes?: (bytes: number) => void): Promise<void>;
  /** The in-memory copy of `url` when an unpacked pack holds it, otherwise `url` itself. */
  resolve(url: string): string;
}

/** Layout of `asset-packs.json`; matches `ASSET_PACKS_FORMAT_VERSION` in terrain-assets. */
const FORMAT_VERSION = 1;

interface PackEntry extends AssetPackInfo {
  readonly url: string;
}

export interface AssetPacksDeps {
  readonly fetch: typeof fetch;
  /** The page address; pack and file URLs are read relative to it, and only its own files are replaced. */
  readonly pageUrl: string;
  readonly createObjectUrl: (blob: Blob) => string;
}

const TYPES: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  ktx2: 'image/ktx2',
  json: 'application/json',
  gltf: 'model/gltf+json',
  glb: 'model/gltf-binary',
  js: 'text/javascript',
  wasm: 'application/wasm',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
};

function parsePackList(value: unknown): { base: string; packs: PackEntry[] } | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const list = value as { version?: unknown; base?: unknown; packs?: unknown };
  if (list.version !== FORMAT_VERSION || typeof list.base !== 'string' || !Array.isArray(list.packs)) return undefined;
  const packs: PackEntry[] = [];
  for (const raw of list.packs as unknown[]) {
    const pack = raw as { name?: unknown; url?: unknown; bytes?: unknown; background?: unknown };
    if (typeof pack.name !== 'string' || typeof pack.url !== 'string' || typeof pack.bytes !== 'number' || pack.bytes <= 0) return undefined;
    if (pack.background !== undefined && typeof pack.background !== 'boolean') return undefined;
    packs.push({ name: pack.name, url: pack.url, bytes: pack.bytes, background: pack.background === true });
  }
  return { base: list.base, packs };
}

async function readWithProgress(response: Response, onBytes?: (bytes: number) => void): Promise<Uint8Array> {
  const reader = response.body?.getReader();
  if (reader === undefined) return new Uint8Array(await response.arrayBuffer());
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onBytes?.(value.byteLength);
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/**
 * Reads the pack list at `listUrl`. Undefined when there is none (the assets were prepared without packs) or it cannot be
 * read; the game then loads every file on its own, as before.
 */
export async function openAssetPacks(listUrl: string, deps: AssetPacksDeps): Promise<AssetPacks | undefined> {
  let list: ReturnType<typeof parsePackList>;
  try {
    const response = await deps.fetch(listUrl, { cache: 'no-cache' });
    if (!response.ok) return undefined;
    list = parsePackList(await response.json());
  } catch {
    return undefined;
  }
  if (list === undefined) return undefined;
  const { base, packs } = list;
  const page = new URL(deps.pageUrl);
  const copies = new Map<string, string>();
  const loads = new Map<string, Promise<void>>();

  const unpack = async (pack: PackEntry, onBytes?: (bytes: number) => void): Promise<void> => {
    const response = await deps.fetch(new URL(pack.url, page).href);
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${pack.url}`);
    const files = unzipSync(await readWithProgress(response, onBytes));
    for (const [name, bytes] of Object.entries(files)) {
      const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
      const type = TYPES[ext];
      copies.set(new URL(base + name, page).pathname, deps.createObjectUrl(new Blob([bytes as Uint8Array<ArrayBuffer>], type === undefined ? {} : { type })));
    }
  };

  return {
    packs: packs.map((pack) => ({ name: pack.name, background: pack.background, bytes: pack.bytes })),
    load(name, onBytes) {
      const known = loads.get(name);
      if (known !== undefined) return known;
      const pack = packs.find((p) => p.name === name);
      const started = pack === undefined ? Promise.reject(new Error(`No pack named ${name}`)) : unpack(pack, onBytes);
      loads.set(name, started);
      return started;
    },
    resolve(url) {
      let parsed: URL;
      try {
        parsed = new URL(url, page);
      } catch {
        return url;
      }
      if (parsed.protocol !== page.protocol || parsed.host !== page.host) return url;
      let path: string;
      try {
        path = new URL(decodeURIComponent(parsed.pathname), page).pathname;
      } catch {
        return url;
      }
      return copies.get(path) ?? copies.get(parsed.pathname) ?? url;
    },
  };
}
