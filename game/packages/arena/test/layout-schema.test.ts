import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, SHOWDOWN_60, SMALL_40, createNobleHasher, resolve } from "../src/data/config/index.js";
import type { Shape } from "../src/data/geometry/index.js";
import { buildHeader } from "../src/data/layout/header.js";
import { createLayoutPrinter } from "../src/data/layout/printer.js";
import type { Layout, PathDef, Placement } from "../src/data/layout/types.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import { createLayoutSchema } from "../src/data/schema/index.js";
import type { LayoutRule } from "../src/data/schema/rule-registry.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const arena = resolve(SHOWDOWN_60, hasher);
const HW = arena.halfWidthMm;
const HD = arena.halfDepthMm;
const T = arena.boundaryThicknessMm;
const RING = arena.ringOffsetsMm[0] as number;

const circle = (cx: number, cz: number, r: number): Shape => ({ type: "circle", cx, cz, r });
const rect = (cx: number, cz: number, halfW: number, halfD: number): Shape => ({ type: "rect", cx, cz, halfW, halfD, yawDeg: 0 });
const at = (x: number, z: number) => ({ x, y: 0, z });

function slab(id: string, kind: "ground" | "boundary", asset: string, minX: number, minZ: number, maxX: number, maxZ: number): Placement {
  const hw = (maxX - minX) / 2;
  const hd = (maxZ - minZ) / 2;
  return { id, kind, asset, position: at(minX + hw, minZ + hd), yaw: 0, scale: 1, footprint: rect(minX + hw, minZ + hd, hw, hd) };
}

const FORMATIONS = [
  [-15000, -15000], [15000, -15000], [-15000, 15000], [15000, 15000],
  [-22000, 8000], [22000, -8000], [8000, -22000], [-8000, 22000],
  [-10000, -24000], [10000, 24000],
] as const;
const SHAPES = ["straight", "L", "U", "cross", "ring-opening"];
const OUTER_Z = [-20000, -17000, -14000, -11000, -8000, 8000, 11000, 14000, 17000, 20000];
const BETWEEN = [[-10000, -18000], [-12000, -19000], [-8000, -20000], [-9000, -19000]] as const;
const COVER_BASES = [[-14000, 5000], [11000, 5000], [-14000, -5000], [11000, -5000], [5000, 12000], [-8000, -12000]] as const;

