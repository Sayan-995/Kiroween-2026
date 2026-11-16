import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { SHOWDOWN_60, SMALL_40, createNobleHasher, resolve } from "../../config/index.js";
import { buildHeader } from "../../layout/header.js";
import type { Layout, Placement } from "../../layout/types.js";
import { createAssetRegistry } from "../../registry/registry.js";
import type { RuleContext } from "../rule-registry.js";
import { runRules } from "../rule-registry.js";
import { coreRules1to5 } from "./rules-1-5.js";
import { boundaryRule } from "./boundary.js";
import { boundsRule } from "./bounds.js";
import { groundRule } from "./ground.js";
import { headerRule } from "./header.js";
import { placementFieldsRule } from "./placement-fields.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const arena = resolve(SHOWDOWN_60, hasher);
const HW = arena.halfWidthMm;
const HD = arena.halfDepthMm;
const T = arena.boundaryThicknessMm;

function rectPlacement(id: string, kind: "ground" | "boundary", asset: string, minX: number, minZ: number, maxX: number, maxZ: number): Placement {
  const halfW = (maxX - minX) / 2;
  const halfD = (maxZ - minZ) / 2;
  return {
    id,
    kind,
    asset,
    position: { x: minX + halfW, y: 0, z: minZ + halfD },
    yaw: 0,
    scale: 1,
    footprint: { type: "rect", cx: minX + halfW, cz: minZ + halfD, halfW, halfD, yawDeg: 0 },
  };
}

function validPlacements(): Placement[] {
  const out: Placement[] = [];
  const tile = arena.tileMm;
  for (let r = 0; r < arena.tileRows; r += 1) {
    for (let c = 0; c < arena.tileColumns; c += 1) {
      const minX = -HW + c * tile;
      const minZ = -HD + r * tile;
      out.push(rectPlacement(`ground-${r}-${c}`, "ground", "terrain/ground-tile", minX, minZ, Math.min(minX + tile, HW), Math.min(minZ + tile, HD)));
    }
  }
  const b = "terrain/boundary";
  out.push(rectPlacement("boundary-north", "boundary", b, -HW - T, -HD - T, HW + T, -HD));
  out.push(rectPlacement("boundary-south", "boundary", b, -HW - T, HD, HW + T, HD + T));
  out.push(rectPlacement("boundary-west", "boundary", b, -HW - T, -HD, -HW, HD));
  out.push(rectPlacement("boundary-east", "boundary", b, HW, -HD, HW + T, HD));
  return out;
}

function makeLayout(placements: Placement[] = validPlacements()): Layout {
  const header = buildHeader(
    arena,
    { zones: [], pathways: [], crossLinks: [] },
    { topHeight: arena.boundaryHeightMm, thickness: T },
    { enabled: true, tintRange: 0.1 },
  );
  return { header, placements, hidingAreas: [] };
}

function ctxFor(layout: Layout): RuleContext {
  return { layout, arena, registry };
}

function codes(rule: { check(ctx: RuleContext): readonly { code: string }[] }, layout: Layout): string[] {
  return rule.check(ctxFor(layout)).map((e) => e.code);
}

describe("coreRules1to5", () => {
  it("lists the five rule ids in order", () => {
    expect(coreRules1to5.map((r) => r.id)).toEqual(["header", "placement-fields", "bounds", "ground", "boundary"]);
  });

  it("accepts a valid layout", () => {
    expect(runRules(coreRules1to5, ctxFor(makeLayout()))).toEqual([]);
  });
});

describe("header rule", () => {
  it("names an unsupported version", () => {
    const l = makeLayout();
    const bad = { ...l, header: { ...l.header, formatVersion: 2 } } as unknown as Layout;
    const e = headerRule.check(ctxFor(bad));
    expect(e.map((x) => x.code)).toEqual(["unsupported-format-version"]);
    expect(e[0]?.message).toContain("2");
  });

  it("names a missing field, a wrong hash and a wrong size", () => {
    const l = makeLayout();
    const missing = { ...l, header: { ...l.header, arenaSize: undefined } } as unknown as Layout;
    expect(headerRule.check(ctxFor(missing)).map((e) => e.path)).toContain("header.arenaSize");
    const other = resolve(SMALL_40, hasher);
    const c = headerRule.check({ layout: l, arena: other, registry }).map((e) => e.code);
    expect(c).toContain("size-mismatch");
    expect(c).toContain("config-hash-mismatch");
    expect(c).toContain("config-id-mismatch");
  });

  it("rejects a size outside the hard bounds and a wrong convention", () => {
    const l = makeLayout();
    const bad = {
      ...l,
      header: { ...l.header, arenaSize: { width: 10000, depth: 10000 }, coordinateConvention: "y-up" },
    } as unknown as Layout;
    const c = codes(headerRule, bad);
    expect(c).toContain("size-out-of-range");
    expect(c).toContain("convention-mismatch");
  });
});

