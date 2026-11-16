import { describe, expect, it } from "vitest";
import { SHOWDOWN_60, createNobleHasher, resolve } from "../src/data/config/index.js";
import type { Shape } from "../src/data/geometry/index.js";
import type { Layout, PathDef, Placement } from "../src/data/layout/types.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import type { LayoutRule, RuleContext } from "../src/data/schema/rule-registry.js";
import {
  createBudgetRule,
  createCenterRule,
  createNetworkRule,
  createOverlapRule,
  createReachabilityRule,
  createRules10to14,
} from "../src/data/schema/rules/rules-10-14.js";

const arena = resolve(SHOWDOWN_60, createNobleHasher());
const registry = createAssetRegistry();
const HALF = arena.halfWidthMm;
const ringOffset = arena.ringOffsetsMm[0] as number;

const pathway = (id: string, x: number, z: number, side: PathDef["side"]): PathDef => ({
  id,
  points: [
    { x: 0, z: 0 },
    { x, z },
  ],
  width: 4000,
  ...(side !== undefined ? { side } : {}),
});

const pathways = (): PathDef[] => [
  pathway("p-n", 0, -HALF, "north"),
  pathway("p-s", 0, HALF, "south"),
  pathway("p-e", HALF, 0, "east"),
  pathway("p-w", -HALF, 0, "west"),
];

const link = (id: string, a: [number, number], b: [number, number]): PathDef => ({
  id,
  points: [
    { x: a[0], z: a[1] },
    { x: b[0], z: b[1] },
  ],
  width: 4000,
});

const crossLinks = (): PathDef[] => [
  link("c-ne", [0, -ringOffset], [ringOffset, 0]),
  link("c-es", [ringOffset, 0], [0, ringOffset]),
  link("c-sw", [0, ringOffset], [-ringOffset, 0]),
  link("c-wn", [-ringOffset, 0], [0, -ringOffset]),
];

function layoutWith(
  placements: readonly Placement[] = [],
  overrides: { pathways?: PathDef[]; crossLinks?: PathDef[]; centerRadius?: number } = {},
): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: arena.widthMm, depth: arena.depthMm },
      config: { id: arena.configId, hash: arena.configHash },
      coordinateConvention: "x-east,z-south,y-up,metres",
      groundVariation: { enabled: false, tintRange: 0 },
      boundary: { topHeight: arena.boundaryHeightMm, thickness: arena.boundaryThicknessMm },
      zones: [
        {
          name: "center",
          id: "center",
          shape: { type: "circle", cx: 0, cz: 0, r: overrides.centerRadius ?? arena.centerRadiusMm },
        },
      ],
      pathways: overrides.pathways ?? pathways(),
      crossLinks: overrides.crossLinks ?? crossLinks(),
    },
    placements,
    hidingAreas: [],
  };
}

const place = (id: string, kind: Placement["kind"], footprint: Shape, group?: string): Placement => ({
  id,
  kind,
  asset: "kenney/barrel",
  position: { x: 0, y: 0, z: 0 },
  yaw: 0,
  scale: 1,
  ...(group !== undefined ? { group } : {}),
  footprint,
});

const box = (cx: number, cz: number, halfW: number, halfD: number): Shape => ({
  type: "rect",
  cx,
  cz,
  halfW,
  halfD,
  yawDeg: 0,
});

const run = (rule: LayoutRule, layout: Layout, a = arena): ReturnType<LayoutRule["check"]> =>
  rule.check({ layout, arena: a, registry } as RuleContext);
const codes = (errors: ReturnType<LayoutRule["check"]>): string[] => errors.map((e) => e.code);

describe("rule set", () => {
  it("exposes ids overlap, center, network, reachability, budget in order, overlap as core", () => {
    const rules = createRules10to14();
    expect(rules.map((r) => r.id)).toEqual(["overlap", "center", "network", "reachability", "budget"]);
    expect(rules[0]?.core).toBe(true);
  });

  it("accepts an empty arena with the standard corridors", () => {
    for (const rule of createRules10to14()) expect(run(rule, layoutWith())).toEqual([]);
  });
});