function placements(): Placement[] {
  const out: Placement[] = [];
  const tile = arena.tileMm;
  for (let r = 0; r < arena.tileRows; r += 1) {
    for (let c = 0; c < arena.tileColumns; c += 1) {
      const minX = -HW + c * tile;
      const minZ = -HD + r * tile;
      out.push(slab(`ground-${r}-${c}`, "ground", "terrain/ground-tile", minX, minZ, Math.min(minX + tile, HW), Math.min(minZ + tile, HD)));
    }
  }
  const b = "terrain/boundary";
  out.push(slab("boundary-north", "boundary", b, -HW - T, -HD - T, HW + T, -HD));
  out.push(slab("boundary-south", "boundary", b, -HW - T, HD, HW + T, HD + T));
  out.push(slab("boundary-west", "boundary", b, -HW - T, -HD, -HW, HD));
  out.push(slab("boundary-east", "boundary", b, HW, -HD, HW + T, HD));

  FORMATIONS.forEach(([x, z], i) => {
    const group = `formation-${i}-${SHAPES[i % SHAPES.length]}`;
    for (let s = 0; s < 2; s += 1) {
      out.push({
        id: `wall-${i}-${s}`, kind: "wall", asset: "terrain/wall-seg-2", position: at(x + s * 2000, z),
        yaw: 0, scale: 1, group, zone: "wall_formation", footprint: rect(x + s * 2000, z, 1000, 400),
      });
    }
  });
  for (let c = 0; c < 8; c += 1) {
    const [x, z] = FORMATIONS[c] as readonly [number, number];
    for (let k = 0; k < 5; k += 1) {
      out.push({
        id: `bush-${c}-${k}`, kind: "bush", asset: DEFAULT_THEME.bush[k % 2] as string,
        position: at(x + k * 300, z + 1500), yaw: 0, scale: 1, group: `cluster-${c}`, zone: "bush_cluster",
      });
    }
  }
  const treeSpots: (readonly [number, number])[] = [];
  for (const z of OUTER_Z) {
    treeSpots.push([28000, z], [-28000, z]);
  }
  treeSpots.push(...BETWEEN);
  treeSpots.forEach(([x, z], t) => {
    out.push({
      id: `tree-${t}`, kind: "tree", asset: DEFAULT_THEME.tree[t % 4] as string, position: at(x, z),
      yaw: 0, scale: 1, footprint: circle(x, z, 300),
    });
  });
  for (let r = 0; r < 14; r += 1) {
    const x = r < 7 ? -24000 + r * 2000 : 14000 + (r - 7) * 2000;
    const z = r < 7 ? -26500 : 26500;
    out.push({ id: `rock-${r}`, kind: "rock", asset: DEFAULT_THEME.rock[r % 3] as string, position: at(x, z), yaw: 0, scale: 1, footprint: circle(x, z, 300) });
  }
  for (let p = 0; p < 80; p += 1) {
    out.push({ id: `plant-${p}`, kind: "plant", asset: DEFAULT_THEME.plant[p % 5] as string, position: at(-28000 + p * 700, 28000), yaw: 0, scale: 1 });
  }
  let barrel = 0;
  let crate = 0;
  COVER_BASES.forEach(([bx, bz]) => {
    for (let k = 0; k < 4; k += 1) {
      const x = bx + k * 1000;
      if (k % 2 === 0) {
        out.push({ id: `barrel-${barrel}`, kind: "barrel", asset: "kenney/barrel", position: at(x, bz), yaw: 0, scale: 1, footprint: rect(x, bz, 300, 300) });
        barrel += 1;
      } else {
        out.push({ id: `crate-${crate}`, kind: "crate", asset: DEFAULT_THEME.crate[crate % 2] as string, position: at(x, bz), yaw: 0, scale: 1, footprint: rect(x, bz, 300, 300) });
        crate += 1;
      }
    }
  });
  return out;
}

const arm = (id: string, x: number, z: number, side: PathDef["side"]): PathDef => ({
  id, points: [at0(), { x, z }], width: 4000, ...(side !== undefined ? { side } : {}),
});
function at0() { return { x: 0, z: 0 }; }
const link = (id: string, a: readonly [number, number], b: readonly [number, number]): PathDef => ({
  id, points: [{ x: a[0], z: a[1] }, { x: b[0], z: b[1] }], width: 4000,
});

function validLayout(): Layout {
  const all = placements();
  const header = buildHeader(
    arena,
    {
      zones: [{ name: "center", id: "center", shape: circle(0, 0, arena.centerRadiusMm) }],
      pathways: [arm("p-n", 0, -HD, "north"), arm("p-s", 0, HD, "south"), arm("p-e", HW, 0, "east"), arm("p-w", -HW, 0, "west")],
      crossLinks: [
        link("c-ne", [0, -RING], [RING, 0]), link("c-es", [RING, 0], [0, RING]),
        link("c-sw", [0, RING], [-RING, 0]), link("c-wn", [-RING, 0], [0, -RING]),
      ],
    },
    { topHeight: arena.boundaryHeightMm, thickness: T },
    { enabled: true, tintRange: 0.1 },
  );
  const hidingAreas = Array.from({ length: 8 }, (_, c) => ({
    id: `hide-${c}`,
    cluster: `cluster-${c}`,
    footprint: {
      type: "compound" as const,
      parts: all.filter((p) => p.group === `cluster-${c}`).map((p) => ({ type: "circle" as const, cx: p.position.x, cz: p.position.z, r: 600 })),
    },
  }));
  return { header, placements: all, hidingAreas };
}

const schema = () => createLayoutSchema({ registry, hasher });
const text = (layout: Layout): string => createLayoutPrinter().print(layout);

