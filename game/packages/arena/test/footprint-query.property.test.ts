import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { shapeOps, type PrimitiveShape, type Shape } from "../src/data/geometry/index.js";
import { createFootprintQuery } from "../src/data/footprint/footprint-query.js";
import {
  COORDINATE_CONVENTION,
  KINDS,
  LAYOUT_FORMAT_VERSION,
  ZONE_NAMES,
  type HidingArea,
  type Kind,
  type Layout,
  type Placement,
  type ZoneName,
} from "../src/data/layout/index.js";

// Feature: showdown-arena-environment, Property 7: Footprint_Query matches a brute-force model
// **Validates: Requirements 11.8, 11.10, 11.11, 11.12, 16.3**

interface Model {
  readonly id: string;
  readonly kind: string;
  readonly zone?: ZoneName;
  readonly role: "blocking" | "hiding";
  readonly shape: Shape;
}

interface Scenario {
  readonly layout: Layout;
  readonly kindProbe: string;
  readonly zoneProbe: ZoneName;
  readonly region: { min: { x: number; z: number }; max: { x: number; z: number } };
  readonly points: readonly { x: number; z: number }[];
}

const sizeMm = fc.integer({ min: 30_000, max: 200_000 });

function shapeArb(halfW: number, halfD: number): fc.Arbitrary<PrimitiveShape> {
  const cx = fc.integer({ min: -halfW, max: halfW });
  const cz = fc.integer({ min: -halfD, max: halfD });
  const rect = fc.record({
    type: fc.constant("rect" as const),
    cx,
    cz,
    halfW: fc.integer({ min: 0, max: 8_000 }),
    halfD: fc.integer({ min: 0, max: 8_000 }),
    yawDeg: fc.integer({ min: -720, max: 720 }),
  });
  const circle = fc.record({
    type: fc.constant("circle" as const),
    cx,
    cz,
    r: fc.integer({ min: 0, max: 8_000 }),
  });
  return fc.oneof(rect, circle);
}

function anyShapeArb(halfW: number, halfD: number): fc.Arbitrary<Shape> {
  const prim = shapeArb(halfW, halfD);
  const compound = fc.record({
    type: fc.constant("compound" as const),
    parts: fc.array(prim, { minLength: 1, maxLength: 3 }),
  });
  return fc.oneof(prim, prim, compound);
}

const scenarioArb: fc.Arbitrary<Scenario> = fc
  .record({ width: sizeMm, depth: sizeMm })
  .chain(({ width, depth }) => {
    const hw = Math.floor(width / 2);
    const hd = Math.floor(depth / 2);
    const shapes = anyShapeArb(hw, hd);
    const placementArb = fc.record({
      kind: fc.constantFrom(...KINDS),
      zone: fc.option(fc.constantFrom(...ZONE_NAMES), { nil: undefined }),
      footprint: fc.option(shapes, { nil: undefined }),
    });
    const point = fc.record({ x: fc.integer({ min: -hw, max: hw }), z: fc.integer({ min: -hd, max: hd }) });
    return fc.record({
      width: fc.constant(width),
      depth: fc.constant(depth),
      placements: fc.array(placementArb, { maxLength: 25 }),
      hiding: fc.array(shapes, { maxLength: 4 }),
      kindProbe: fc.constantFrom<string>(...KINDS, "hiding"),
      zoneProbe: fc.constantFrom(...ZONE_NAMES),
      // Region as centre + half extents, so the box is an exact integer rect.
      regionC: point,
      regionH: fc.record({ x: fc.integer({ min: 0, max: 20_000 }), z: fc.integer({ min: 0, max: 20_000 }) }),
      points: fc.array(point, { minLength: 1, maxLength: 8 }),
      useCenters: fc.boolean(),
      idSeed: fc.integer({ min: 0, max: 1_000_000 }),
    });
  })
  .map((s): Scenario => {
    // Ids are unique but not in insertion order.
    const placements: Placement[] = s.placements.map((p, i) => {
      const id = `p${String((i * 7919 + s.idSeed) % 100_003).padStart(6, "0")}-${i}`;
      return {
        id,
        kind: p.kind,
        asset: "a",
        position: { x: 0, y: 0, z: 0 },
        yaw: 0,
        scale: 1,
        ...(p.zone !== undefined ? { zone: p.zone } : {}),
        ...(p.footprint !== undefined ? { footprint: p.footprint } : {}),
      };
    });
    const hidingAreas: HidingArea[] = s.hiding.map((footprint, i) => ({
      id: `h${i}`,
      cluster: `c${String((i * 31 + s.idSeed) % 997).padStart(4, "0")}-${i}`,
      footprint,
    }));
    const layout: Layout = {
      header: {
        formatVersion: LAYOUT_FORMAT_VERSION,
        arenaSize: { width: s.width, depth: s.depth },
        config: { id: "t", hash: "h" },
        coordinateConvention: COORDINATE_CONVENTION,
        groundVariation: { enabled: false, tintRange: 0 },
        boundary: { topHeight: 1000, thickness: 500 },
        zones: [],
        pathways: [],
        crossLinks: [],
      },
      placements,
      hidingAreas,
    };
    const pts = [...s.points];
    if (s.useCenters) {
      // Shape centres exercise boundary and interior hits.
      for (const p of placements) {
        const f = p.footprint;
        if (f === undefined) continue;
        const first = f.type === "compound" ? f.parts[0]! : f;
        pts.push({ x: first.cx, z: first.cz });
      }
    }
    return {
      layout,
      kindProbe: s.kindProbe,
      zoneProbe: s.zoneProbe,
      region: {
        min: { x: s.regionC.x - s.regionH.x, z: s.regionC.z - s.regionH.z },
        max: { x: s.regionC.x + s.regionH.x, z: s.regionC.z + s.regionH.z },
      },
      points: pts,
    };
  });

