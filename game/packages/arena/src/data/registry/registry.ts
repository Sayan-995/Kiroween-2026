import { ASSET_ENTRIES } from './entries.js';
import type { AssetEntry, AssetRegistry } from './types.js';

/** Builds a read-only registry over the given entries (default: the shipped entries). */
export function createAssetRegistry(entries: readonly AssetEntry[] = ASSET_ENTRIES): AssetRegistry {
  const sorted = [...entries].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byId = new Map<string, AssetEntry>();
  for (const e of sorted) if (!byId.has(e.id)) byId.set(e.id, e);
  return {
    get: (id) => byId.get(id),
    list: () => sorted,
  };
}
