import type { BufferGeometry } from 'three';

/**
 * Labels every vertex with the id of the connected piece of mesh it belongs to.
 * Two vertices share a label when a chain of triangles joins them. The label is one vertex index of that piece.
 */
export function labelVertices(geometry: BufferGeometry): Int32Array {
  const count = geometry.getAttribute('position').count;
  const index = geometry.getIndex();
  const parent = new Int32Array(count);
  for (let i = 0; i < count; i += 1) parent[i] = i;
  const find = (v: number): number => {
    let root = v;
    while ((parent[root] ?? root) !== root) root = parent[root] ?? root;
    let walk = v;
    while ((parent[walk] ?? walk) !== root) {
      const next = parent[walk] ?? root;
      parent[walk] = root;
      walk = next;
    }
    return root;
  };
  if (index !== null) {
    for (let i = 0; i + 2 < index.count; i += 3) {
      const a = find(index.getX(i));
      const b = find(index.getX(i + 1));
      const c = find(index.getX(i + 2));
      if (b !== a) parent[b] = a;
      if (c !== a) parent[c] = a;
    }
  }
  const labels = new Int32Array(count);
  for (let i = 0; i < count; i += 1) labels[i] = find(i);
  return labels;
}