describe("placement-fields rule", () => {
  it("reports id, duplicate, asset, kind, scale and yaw problems", () => {
    const base = validPlacements();
    const tree: Placement = { id: "t", kind: "tree", asset: "nature/CommonTree_1", position: { x: 0, y: 0, z: 0 }, yaw: 0, scale: 1 };
    const bad: Placement[] = [
      ...base,
      { ...tree, id: "" },
      { ...tree, id: "dup" },
      { ...tree, id: "dup" },
      { ...tree, id: "x1", asset: "nope" },
      { ...tree, id: "x2", kind: "rock" },
      { ...tree, id: "x3", scale: 0 },
      { ...tree, id: "x4", scale: 101 },
      { ...tree, id: "x5", yaw: 360 },
      { ...tree, id: "x6", yaw: -1 },
    ];
    const c = codes(placementFieldsRule, makeLayout(bad));
    expect(c.sort()).toEqual(
      ["duplicate-id", "id-invalid", "kind-not-allowed", "scale-out-of-range", "scale-out-of-range", "unknown-asset", "yaw-out-of-range", "yaw-out-of-range"].sort(),
    );
  });

  it("names the path of a duplicate", () => {
    const base = validPlacements();
    const first = base[0] as Placement;
    const e = placementFieldsRule.check(ctxFor(makeLayout([...base, { ...first }])));
    expect(e).toHaveLength(1);
    expect(e[0]?.path).toBe(`placements[${base.length}].id`);
    expect(e[0]?.placementId).toBe(first.id);
  });
});

describe("bounds rule", () => {
  const tree = (id: string, x: number, z: number, r = 400): Placement => ({
    id,
    kind: "tree",
    asset: "nature/CommonTree_1",
    position: { x, y: 0, z },
    yaw: 0,
    scale: 1,
    footprint: { type: "circle", cx: x, cz: z, r },
  });

  it("accepts footprints touching the edge and boundary sides", () => {
    expect(codes(boundsRule, makeLayout([...validPlacements(), tree("edge", HW - 400, 0)]))).toEqual([]);
  });

  it("reports one error per offending placement, naming each id", () => {
    const l = makeLayout([tree("a", HW - 399, 0), tree("b", 0, -HD + 399), tree("c", 0, 0)]);
    const e = boundsRule.check(ctxFor(l));
    expect(e.map((x) => x.placementId)).toEqual(["a", "b"]);
    expect(e.every((x) => x.code === "footprint-out-of-bounds")).toBe(true);
  });

  it("rejects a boundary side past the outer edge", () => {
    const placements = validPlacements().map((p) =>
      p.id === "boundary-east" ? rectPlacement("boundary-east", "boundary", "terrain/boundary", HW, -HD, HW + T + 1, HD) : p,
    );
    expect(boundsRule.check(ctxFor(makeLayout(placements))).map((e) => e.placementId)).toEqual(["boundary-east"]);
  });

  it("property: error count equals count of footprints leaving the area", () => {
    fc.assert(
      fc.property(
        fc.array(fc.tuple(fc.integer({ min: -40000, max: 40000 }), fc.integer({ min: -40000, max: 40000 })), { maxLength: 12 }),
        (pts) => {
          const ps = pts.map(([x, z], i) => tree(`t${i}`, x, z));
          const expected = pts.filter(([x, z]) => Math.abs(x) + 400 > HW || Math.abs(z) + 400 > HD).length;
          expect(boundsRule.check(ctxFor(makeLayout(ps)))).toHaveLength(expected);
        },
      ),
      { numRuns: 50 },
    );
  });
});

