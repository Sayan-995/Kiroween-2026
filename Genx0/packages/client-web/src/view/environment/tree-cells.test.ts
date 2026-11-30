import { describe, expect, it } from 'vitest';
import { Frustum, Matrix4, PerspectiveCamera, Sphere, Vector3 } from 'three';
import { CELL_MIXED, CELL_SKIP, bandOf, blendBands, boxAgainstShadow, boxAgainstView, buildCellIndex, classifyCell, gather, sameView, sphereInShadow } from './tree-cells.js';
import type { BandBlend, CellLimits, ShadowBox, ViewPose } from './tree-cells.js';

/** A seeded list of items on a 400 m square, for the checks that compare cells with one-by-one tests. */
function scatter(count: number, shapeCount: number): { centres: Float32Array; radii: Float32Array; shapes: Int16Array } {
  let s = 12345;
  const next = (): number => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const centres = new Float32Array(count * 3);
  const radii = new Float32Array(count);
  const shapes = new Int16Array(count);
  for (let i = 0; i < count; i += 1) {
    centres[i * 3] = (next() - 0.5) * 400;
    centres[i * 3 + 1] = next() * 20;
    centres[i * 3 + 2] = (next() - 0.5) * 400;
    radii[i] = 4 + next() * 8;
    shapes[i] = i % 11 === 0 ? -1 : Math.floor(next() * shapeCount);
  }
  return { centres, radii, shapes };
}

function viewFrom(x: number, z: number, yaw: number): Frustum {
  const camera = new PerspectiveCamera(70, 16 / 9, 0.05, 2500);
  camera.position.set(x, 2, z);
  camera.rotation.set(0, yaw, 0);
  camera.updateMatrixWorld();
  return new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}

describe('buildCellIndex', () => {
  it('puts every item in exactly one run, grouped by cell and shape, and leaves out items with shape -1', () => {
    const { centres, radii, shapes } = scatter(500, 3);
    const index = buildCellIndex({ centres, radii, shapes, shapeCount: 3, cellSize: 32 });
    const wanted = [...shapes].filter((s) => s >= 0).length;
    expect(index.order.length).toBe(wanted);
    expect(new Set(index.order).size).toBe(wanted);
    expect(index.starts[index.cellCount * 3]).toBe(wanted);
    for (let c = 0; c < index.cellCount; c += 1) {
      for (let s = 0; s < 3; s += 1) {
        for (let k = index.starts[c * 3 + s] ?? 0; k < (index.starts[c * 3 + s + 1] ?? 0); k += 1) {
          const item = index.order[k] ?? 0;
          expect(shapes[item]).toBe(s);
          const x = centres[item * 3] ?? 0;
          expect(x).toBeGreaterThanOrEqual(index.centreBox[c * 4] ?? 0);
          expect(x).toBeLessThanOrEqual(index.centreBox[c * 4 + 1] ?? 0);
        }
      }
    }
  });

  it('gathers data in cell order', () => {
    const order = Uint32Array.from([2, 0, 1]);
    expect([...gather(Float32Array.from([10, 11, 20, 21, 30, 31]), order, 2)]).toEqual([30, 31, 10, 11, 20, 21]);
  });
});

describe('bandOf', () => {
  it('uses the lower band below a limit, the last band up to and including its limit, and -1 beyond', () => {
    const bands = [25, 100, 400];
    expect([0, 24.9, 25, 99, 100, 400, 400.1].map((d) => bandOf(bands, d))).toEqual([0, 0, 1, 1, 2, 2, -1]);
  });
});

describe('boxAgainstView', () => {
  it('tells a box in front, a box behind, and a box across the edge', () => {
    const view = viewFrom(0, 0, 0); // looks along -z
    const box = (x: number, z: number, h: number): Float32Array => Float32Array.from([x - h, 0, z - h, x + h, 5, z + h]);
    expect(boxAgainstView(view, box(0, -50, 1), 0)).toBe('inside');
    expect(boxAgainstView(view, box(0, 50, 1), 0)).toBe('outside');
    expect(boxAgainstView(view, box(0, -50, 400), 0)).toBe('partly');
  });
});