describe("createLayoutSchema", () => {
  it("accepts a valid hand-built layout through validate and parse", () => {
    const layout = validLayout();
    expect(schema().validate(layout)).toEqual([]);
    expect(schema().validate(layout, SHOWDOWN_60)).toEqual([]);
    const parsed = schema().parse(text(layout));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.value.placements).toHaveLength(layout.placements.length);
  });

  it("reports every fault, not just the first", () => {
    const layout = validLayout();
    const faulty: Layout = {
      ...layout,
      header: { ...layout.header, config: { id: layout.header.config.id, hash: "0".repeat(64) } },
      placements: layout.placements
        .filter((p) => !p.id.startsWith("wall-9-"))
        .map((p) => (p.id === "tree-0" ? { ...p, position: at(99000, 0), footprint: circle(99000, 0, 300) } : p))
        .map((p) => (p.id === "rock-0" ? { ...p, footprint: circle(7000, 7000, 300) } : p))
        .concat([{ ...(layout.placements.find((p) => p.id === "rock-1") as Placement), id: "rock-dup" }]),
    };
    const codes = schema().validate(faulty, SHOWDOWN_60).map((e) => e.code);
    expect(codes).toContain("config-hash-mismatch");
    expect(codes).toContain("wall-formation-count");
    expect(codes.some((c) => c.includes("bounds") || c.includes("out"))).toBe(true);
    expect(codes).toContain("overlap");
    expect(new Set(codes).size).toBeGreaterThanOrEqual(4);
  });

  it("returns the full error list from parse and no Layout", () => {
    const layout = validLayout();
    const bad = { ...layout, placements: layout.placements.filter((p) => p.kind !== "tree") };
    const result = schema().parse(text(bad));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => e.code)).toContain("tree-count");
  });

  it("returns structural errors without running rules", () => {
    const result = schema().parse('{"header": 1}');
    expect(result.ok).toBe(false);
  });

  it("uses the passed config when it differs from the header", () => {
    const codes = schema().validate(validLayout(), SMALL_40).map((e) => e.code);
    expect(codes).toContain("size-mismatch");
    expect(codes).toContain("config-hash-mismatch");
  });

  it("applies only the Hard_Bounds when no preset matches the header hash", () => {
    const withoutPresets = createLayoutSchema({ registry, hasher, presets: [SMALL_40] });
    const layout = validLayout();
    expect(withoutPresets.validate(layout)).toEqual([]);
    const fewer: Layout = { ...layout, placements: layout.placements.filter((p) => !p.id.startsWith("wall-9-")) };
    // Nine formations are inside the Hard_Bounds (3 to 40), so the chain still passes.
    expect(withoutPresets.validate(fewer)).toEqual([]);
    const tooFew: Layout = { ...layout, placements: layout.placements.filter((p) => p.kind !== "wall") };
    expect(withoutPresets.validate(tooFew).map((e) => e.code)).toContain("wall-formation-count-below-hard-minimum");
  });

  it("runs injected extra rules and replacements after the built-ins", () => {
    const extra: LayoutRule = { id: "mine", check: () => [{ code: "mine-error", path: "x", message: "m" }] };
    const withExtra = createLayoutSchema({ registry, hasher, extraRules: [extra] });
    expect(withExtra.validate(validLayout()).map((e) => e.code)).toEqual(["mine-error"]);
    const noop: LayoutRule = { id: "walls", check: () => [] };
    const replaced = createLayoutSchema({ registry, hasher, replaceRules: new Map([["walls", noop]]) });
    const noWalls: Layout = { ...validLayout(), placements: validLayout().placements.filter((p) => p.kind !== "wall") };
    expect(replaced.validate(noWalls).map((e) => e.code)).not.toContain("wall-formation-count");
  });

  it("keeps no state between calls", () => {
    const s = schema();
    const layout = validLayout();
    const good = text(layout);
    const first = s.parse(good);
    const failed = s.parse(text({ ...layout, placements: layout.placements.filter((p) => p.kind !== "tree") }));
    const again = s.parse(good);
    expect(failed.ok).toBe(false);
    expect(first.ok && again.ok).toBe(true);
    if (first.ok && again.ok) {
      expect(again.value).toEqual(first.value);
      expect(text(first.value)).toBe(good);
    }
    expect(s.validate(layout)).toEqual(s.validate(layout));
  });

  it("does not let an extra rule registered on one schema leak into another", () => {
    const extra: LayoutRule = { id: "mine", check: () => [{ code: "mine-error", path: "x", message: "m" }] };
    createLayoutSchema({ registry, hasher, extraRules: [extra] });
    expect(schema().validate(validLayout())).toEqual([]);
  });
});
