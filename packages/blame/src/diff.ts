/**
 * Path diffing of before/after state (R8.1).
 *
 * Paths are JSON-Pointer style strings: "" is the root, each segment is prefixed by "/",
 * and "~" and "/" inside a key are escaped as "~0" and "~1". Array elements use their
 * index. The diff reports the deepest paths whose values differ; a value that was added,
 * removed or changed type is reported at its own path rather than at its descendants.
 * Output is sorted by code unit so results are deterministic.
 */

const isRecord = (v: unknown): v is Readonly<Record<string, unknown>> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const escapeSegment = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

function walk(before: unknown, after: unknown, path: string, out: string[]): void {
  if (Array.isArray(before) && Array.isArray(after)) {
    const len = Math.max(before.length, after.length);
    for (let i = 0; i < len; i++) {
      const child = `${path}/${i}`;
      if (i >= before.length || i >= after.length) out.push(child);
      else walk(before[i], after[i], child, out);
    }
    return;
  }
  if (isRecord(before) && isRecord(after)) {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    for (const key of keys) {
      const child = `${path}/${escapeSegment(key)}`;
      const inBefore = Object.prototype.hasOwnProperty.call(before, key);
      const inAfter = Object.prototype.hasOwnProperty.call(after, key);
      if (inBefore && inAfter) walk(before[key], after[key], child, out);
      else out.push(child);
    }
    return;
  }
  // Primitives, null, or a change of container kind. Floats are not allowed in state,
  // so strict equality is sufficient.
  if (before !== after) out.push(path);
}

/** Returns the sorted, de-duplicated paths whose values differ between two states. */
export function diffPaths(before: unknown, after: unknown): string[] {
  const out: string[] = [];
  walk(before, after, "", out);
  return out.sort(compare);
}