describe('classifyCell', () => {
  const limits: CellLimits = { bands: [25 * 25, 60 * 60, 240 * 240], keep2: 50 * 50 };

  it('agrees with testing every item on its own, for cells that are decided as a whole', () => {
    const { centres, radii, shapes } = scatter(2000, 3);
    const index = buildCellIndex({ centres, radii, shapes, shapeCount: 3, cellSize: 32 });
    let whole = 0;
    let skipped = 0;
    for (const [x, z, yaw] of [[0, 0, 0], [60, -40, 1.2], [-150, 90, 3.5], [10, 10, -2]] as const) {
      const view = viewFrom(x, z, yaw);
      for (let c = 0; c < index.cellCount; c += 1) {
        const verdict = classifyCell(index, c, x, z, view, limits);
        const first = index.starts[c * 3] ?? 0;
        const last = index.starts[c * 3 + 3] ?? 0;
        for (let k = first; k < last; k += 1) {
          const i = index.order[k] ?? 0;
          const dx = (centres[i * 3] ?? 0) - x;
          const dz = (centres[i * 3 + 2] ?? 0) - z;
          const d2 = dx * dx + dz * dz;
          const drawn = d2 <= 240 * 240 && (d2 <= limits.keep2 || view.intersectsSphere(new Sphere(new Vector3(centres[i * 3], centres[i * 3 + 1], centres[i * 3 + 2]), radii[i] ?? 1)));
          if (verdict === CELL_SKIP) expect(drawn).toBe(false);
          else if (verdict !== CELL_MIXED) {
            expect(drawn).toBe(true);
            expect(bandOf(limits.bands, d2)).toBe(verdict);
          }
        }
        if (verdict === CELL_SKIP) skipped += 1;
        else if (verdict !== CELL_MIXED) whole += 1;
      }
    }
    expect(whole).toBeGreaterThan(0);
    expect(skipped).toBeGreaterThan(0);
  });

  it('skips a cell that is behind the camera and out of keep range, and keeps one that is behind but close', () => {
    const view = viewFrom(0, 0, 0);
    const at = (z: number): ReturnType<typeof buildCellIndex> =>
      buildCellIndex({ centres: Float32Array.from([0, 5, z]), radii: Float32Array.from([2]), shapes: Int16Array.from([0]), shapeCount: 1, cellSize: 32 });
    expect(classifyCell(at(100), 0, 0, 0, view, limits)).toBe(CELL_SKIP);
    expect(classifyCell(at(30), 0, 0, 0, view, limits)).toBe(1);
  });

  it('gives a mixed verdict for a cell that straddles a band edge', () => {
    const view = viewFrom(0, 0, 0);
    const index = buildCellIndex({ centres: Float32Array.from([0, 5, -20, 0, 5, -30]), radii: Float32Array.from([1, 1]), shapes: Int16Array.from([0, 0]), shapeCount: 1, cellSize: 64 });
    expect(classifyCell(index, 0, 0, 0, view, limits)).toBe(CELL_MIXED);
  });
});

describe('sameView', () => {
  const base: ViewPose = { x: 0, y: 2, z: 0, dx: 0, dy: 0, dz: -1, lens: 1 };
  const cos = Math.cos(Math.PI / 180);

  it('is false with no earlier view, after a move of a metre, after a turn of two degrees, or after a lens change', () => {
    expect(sameView(undefined, base, 1, cos)).toBe(false);
    expect(sameView(base, { ...base, x: 1 }, 1, cos)).toBe(false);
    const t = (2 * Math.PI) / 180;
    expect(sameView(base, { ...base, dx: Math.sin(t), dz: -Math.cos(t) }, 1, cos)).toBe(false);
    expect(sameView(base, { ...base, lens: 2 }, 1, cos)).toBe(false);
  });

  it('is true for a small move and a small turn', () => {
    const t = (0.5 * Math.PI) / 180;
    expect(sameView(base, { ...base, x: 0.4, dx: Math.sin(t), dz: -Math.cos(t) }, 1, cos)).toBe(true);
  });
});

