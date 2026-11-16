import { describe, expect, it } from "vitest";
import { DEFAULT_THEME, SHOWDOWN_60, createNobleHasher, resolve } from "../../config/index.js";
import type { Shape } from "../../geometry/index.js";
import type { Layout, Placement } from "../../layout/types.js";
import { createAssetRegistry } from "../../registry/registry.js";
import type { RuleContext } from "../rule-registry.js";
import { createBushRule, createCoverRule, createNatureRule, createWallRule } from "./rules-6-9.js";

const arena = resolve(SHOWDOWN_60, createNobleHasher());
const registry = createAssetRegistry();
const SHAPES = ["straight", "L", "U", "cross", "ring-opening"];

const FORMATIONS = [
  [-15000, -15000],
  [15000, -15000],
  [-15000, 15000],
  [15000, 15000],
  [-22000, 0],
  [22000, 0],
  [0, -22000],
  [0, 22000],
  [-10000, -24000],
  [10000, 24000],
] as const;

const circle = (cx: number, cz: number, r: number): Shape => ({ type: "circle", cx, cz, r });
const rect = (cx: number, cz: number, halfW: number, halfD: number): Shape => ({ type: "rect", cx, cz, halfW, halfD, yawDeg: 0 });
const at = (x: number, z: number) => ({ x, y: 0, z });

function buildPlacements(): Placement[] {
  const out: Placement[] = [];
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
    for (let b = 0; b < 5; b += 1) {
      out.push({
        id: `bush-${c}-${b}`, kind: "bush", asset: DEFAULT_THEME.bush[b % 2] as string,
        position: at(x + b * 300, z + 1500), yaw: 0, scale: 1, group: `cluster-${c}`, zone: "bush_cluster",
      });
    }
  }
  const treeModels = DEFAULT_THEME.tree;
  for (let t = 0; t < 24; t += 1) {
    let x: number;
    let z: number;
    if (t < 10) { x = t % 2 === 0 ? 27000 : -27000; z = -12000 + t * 2000; }
    else if (t < 14) { x = -19000 + (t - 10) * 1000; z = -8000; }
    else { x = 12000 + (t - 14); z = 12000 + (t - 14) * 1000; }
    out.push({
      id: `tree-${t}`, kind: "tree", asset: treeModels[t % 4] as string, position: at(x, z),
      yaw: 0, scale: 1, footprint: circle(x, z, 300),
    });
  }
  for (let r = 0; r < 14; r += 1) {
    out.push({
      id: `rock-${r}`, kind: "rock", asset: DEFAULT_THEME.rock[r % 3] as string, position: at(-5000 + r * 1000, 5000),
      yaw: 0, scale: 1, footprint: circle(-5000 + r * 1000, 5000, 300),
    });
  }
  for (let p = 0; p < 80; p += 1) {
    out.push({ id: `plant-${p}`, kind: "plant", asset: DEFAULT_THEME.plant[p % 5] as string, position: at(-28000 + p * 700, 28000), yaw: 0, scale: 1 });
  }
  const bases = [[-20000, 5000], [20000, 5000], [-20000, -5000], [20000, -5000], [5000, 20000], [-5000, -20000]] as const;
  let barrel = 0;
  let crate = 0;
  bases.forEach(([bx, bz], g) => {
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
    void g;
  });
  return out;
}

function buildLayout(): Layout {
  const placements = buildPlacements();
  const hidingAreas = Array.from({ length: 8 }, (_, c) => ({
    id: `hide-${c}`,
    cluster: `cluster-${c}`,
    footprint: {
      type: "compound" as const,
      parts: placements
        .filter((p) => p.group === `cluster-${c}`)
        .map((p) => ({ type: "circle" as const, cx: p.position.x, cz: p.position.z, r: 600 })),
    },
  }));
  return {
    header: {
      formatVersion: 1, arenaSize: { width: 60000, depth: 60000 }, config: { id: "showdown-60", hash: "x" },
      coordinateConvention: "x-east,z-south,y-up,metres", groundVariation: { enabled: true, tintRange: 0.1 },
      boundary: { topHeight: 1000, thickness: 2000 },
      zones: [{ name: "center", id: "center", shape: circle(0, 0, 9000) }],
      pathways: [], crossLinks: [],
    },
    placements,
    hidingAreas,
  };
}

