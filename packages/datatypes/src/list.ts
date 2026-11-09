/**
 * Ordered-list datatype: a pure function over JSON, with no engine dependency.
 *
 * State is a plain object keyed by item ID, with keys in sorted order so equal lists
 * serialize identically. Each item is `{ pos, value }`, so a blame path such as
 * `$.<id>.value` stays stable when other items are inserted, moved or removed. List
 * order is the items sorted by `pos`, then by ID. Position keys come from
 * `positionBetween` seeded with the entry seq, so inserts from different log entries
 * into the same gap get distinct keys and every replica derives the same order.
 */

import { positionBetween } from "./position.js";
import { register, type JsonValue } from "./register.js";

export type ListItem = { readonly pos: string; readonly value: JsonValue };
export type ListValue = { readonly [id: string]: ListItem };

export type ListErrorCode = "INVALID_LIST_ID" | "LIST_ID_EXISTS" | "LIST_ID_NOT_FOUND";

export class ListError extends Error {
  readonly code: ListErrorCode;

  constructor(code: ListErrorCode, message: string) {
    super(message);
    this.name = "ListError";
    this.code = code;
  }
}

function checkId(id: unknown): asserts id is string {
  if (typeof id !== "string" || id.length === 0) {
    throw new ListError("INVALID_LIST_ID", "list item IDs must be non-empty strings");
  }
}

function byPosThenId([ia, a]: readonly [string, ListItem], [ib, b]: readonly [string, ListItem]): number {
  if (a.pos !== b.pos) return a.pos < b.pos ? -1 : 1;
  return ia < ib ? -1 : ia > ib ? 1 : 0;
}

function canonical(entries: Iterable<readonly [string, ListItem]>): ListValue {
  const sorted = [...entries].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  // fromEntries defines own properties, so an ID like "__proto__" stays data.
  return Object.fromEntries(sorted);
}

function ordered(current: ListValue): Array<readonly [string, ListItem]> {
  return Object.entries(current).sort(byPosThenId);
}

/** Item IDs in list order. */
export function listIds(current: ListValue | undefined): string[] {
  return ordered(current ?? {}).map(([id]) => id);
}

/** Item values in list order. */
export function listValues(current: ListValue | undefined): JsonValue[] {
  return ordered(current ?? {}).map(([, item]) => item.value);
}

/** Position key for a slot right after `afterId` (null for the list start). */
function slotAfter(items: ReadonlyArray<readonly [string, ListItem]>, afterId: string | null, seq: number | bigint): string {
  if (afterId === null) {
    return positionBetween(null, items[0]?.[1].pos ?? null, seq);
  }
  const at = items.findIndex(([id]) => id === afterId);
  if (at < 0) throw new ListError("LIST_ID_NOT_FOUND", `no list item with ID "${afterId}"`);
  return positionBetween((items[at] as readonly [string, ListItem])[1].pos, items[at + 1]?.[1].pos ?? null, seq);
}

/**
 * Inserts a new item `id` right after `afterId` (null for the start). `seq` is the
 * entry seq and keeps the new key unique per log entry. Inputs are not mutated.
 */
export function insertAfter(
  current: ListValue | undefined,
  afterId: string | null,
  id: string,
  value: JsonValue,
  seq: number | bigint,
): ListValue {
  checkId(id);
  if (afterId !== null) checkId(afterId);
  const base = current ?? {};
  if (Object.hasOwn(base, id)) throw new ListError("LIST_ID_EXISTS", `list item "${id}" already exists`);
  const checked = register.set(undefined, value);
  const pos = slotAfter(ordered(base), afterId, seq);
  return canonical([...Object.entries(base), [id, { pos, value: checked }]]);
}

/**
 * Moves existing item `id` right after `afterId` (null for the start), keeping its
 * value. The ID is unchanged, so paths under it stay valid. Moving an item after
 * itself leaves it in place.
 */
export function move(
  current: ListValue | undefined,
  id: string,
  afterId: string | null,
  seq: number | bigint,
): ListValue {
  checkId(id);
  if (afterId !== null) checkId(afterId);
  const base = current ?? {};
  const item = Object.hasOwn(base, id) ? (base[id] as ListItem) : undefined;
  if (item === undefined) throw new ListError("LIST_ID_NOT_FOUND", `no list item with ID "${id}"`);
  if (afterId === id) return canonical(Object.entries(base));
  const others = ordered(base).filter(([k]) => k !== id);
  const pos = slotAfter(others, afterId, seq);
  return canonical([...others, [id, { pos, value: item.value }]]);
}

/** Returns the list without item `id`. Removing an absent item is a no-op. */
export function remove(current: ListValue | undefined, id: string): ListValue {
  checkId(id);
  return canonical(Object.entries(current ?? {}).filter(([k]) => k !== id));
}

/** Normalizes a list to sorted-ID form, validating IDs, positions and values. */
export function normalizeList(current: ListValue = {}): ListValue {
  return canonical(
    Object.entries(current).map(([id, item]) => {
      checkId(id);
      return [id, { pos: item.pos, value: register.set(undefined, item.value) }] as const;
    }),
  );
}

export const list = {
  insertAfter,
  move,
  remove,
  ids: listIds,
  values: listValues,
  normalize: normalizeList,
} as const;