describe('blendBands', () => {
  const bands = [25 * 25, 60 * 60, 240 * 240];
  const blend = (distance: number): BandBlend => blendBands(bands, 2, distance, { band: 0, next: -1, keep: 1 });

  it('gives one band away from the edges and no second band at the outer edge', () => {
    expect(blend(10)).toEqual({ band: 0, next: -1, keep: 1 });
    expect(blend(40)).toEqual({ band: 1, next: -1, keep: 1 });
    expect(blend(238)).toEqual({ band: 2, next: -1, keep: 1 });
    expect(blend(241).band).toBe(-1);
  });

  it('blends two neighbouring bands within 2 m of an inner edge, with keep falling from 1 to 0 across the zone', () => {
    expect(blend(23.5)).toEqual({ band: 0, next: 1, keep: 0.875 });
    expect(blend(25)).toEqual({ band: 0, next: 1, keep: 0.5 });
    expect(blend(26.5)).toEqual({ band: 0, next: 1, keep: 0.125 });
    const above = blend(61);
    expect(above.band).toBe(1);
    expect(above.next).toBe(2);
    expect(above.keep).toBeCloseTo(0.25, 6);
    expect(blend(62.5).next).toBe(-1);
  });

  it('is continuous: the share of the nearer level never rises with distance across an edge', () => {
    let last = 1;
    for (let d = 56; d < 64; d += 0.05) {
      const b = blend(d);
      const nearer = b.next < 0 ? (b.band <= 1 ? 1 : 0) : b.keep;
      expect(nearer).toBeLessThanOrEqual(last + 1e-9);
      last = nearer;
    }
    expect(last).toBe(0);
  });
});
describe('classifyCell with a fade zone', () => {
  const limits: CellLimits = { bands: [25 * 25, 60 * 60, 240 * 240], keep2: 50 * 50, fadeHalf: 2 };

  it('only gives a whole-cell band to cells that stay clear of every fade zone, and agrees with per-item blends', () => {
    const { centres, radii, shapes } = scatter(2000, 3);
    const index = buildCellIndex({ centres, radii, shapes, shapeCount: 3, cellSize: 32 });
    const out: BandBlend = { band: 0, next: -1, keep: 1 };
    let whole = 0;
    for (const [x, z, yaw] of [[0, 0, 0], [60, -40, 1.2], [-150, 90, 3.5], [10, 10, -2]] as const) {
      const view = viewFrom(x, z, yaw);
      for (let c = 0; c < index.cellCount; c += 1) {
        const verdict = classifyCell(index, c, x, z, view, limits);
        if (verdict < 0) continue;
        whole += 1;
        for (let k = index.starts[c * 3] ?? 0; k < (index.starts[c * 3 + 3] ?? 0); k += 1) {
          const i = index.order[k] ?? 0;
          const d = Math.hypot((centres[i * 3] ?? 0) - x, (centres[i * 3 + 2] ?? 0) - z);
          blendBands(limits.bands, 2, d, out);
          expect(out.band).toBe(verdict);
          expect(out.next).toBe(-1);
        }
      }
    }
    expect(whole).toBeGreaterThan(0);
  });
});

/** A shadow area like the sun's: a square on a plane tilted from the vertical, 80 m to each side, centred on a point. */
function shadowAt(x: number, z: number, half = 80): ShadowBox {
  const light = new Vector3(0.55, 0.72, 0.42).normalize();
  const right = new Vector3(0, 1, 0).cross(light).normalize();
  const up = light.clone().cross(right).normalize();
  return { cx: x, cy: 5, cz: z, rx: right.x, ry: right.y, rz: right.z, ux: up.x, uy: up.y, uz: up.z, half };
}