const ctxOf = (layout: Layout): RuleContext => ({ layout, arena, registry });
const withPlacements = (layout: Layout, f: (p: Placement[]) => Placement[]): Layout => ({ ...layout, placements: f([...layout.placements]) });
const codes = (errs: readonly { code: string }[]): string[] => errs.map((e) => e.code);

const walls = createWallRule({ theme: DEFAULT_THEME });
const bushes = createBushRule({ theme: DEFAULT_THEME });
const nature = createNatureRule({ theme: DEFAULT_THEME });
const cover = createCoverRule({ theme: DEFAULT_THEME });

describe("rule ids", () => {
  it("uses the registry ids", () => {
    expect([walls.id, bushes.id, nature.id, cover.id]).toEqual(["walls", "bushes", "nature", "cover"]);
  });
});

describe("a valid layout", () => {
  const layout = buildLayout();
  it("passes all four rules", () => {
    expect(walls.check(ctxOf(layout))).toEqual([]);
    expect(bushes.check(ctxOf(layout))).toEqual([]);
    expect(nature.check(ctxOf(layout))).toEqual([]);
    expect(cover.check(ctxOf(layout))).toEqual([]);
  });
  it("also passes with the theme derived from the registry", () => {
    expect(createWallRule().check(ctxOf(layout))).toEqual([]);
    expect(createCoverRule().check(ctxOf(layout))).toEqual([]);
  });
});

describe("wall rule", () => {
  const base = buildLayout();
  it("reports a formation count outside the range", () => {
    const l = withPlacements(base, (p) => p.filter((x) => !x.id.startsWith("wall-9-")));
    expect(codes(walls.check(ctxOf(l)))).toContain("wall-formation-count");
  });
  it("reports a formation with one segment", () => {
    const l = withPlacements(base, (p) => p.filter((x) => x.id !== "wall-0-1"));
    expect(walls.check(ctxOf(l)).map((e) => e.message).join()).toContain("formation-0-straight");
  });
  it("reports fewer than three distinct shapes", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.kind === "wall" && x.group ? { ...x, group: x.group.replace(/-(L|U|cross|ring-opening)$/, "-straight") } : x)));
    expect(codes(walls.check(ctxOf(l)))).toContain("wall-shape-variety");
  });
  it("reports a footprint that differs from the mesh bounds by more than 0.1 m", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "wall-0-0" ? { ...x, footprint: rect(x.position.x, x.position.z, 1200, 400) } : x)));
    const errs = walls.check(ctxOf(l));
    expect(errs).toHaveLength(1);
    expect(errs[0]).toMatchObject({ code: "wall-footprint-bounds", placementId: "wall-0-0" });
  });
  it("accepts a footprint within 0.1 m", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "wall-0-0" ? { ...x, footprint: rect(x.position.x, x.position.z, 1040, 400) } : x)));
    expect(walls.check(ctxOf(l))).toEqual([]);
  });
  it("reports a segment type outside the theme", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "wall-0-0" ? { ...x, asset: "terrain/wall-seg-9" } : x)));
    expect(codes(walls.check(ctxOf(l)))).toContain("wall-segment-type");
  });
});

describe("bush rule", () => {
  const base = buildLayout();
  it("names the cluster for too few bushes", () => {
    const l = withPlacements(base, (p) => p.filter((x) => x.id !== "bush-2-0"));
    const errs = bushes.check(ctxOf(l));
    expect(errs.find((e) => e.code === "bush-cluster-size")?.message).toContain("cluster-2");
  });
  it("reports a wrong zone", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "bush-1-1" ? { ...x, zone: "pathway" as const } : x)));
    expect(codes(bushes.check(ctxOf(l)))).toContain("bush-cluster-zone");
  });
  it("reports a cluster far from formations and junctions", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.group === "cluster-3" ? { ...x, position: at(x.position.x - 9000, x.position.z - 9000) } : x)));
    const errs = bushes.check(ctxOf(l));
    expect(errs.find((e) => e.code === "bush-cluster-anchor")?.message).toContain("cluster-3");
  });
  it("accepts a cluster near a pathway junction", () => {
    const moved = withPlacements(base, (p) => p.map((x) => (x.group === "cluster-3" ? { ...x, position: at(x.position.x - 9000, x.position.z - 9000) } : x)));
    const l: Layout = { ...moved, header: { ...moved.header, pathways: [{ id: "p", width: 4000, points: [{ x: 5000, z: 5000 }] }] } };
    expect(codes(bushes.check(ctxOf(l)))).not.toContain("bush-cluster-anchor");
  });
  it("requires three quadrants", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.kind === "bush" ? { ...x, position: at(Math.abs(x.position.x), Math.abs(x.position.z)) } : x)));
    expect(codes(bushes.check(ctxOf(l)))).toContain("bush-cluster-quadrants");
  });
  it("requires exactly one hiding footprint per cluster", () => {
    const l: Layout = { ...base, hidingAreas: base.hidingAreas.slice(1) };
    const errs = bushes.check(ctxOf(l));
    expect(errs.find((e) => e.code === "bush-hiding-area")?.message).toContain("cluster-0");
  });
  it("rejects a blocking footprint on a bush and a non-theme model", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "bush-0-0" ? { ...x, footprint: circle(0, 0, 100), asset: "nature/Pine_1" } : x)));
    expect(codes(bushes.check(ctxOf(l)))).toEqual(expect.arrayContaining(["bush-blocking-footprint", "bush-model"]));
  });
  it("reports a cluster count outside the range", () => {
    const l = withPlacements(base, (p) => p.filter((x) => x.group !== "cluster-7"));
    expect(codes(bushes.check(ctxOf(l)))).toContain("bush-cluster-count");
  });
});

