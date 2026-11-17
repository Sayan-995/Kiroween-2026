// Prints the rest-pose world position of every joint of a glTF, relative to the scene root.
// Usage: node scripts/inspect-rig.mjs <path to .gltf> [name filter]
import { readFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3 } from 'three';

const [file, filter] = process.argv.slice(2);
const gltf = JSON.parse(readFileSync(file, 'utf8'));

const local = (n) => {
  const m = new Matrix4();
  if (n.matrix) return m.fromArray(n.matrix);
  const t = new Vector3().fromArray(n.translation ?? [0, 0, 0]);
  const q = new Quaternion().fromArray(n.rotation ?? [0, 0, 0, 1]);
  const s = new Vector3().fromArray(n.scale ?? [1, 1, 1]);
  return m.compose(t, q, s);
};

const rows = [];
const walk = (i, parent) => {
  const n = gltf.nodes[i];
  const world = parent.clone().multiply(local(n));
  rows.push({ i, name: n.name, pos: new Vector3().setFromMatrixPosition(world) });
  for (const c of n.children ?? []) walk(c, world);
};
for (const r of gltf.scenes[gltf.scene ?? 0].nodes) walk(r, new Matrix4());

const joints = new Set(gltf.skins?.[0]?.joints ?? []);
for (const r of rows) {
  if (!joints.has(r.i)) continue;
  if (filter && !new RegExp(filter, 'i').test(r.name)) continue;
  const p = r.pos;
  console.log(`${String(r.i).padStart(3)} ${r.name.padEnd(28)} ${p.x.toFixed(1).padStart(8)} ${p.y.toFixed(1).padStart(8)} ${p.z.toFixed(1).padStart(8)}`);
}