describe('shadow area tests', () => {
  it('give a cell verdict that holds for every item in it', () => {
    const { centres, radii, shapes } = scatter(2000, 3);
    const index = buildCellIndex({ centres, radii, shapes, shapeCount: 3, cellSize: 32 });
    const counts = { inside: 0, outside: 0, partly: 0 };
    for (const [x, z] of [[0, 0], [90, -60], [-150, 100]] as const) {
      const shadow = shadowAt(x, z);
      for (let c = 0; c < index.cellCount; c += 1) {
        const verdict = boxAgainstShadow(shadow, index.sphereBox, c * 6);
        counts[verdict] += 1;
        for (let k = index.starts[c * 3] ?? 0; k < (index.starts[c * 3 + 3] ?? 0); k += 1) {
          const i = index.order[k] ?? 0;
          const touches = sphereInShadow(shadow, centres[i * 3] ?? 0, centres[i * 3 + 1] ?? 0, centres[i * 3 + 2] ?? 0, radii[i] ?? 0);
          if (verdict === 'outside') expect(touches).toBe(false);
          if (verdict === 'inside') expect(touches).toBe(true);
        }
      }
    }
    expect(counts.inside).toBeGreaterThan(0);
    expect(counts.outside).toBeGreaterThan(0);
    expect(counts.partly).toBeGreaterThan(0);
  });

  it('count a tree far along the light direction as inside, since its shadow can still land in the map', () => {
    const shadow = shadowAt(0, 0, 10);
    const light = new Vector3(0.55, 0.72, 0.42).normalize();
    expect(sphereInShadow(shadow, light.x * 150, 5 + light.y * 150, light.z * 150, 1)).toBe(true);
    expect(sphereInShadow(shadow, 30, 5, 30, 1)).toBe(false);
  });
});

describe('classifyCell with a shadow area', () => {
  const limits: CellLimits = { bands: [25 * 25, 60 * 60, 240 * 240], keep2: 50 * 50, fadeHalf: 2 };

  it('agrees with testing every item on its own, and keeps near trees outside the view only when they touch the area', () => {
    const { centres, radii, shapes } = scatter(2000, 3);
    const index = buildCellIndex({ centres, radii, shapes, shapeCount: 3, cellSize: 32 });
    let whole = 0;
    let skipped = 0;
    let droppedNear = 0;
    for (const [x, z, yaw, area] of [[0, 0, 0, 30], [60, -40, 1.2, 80], [-150, 90, 3.5, 20], [10, 10, -2, 45]] as const) {
      const view = viewFrom(x, z, yaw);
      const shadow = shadowAt(x + 15, z - 10, area);
      for (let c = 0; c < index.cellCount; c += 1) {
        const verdict = classifyCell(index, c, x, z, view, limits, shadow);
        for (let k = index.starts[c * 3] ?? 0; k < (index.starts[c * 3 + 3] ?? 0); k += 1) {
          const i = index.order[k] ?? 0;
          const cx = centres[i * 3] ?? 0;
          const cy = centres[i * 3 + 1] ?? 0;
          const cz = centres[i * 3 + 2] ?? 0;
          const d2 = (cx - x) ** 2 + (cz - z) ** 2;
          const inView = view.intersectsSphere(new Sphere(new Vector3(cx, cy, cz), radii[i] ?? 1));
          const nearAndInArea = d2 <= limits.keep2 && sphereInShadow(shadow, cx, cy, cz, radii[i] ?? 0);
          const drawn = d2 <= 240 * 240 && (inView || nearAndInArea);
          if (verdict === CELL_SKIP) expect(drawn).toBe(false);
          else if (verdict !== CELL_MIXED) expect(drawn).toBe(true);
          if (d2 <= limits.keep2 && !inView && !nearAndInArea) droppedNear += 1;
        }
        if (verdict === CELL_SKIP) skipped += 1;
        else if (verdict !== CELL_MIXED) whole += 1;
      }
    }
    expect(whole).toBeGreaterThan(0);
    expect(skipped).toBeGreaterThan(0);
    // The old 50 m rule would have drawn these.
    expect(droppedNear).toBeGreaterThan(0);
  });

  it('is the same as before when no shadow area is given', () => {
    const view = viewFrom(0, 0, 0);
    const index = buildCellIndex({ centres: Float32Array.from([0, 5, 30]), radii: Float32Array.from([2]), shapes: Int16Array.from([0]), shapeCount: 1, cellSize: 32 });
    expect(classifyCell(index, 0, 0, 0, view, limits)).toBe(classifyCell(index, 0, 0, 0, view, limits, undefined));
    expect(classifyCell(index, 0, 0, 0, view, limits)).toBe(1);
  });
});