describe("nature rule", () => {
  const base = buildLayout();
  it("reports a tree in the center zone", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.id === "tree-20" ? { ...x, position: at(1000, 1000), footprint: circle(1000, 1000, 300) } : x)));
    expect(codes(nature.check(ctxOf(l)))).toContain("tree-in-center");
  });
  it("requires six outer-ring trees", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.kind === "tree" ? { ...x, position: at(-5000, 12000), footprint: circle(-5000, 12000, 300) } : x)));
    expect(codes(nature.check(ctxOf(l)))).toContain("tree-outer-ring");
  });
  it("requires four trees between formations", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.kind === "tree" ? { ...x, position: at(-5000, 12000), footprint: circle(-5000, 12000, 300) } : x)));
    expect(codes(nature.check(ctxOf(l)))).toContain("tree-between-formations");
  });
  it("reports tree variety, footprint rules and counts", () => {
    const l = withPlacements(base, (p) =>
      p.map((x) => {
        if (x.kind === "tree") return { ...x, asset: "nature/Pine_1" };
        if (x.id === "plant-0") return { ...x, footprint: circle(0, 0, 10) };
        if (x.id === "rock-0") { const { footprint: _f, ...rest } = x; return rest; }
        return x;
      }),
    ).placements.filter((x) => x.id !== "rock-1");
    const errs = nature.check(ctxOf({ ...base, placements: l }));
    expect(codes(errs)).toEqual(expect.arrayContaining(["tree-variety", "plant-footprint-present", "rock-footprint-missing", "rock-count"]));
  });
});

describe("cover rule", () => {
  const base = buildLayout();
  it("reports a barrel count outside the range", () => {
    const l = withPlacements(base, (p) => p.filter((x) => x.id !== "barrel-0"));
    expect(codes(cover.check(ctxOf(l)))).toContain("barrel-count");
  });
  it("requires every enabled crate model", () => {
    const l = withPlacements(base, (p) => p.map((x) => (x.kind === "crate" ? { ...x, asset: "kenney/crate" } : x)));
    expect(codes(cover.check(ctxOf(l)))).toContain("crate-model-unused");
  });
  it("requires the configured number of groups", () => {
    let n = 0;
    const l = withPlacements(base, (p) =>
      p.map((x) => {
        if (x.kind !== "barrel" && x.kind !== "crate") return x;
        n += 1;
        return { ...x, position: at(-28000 + (n % 12) * 5000, -28000 + Math.floor(n / 12) * 5000) };
      }),
    );
    expect(codes(cover.check(ctxOf(l)))).toContain("cover-groups");
  });
  it("reports a missing footprint and a non-theme model", () => {
    const l = withPlacements(base, (p) =>
      p.map((x) => {
        if (x.id === "barrel-1") return { ...x, asset: "kenney/flowers" };
        if (x.id === "crate-0") {
          const { footprint: _dropped, ...rest } = x;
          return rest;
        }
        return x;
      }),
    );
    expect(codes(cover.check(ctxOf(l)))).toEqual(expect.arrayContaining(["barrel-model", "crate-footprint-missing"]));
  });
});