describe("ground rule", () => {
  const without = (id: string) => validPlacements().filter((p) => p.id !== id);

  it("reports a gap and the area mismatch when a tile is missing", () => {
    const c = codes(groundRule, makeLayout(without("ground-2-3")));
    expect(c).toContain("ground-gap");
    expect(c).toContain("ground-area-mismatch");
  });

  it("reports an overlapping duplicate tile", () => {
    const base = validPlacements();
    const dup = { ...(base[0] as Placement), id: "dup-tile" };
    const e = groundRule.check(ctxFor(makeLayout([...base, dup])));
    expect(e.some((x) => x.code === "ground-tile-overlap" && x.placementId === "dup-tile")).toBe(true);
    expect(e.some((x) => x.code === "ground-area-mismatch")).toBe(true);
  });

  it("reports a tile outside the area and a tile with the wrong size", () => {
    const outside = validPlacements().map((p) =>
      p.id === "ground-0-0" ? rectPlacement(p.id, "ground", p.asset, -HW - 1000, -HD, -HW + 9000, -HD + 10000) : p,
    );
    expect(codes(groundRule, makeLayout(outside))).toContain("ground-tile-outside");
    const small = validPlacements().map((p) =>
      p.id === "ground-0-0" ? rectPlacement(p.id, "ground", p.asset, -HW, -HD, -HW + 9000, -HD + 10000) : p,
    );
    const c = codes(groundRule, makeLayout(small));
    expect(c).toContain("ground-tile-size");
    expect(c).toContain("ground-gap");
  });

  it("requires a rect footprint and reports missing ground", () => {
    const noFp = validPlacements().map((p) => (p.id === "ground-0-0" ? { ...p, footprint: undefined } : p)) as Placement[];
    expect(codes(groundRule, makeLayout(noFp))).toContain("ground-tile-footprint");
    expect(codes(groundRule, makeLayout([]))).toEqual(["ground-missing"]);
  });

  it("trims the last row and column for a non-multiple size", () => {
    const wide = resolve({ ...SHOWDOWN_60, size: { width: 45, depth: 35 } }, hasher);
    const ps: Placement[] = [];
    const hw = wide.halfWidthMm;
    const hd = wide.halfDepthMm;
    for (let r = 0; r < wide.tileRows; r += 1) {
      for (let c = 0; c < wide.tileColumns; c += 1) {
        const x0 = -hw + c * wide.tileMm;
        const z0 = -hd + r * wide.tileMm;
        ps.push(rectPlacement(`g${r}-${c}`, "ground", "terrain/ground-tile", x0, z0, Math.min(x0 + wide.tileMm, wide.widthMm - hw), Math.min(z0 + wide.tileMm, wide.depthMm - hd)));
      }
    }
    expect(groundRule.check({ layout: makeLayout(ps), arena: wide, registry })).toEqual([]);
  });

  it("checks the tint range between 0 and 1", () => {
    const l = makeLayout();
    for (const bad of [-0.1, 1.1, Number.NaN]) {
      const layout = { ...l, header: { ...l.header, groundVariation: { enabled: true, tintRange: bad } } };
      expect(codes(groundRule, layout)).toEqual(["tint-range-invalid"]);
    }
    for (const ok of [0, 1]) {
      const layout = { ...l, header: { ...l.header, groundVariation: { enabled: true, tintRange: ok } } };
      expect(codes(groundRule, layout)).toEqual([]);
    }
  });
});

describe("boundary rule", () => {
  const replace = (id: string, p: Placement | undefined) =>
    validPlacements().flatMap((x) => (x.id === id ? (p === undefined ? [] : [p]) : [x]));
  const b = "terrain/boundary";

  it("reports a missing side", () => {
    const c = boundaryRule.check(ctxFor(makeLayout(replace("boundary-west", undefined))));
    expect(c.map((e) => e.code)).toContain("boundary-side-count");
    expect(c.some((e) => e.code === "boundary-side-missing" && e.message.includes("west"))).toBe(true);
  });

  it("reports a wrong thickness and a wrong header height", () => {
    const thin = rectPlacement("boundary-east", "boundary", b, HW, -HD, HW + T - 500, HD);
    expect(codes(boundaryRule, makeLayout(replace("boundary-east", thin)))).toContain("boundary-thickness-mismatch");
    const l = makeLayout();
    const tall = { ...l, header: { ...l.header, boundary: { topHeight: arena.boundaryHeightMm + 1, thickness: T } } };
    expect(codes(boundaryRule, tall)).toEqual(["boundary-height-mismatch"]);
  });

  it("reports a side inside the playable area", () => {
    const inside = rectPlacement("boundary-east", "boundary", b, HW - 100, -HD, HW + T - 100, HD);
    expect(codes(boundaryRule, makeLayout(replace("boundary-east", inside)))).toContain("boundary-inside-area");
  });

  it("reports an uncovered corner", () => {
    const short = rectPlacement("boundary-north", "boundary", b, -HW, -HD - T, HW, -HD);
    const c = codes(boundaryRule, makeLayout(replace("boundary-north", short)));
    expect(c).toEqual(["boundary-gap"]);
  });

  it("reports a gap in the middle of a side and a duplicate side", () => {
    const half = rectPlacement("boundary-south", "boundary", b, -HW - T, HD, 0, HD + T);
    expect(codes(boundaryRule, makeLayout(replace("boundary-south", half)))).toContain("boundary-gap");
    const extra = rectPlacement("boundary-extra", "boundary", b, -HW - T, -HD - T, HW + T, -HD);
    const c = codes(boundaryRule, makeLayout([...validPlacements(), extra]));
    expect(c).toContain("boundary-side-duplicate");
    expect(c).toContain("boundary-side-count");
  });

  it("rejects a rotated or round footprint", () => {
    const round: Placement = { ...(validPlacements().find((p) => p.id === "boundary-east") as Placement), footprint: { type: "circle", cx: 0, cz: 0, r: 100 } };
    expect(codes(boundaryRule, makeLayout(replace("boundary-east", round)))).toContain("boundary-footprint");
  });
});