function buildModel(layout: Layout): { blocking: Model[]; hiding: Model[] } {
  const blocking: Model[] = [];
  for (const p of layout.placements) {
    if (p.footprint === undefined) continue;
    blocking.push({
      id: p.id,
      kind: p.kind,
      ...(p.zone !== undefined ? { zone: p.zone } : {}),
      role: "blocking",
      shape: p.footprint,
    });
  }
  const hiding: Model[] = layout.hidingAreas.map((h) => ({
    id: `hide:${h.cluster}`,
    kind: "hiding",
    zone: "bush_cluster",
    role: "hiding",
    shape: h.footprint,
  }));
  return { blocking, hiding };
}

const byId = (a: Model, b: Model): number => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

const summarize = (records: readonly Model[]): string[] =>
  records.map((r) => `${r.id}|${r.kind}|${r.zone ?? ""}|${r.role}`);

function unwrap<T>(r: { ok: true; value: T } | { ok: false; errors: unknown }): T {
  if (!r.ok) throw new Error(`query failed: ${JSON.stringify(r.errors)}`);
  return r.value;
}

describe("Feature: showdown-arena-environment, Property 7: Footprint_Query matches a brute-force model", () => {
  it("byKind, byZone, byRegion and atPoint equal a brute-force scan, sorted by id, and are repeatable", () => {
    fc.assert(
      fc.property(scenarioArb, (sc) => {
        const query = createFootprintQuery(sc.layout);
        const { blocking, hiding } = buildModel(sc.layout);

        // byKind
        const kindExpected = (sc.kindProbe === "hiding" ? hiding : blocking.filter((r) => r.kind === sc.kindProbe))
          .slice()
          .sort(byId);
        const kindGot = unwrap(query.byKind(sc.kindProbe));
        expect(summarize(kindGot)).toEqual(summarize(kindExpected));
        if (kindExpected.length === 0) expect(kindGot).toEqual([]);

        // byZone
        const zoneExpected = blocking.filter((r) => r.zone === sc.zoneProbe).sort(byId);
        const zoneGot = unwrap(query.byZone(sc.zoneProbe));
        expect(summarize(zoneGot)).toEqual(summarize(zoneExpected));
        if (zoneExpected.length === 0) expect(zoneGot).toEqual([]);

        // byRegion: the box is an axis-aligned rect, touching counts as overlap.
        const { min, max } = sc.region;
        const box: Shape = {
          type: "rect",
          cx: (min.x + max.x) / 2,
          cz: (min.z + max.z) / 2,
          halfW: (max.x - min.x) / 2,
          halfD: (max.z - min.z) / 2,
          yawDeg: 0,
        };
        const regionExpected = blocking.filter((r) => shapeOps.overlaps(r.shape, box)).sort(byId);
        const regionGot = unwrap(query.byRegion(min, max));
        expect(summarize(regionGot)).toEqual(summarize(regionExpected));

        // atPoint
        const pointResults = sc.points.map((p) => {
          const expected = blocking.filter((r) => shapeOps.contains(r.shape, p.x, p.z)).sort(byId);
          const got = unwrap(query.atPoint(p));
          expect(summarize(got)).toEqual(summarize(expected));
          return got;
        });

        // Repeated queries give identical results.
        expect(unwrap(query.byKind(sc.kindProbe))).toEqual(kindGot);
        expect(unwrap(query.byZone(sc.zoneProbe))).toEqual(zoneGot);
        expect(unwrap(query.byRegion(min, max))).toEqual(regionGot);
        sc.points.forEach((p, i) => {
          expect(unwrap(query.atPoint(p))).toEqual(pointResults[i]);
        });
      }),
      { numRuns: 200 },
    );
  });

  it("returns an empty list when nothing matches", () => {
    const layout: Layout = {
      header: {
        formatVersion: LAYOUT_FORMAT_VERSION,
        arenaSize: { width: 40_000, depth: 60_000 },
        config: { id: "t", hash: "h" },
        coordinateConvention: COORDINATE_CONVENTION,
        groundVariation: { enabled: false, tintRange: 0 },
        boundary: { topHeight: 1000, thickness: 500 },
        zones: [],
        pathways: [],
        crossLinks: [],
      },
      placements: [],
      hidingAreas: [],
    };
    const q = createFootprintQuery(layout);
    const kind: Kind = "rock";
    expect(unwrap(q.byKind(kind))).toEqual([]);
    expect(unwrap(q.byKind("hiding"))).toEqual([]);
    expect(unwrap(q.byZone("center"))).toEqual([]);
    expect(unwrap(q.byRegion({ x: 0, z: 0 }, { x: 10, z: 10 }))).toEqual([]);
    expect(unwrap(q.atPoint({ x: 0, z: 0 }))).toEqual([]);
  });
});