describe("overlap rule", () => {
  const rule = createOverlapRule();

  it("names both Placements of an overlapping pair once", () => {
    const l = layoutWith([
      place("b", "barrel", box(10000, 10000, 500, 500)),
      place("a", "crate", box(10400, 10000, 500, 500)),
    ]);
    const errors = run(rule, l);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.message).toContain('"a"');
    expect(errors[0]?.message).toContain('"b"');
  });

  it("counts touching as overlap", () => {
    const l = layoutWith([
      place("a", "rock", box(10000, 10000, 500, 500)),
      place("b", "rock", box(11000, 10000, 500, 500)),
    ]);
    expect(codes(run(rule, l))).toEqual(["overlap"]);
  });

  it("allows contact inside one formation but not between formations", () => {
    const same = layoutWith([
      place("w1", "wall", box(10000, 10000, 1000, 250), "f1"),
      place("w2", "wall", box(10000, 10250, 1000, 250), "f1"),
    ]);
    expect(run(rule, same)).toEqual([]);
    const other = layoutWith([
      place("w1", "wall", box(10000, 10000, 1000, 250), "f1"),
      place("w2", "wall", box(10000, 10250, 1000, 250), "f2"),
    ]);
    expect(codes(run(rule, other))).toEqual(["overlap"]);
  });

  it("ignores ground and boundary footprints and Placements without a footprint", () => {
    const tile = place("g", "ground", box(0, 0, 5000, 5000));
    const bare: Placement = { ...place("n", "plant", box(0, 0, 1, 1)), footprint: undefined } as unknown as Placement;
    expect(run(rule, layoutWith([tile, place("o", "rock", box(0, 0, 500, 500)), bare]))).toEqual([]);
  });
});

describe("center rule", () => {
  const rule = createCenterRule();

  it("rejects a radius that differs from the configured one", () => {
    expect(codes(run(rule, layoutWith([], { centerRadius: 9500 })))).toEqual(["center-radius-mismatch"]);
  });

  it("rejects a radius under 8 m", () => {
    const small = { ...arena, centerRadiusMm: 7000 };
    expect(codes(run(rule, layoutWith([], { centerRadius: 7000 }), small))).toEqual(["center-radius-too-small"]);
  });

  it("allows 4 low cover items and rejects the fifth", () => {
    const cover = (n: number): Placement[] =>
      Array.from({ length: n }, (_, i) => place(`c${i}`, "barrel", box(-3000 + i * 1500, 0, 500, 500)));
    expect(run(rule, layoutWith(cover(4)))).toEqual([]);
    const errors = run(rule, layoutWith(cover(5)));
    expect(codes(errors)).toEqual(["center-too-many-cover"]);
    expect(errors[0]?.placementId).toBe("c4");
  });

  it("rejects walls, trees and oversized cover in the centre, naming them", () => {
    const l = layoutWith([
      place("w", "wall", box(0, 0, 500, 500)),
      place("big", "crate", box(3000, 0, 1000, 500)),
      place("t", "tree", { type: "circle", cx: -3000, cz: 0, r: 300 }),
    ]);
    const errors = run(rule, l);
    expect(codes(errors)).toEqual(["center-blocked", "center-blocked", "center-blocked"]);
    expect(errors.map((e) => e.placementId).sort()).toEqual(["big", "t", "w"]);
  });

  it("ignores blockers outside the centre", () => {
    expect(run(rule, layoutWith([place("w", "wall", box(15000, 15000, 500, 500))]))).toEqual([]);
  });
});

describe("network rule", () => {
  const rule = createNetworkRule();

  it("rejects fewer than 4 pathways and names the unreached side", () => {
    const l = layoutWith([], { pathways: pathways().slice(0, 3), crossLinks: [] });
    const found = codes(run(rule, l));
    expect(found).toContain("network-too-few-pathways");
    expect(found).toContain("network-side-unreached");
    expect(found).toContain("network-too-few-cross-links");
  });

  it("requires 4 cross-links per configured ring", () => {
    const l = layoutWith([], { crossLinks: crossLinks().slice(0, 3) });
    expect(codes(run(rule, l))).toEqual(["network-too-few-cross-links"]);
    const twoRings = { ...arena, crossLinkRings: 2 };
    expect(codes(run(rule, layoutWith(), twoRings))).toEqual(["network-too-few-cross-links"]);
  });

  it("rejects a corridor narrower than 2 m by clearance sampling", () => {
    // Wall 0.5 m from the north pathway centre line.
    const l = layoutWith([place("w", "wall", box(750, -12000, 250, 1000))]);
    const errors = run(rule, l);
    expect(codes(errors)).toEqual(["corridor-too-narrow"]);
    expect(errors[0]?.placementId).toBe("w");
  });

  it("accepts a wall exactly 1 m from the centre line", () => {
    const l = layoutWith([place("w", "wall", box(1250, -12000, 250, 1000))]);
    expect(run(rule, l)).toEqual([]);
  });

  it("rejects a declared width under 2 m", () => {
    const narrow = pathways();
    narrow[0] = { ...(narrow[0] as PathDef), width: 1500 };
    expect(codes(run(rule, layoutWith([], { pathways: narrow })))).toContain("corridor-too-narrow");
  });

  it("rejects a cross-link that does not join two different pathways", () => {
    const bad = crossLinks();
    bad[0] = link("c-ne", [0, -ringOffset], [100, -ringOffset]);
    const found = codes(run(rule, layoutWith([], { crossLinks: bad })));
    expect(found).toContain("cross-link-unjoined");
  });

  it("rejects a pathway that is cut off from the centre", () => {
    const off = pathways();
    off[0] = { ...(off[0] as PathDef), points: [{ x: 20000, z: -20000 }, { x: 20000, z: -HALF }] };
    const found = codes(run(rule, layoutWith([], { pathways: off })));
    expect(found).toContain("pathway-not-at-center");
    expect(found).toContain("network-disconnected");
  });
});

