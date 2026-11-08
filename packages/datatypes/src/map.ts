/**
 * Map datatype: a pure function over JSON, with no engine dependency.
 *
 * State is a plain object keyed by entry ID, with keys in sorted order so equal
 * maps serialize identically. Each entry is addressed by its own key, so a blame
 * path such as `$.<id>` stays stable when other entries change. Values follow the
 * register rules (JSON, safe integers only).
 */

import { register, type JsonValue } from "./register.js";

export type MapValue = { readonly [id: string]: JsonValue };

export class MapError extends Error {
  readonly code = "INVALID_MAP_KEY";

  constructor(message: string) {
    super(message);
    this.name = "MapError";
  }
}

function checkKey(id: unknown): asserts id is string {
  if (typeof id !== "string" || id.length === 0) throw new MapError("map keys must be non-empty strings");
}

function canonical(entries: Iterable<readonly [string, JsonValue]>): MapValue {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  // fromEntries defines own properties, so a key like "__proto__" stays data.
  return Object.fromEntries(sorted);
}

/** Normalizes a map to sorted-key form, validating keys and values. */
export function normalizeMap(current: MapValue = {}): MapValue {
  return canonical(
    Object.entries(current).map(([id, value]) => {
      checkKey(id);
      return [id, register.set(undefined, value)] as const;
    }),
  );
}

/** Returns the map with entry `id` set to `value`. Inputs are not mutated. */
export function update(current: MapValue | undefined, id: string, value: JsonValue): MapValue {
  checkKey(id);
  const checked = register.set(undefined, value);
  const rest = Object.entries(current ?? {}).filter(([k]) => k !== id);
  return canonical([...rest, [id, checked]]);
}

/** Returns the map without entry `id`. Removing an absent entry is a no-op. */
export function remove(current: MapValue | undefined, id: string): MapValue {
  checkKey(id);
  return canonical(Object.entries(current ?? {}).filter(([k]) => k !== id));
}

export const map = { update, remove, normalize: normalizeMap } as const;