describe("reachability rule", () => {
  const rule = createReachabilityRule();
  const enclosure = (cx: number, cz: number): Placement[] => [
    place("e-n", "wall", box(cx, cz - 3500, 4000, 500)),
    place("e-s", "wall", box(cx, cz + 3500, 4000, 500)),
    place("e-w", "wall", box(cx - 3500, cz, 500, 3000)),
    place("e-e", "wall", box(cx + 3500, cz, 500, 3000)),
  ];

  it("passes with scattered obstacles that leave the ground connected", () => {
    expect(run(rule, layoutWith([place("r", "rock", box(15000, 15000, 1000, 1000))]))).toEqual([]);
  });

  it("reports an enclosed region by its bounding coordinates", () => {
    const errors = run(rule, layoutWith(enclosure(20000, 20000)));
    expect(codes(errors)).toEqual(["unreachable-region"]);
    // Interior is [17000, 23000]; touching cells and 500 mm inflation leave [17750, 22250].
    expect(errors[0]?.message).toContain("(17750, 17750) to (22250, 22250)");
  });

  it("reports each enclosed region separately", () => {
    const l = layoutWith([...enclosure(20000, 20000).map((p) => p), ...enclosure(-20000, 20000).map((p) => ({ ...p, id: `x${p.id}` }))]);
    expect(codes(run(rule, l))).toEqual(["unreachable-region", "unreachable-region"]);
  });

  it("ignores pockets smaller than the agent footprint", () => {
    const tiny = [
      // Interior is 800 mm square, smaller than the 1 m the inflated agent needs.
      place("t-n", "wall", box(20000, 19100, 1500, 500)),
      place("t-s", "wall", box(20000, 20900, 1500, 500)),
      place("t-w", "wall", box(19100, 20000, 500, 900)),
      place("t-e", "wall", box(20900, 20000, 500, 900)),
    ];
    expect(run(rule, layoutWith(tiny))).toEqual([]);
  });

  it("gives the same verdict with a coarse 1 m cell", () => {
    const coarse = { ...arena, reachabilityCellMm: 1000 };
    expect(run(rule, layoutWith([place("r", "rock", box(15000, 15000, 1000, 1000))]), coarse)).toEqual([]);
    expect(codes(run(rule, layoutWith(enclosure(20000, 20000)), coarse))).toEqual(["unreachable-region"]);
  });

  it("fails when the centre is fully blocked", () => {
    const l = layoutWith([place("big", "wall", box(0, 0, 20000, 20000))]);
    expect(codes(run(rule, l))).toEqual(["reachability-no-center"]);
  });
});

describe("budget rule", () => {
  const rule = createBudgetRule();
  const barrels = (n: number): Placement[] =>
    Array.from({ length: n }, (_, i) => place(`b${i}`, "barrel", box(i * 2000, 0, 500, 500)));

  it("accepts a total equal to the budget", () => {
    const tri = registry.get("kenney/barrel")?.triangles ?? 0;
    expect(run(rule, layoutWith(barrels(3)), { ...arena, triangleBudget: tri * 3 })).toEqual([]);
  });

  it("rejects a total over the budget and reports both numbers", () => {
    const tri = registry.get("kenney/barrel")?.triangles ?? 0;
    const errors = run(rule, layoutWith(barrels(3)), { ...arena, triangleBudget: tri * 3 - 1 });
    expect(codes(errors)).toEqual(["triangle-budget-exceeded"]);
    expect(errors[0]?.message).toContain(String(tri * 3));
  });
});
