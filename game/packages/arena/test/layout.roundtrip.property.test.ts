import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { PrimitiveShape, Shape } from "../src/data/geometry/index.js";
import {
  COORDINATE_CONVENTION,
  KINDS,
  LAYOUT_FORMAT_VERSION,
  SIDES,
  ZONE_NAMES,
  createLayoutParser,
  createLayoutPrinter,
  type HidingArea,
  type Layout,
  type PathDef,
  type Placement,
  type ZoneDef,
} from "../src/data/layout/index.js";

/** Plain-prototype records, so strict equality against parsed objects holds. */
const rec = ((model: object, constraints?: object): unknown =>
  fc.record(model as never, { ...constraints, noNullPrototype: true } as never)) as unknown as typeof fc.record;

const parser = createLayoutParser();
const printer = createLayoutPrinter();

// Millimetre values are integers, so they are exact decimals of at most 3 fractional digits in metres.
const coordMm = fc.integer({ min: -200_000, max: 200_000 });
const lengthMm = fc.integer({ min: 0, max: 100_000 });
const positiveMm = fc.integer({ min: 1, max: 100_000 });

const idArb = fc.string({ minLength: 1, maxLength: 12 });

const rectArb: fc.Arbitrary<PrimitiveShape> = rec({
  type: fc.constant("rect" as const),
  cx: coordMm,
  cz: coordMm,
  halfW: lengthMm,
  halfD: lengthMm,
  yawDeg: fc.integer({ min: -720, max: 720 }),
});

const circleArb: fc.Arbitrary<PrimitiveShape> = rec({
  type: fc.constant("circle" as const),
  cx: coordMm,
  cz: coordMm,
  r: lengthMm,
});

const primitiveArb = fc.oneof(rectArb, circleArb);

const compoundArb: fc.Arbitrary<Shape> = rec({
  type: fc.constant("compound" as const),
  parts: fc.array(primitiveArb, { minLength: 1, maxLength: 4 }),
});

const shapeArb: fc.Arbitrary<Shape> = fc.oneof(rectArb, circleArb, compoundArb);

const sideArb = fc.constantFrom(...SIDES);
const zoneNameArb = fc.constantFrom(...ZONE_NAMES);

const pathArb: fc.Arbitrary<PathDef> = rec(
    {
      id: idArb,
      points: fc.array(rec({ x: coordMm, z: coordMm }), { minLength: 2, maxLength: 5 }),
      width: positiveMm,
      side: sideArb,
    },
    { requiredKeys: ["id", "points", "width"] },
  );

const zoneArb: fc.Arbitrary<ZoneDef> = rec({ name: zoneNameArb, id: idArb, shape: shapeArb });

const hidingAreaArb: fc.Arbitrary<HidingArea> = rec({ id: idArb, cluster: idArb, footprint: shapeArb });

// Yaw in [0, 360) and scale in (0, 100], as quarter degrees and hundredths so they print without exponents.
const yawArb = fc.integer({ min: 0, max: 1439 }).map((q) => q / 4);
const scaleArb = fc.integer({ min: 1, max: 10_000 }).map((h) => h / 100);

const placementBodyArb = rec(
  {
    kind: fc.constantFrom(...KINDS),
    asset: fc.string({ minLength: 1, maxLength: 24 }),
    position: rec({ x: coordMm, y: fc.integer({ min: -10_000, max: 50_000 }), z: coordMm }),
    yaw: yawArb,
    scale: scaleArb,
    group: fc.string({ minLength: 1, maxLength: 12 }),
    zone: zoneNameArb,
    footprint: shapeArb,
  },
  { requiredKeys: ["kind", "asset", "position", "yaw", "scale"] },
);

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const placementsArb: fc.Arbitrary<Placement[]> = fc
  .uniqueArray(idArb, { maxLength: 12 })
  .chain((ids) =>
    fc.tuple(...ids.map(() => placementBodyArb)).map((bodies) =>
      ids.map((id, i): Placement => ({ id, ...bodies[i]! })),
    ),
  );

const headerArb = rec(
  {
    formatVersion: fc.constant(LAYOUT_FORMAT_VERSION),
    arenaSize: rec({ width: positiveMm, depth: positiveMm }),
    config: rec({ id: fc.string({ minLength: 1, maxLength: 64 }), hash: fc.string({ minLength: 1, maxLength: 64 }) }),
    coordinateConvention: fc.constant(COORDINATE_CONVENTION),
    seed: fc.integer({ min: 0, max: 4_294_967_295 }),
    groundVariation: rec({
      enabled: fc.boolean(),
      tintRange: fc.integer({ min: 0, max: 1000 }).map((t) => t / 1000),
    }),
    boundary: rec({ topHeight: lengthMm, thickness: positiveMm }),
    zones: fc.array(zoneArb, { maxLength: 4 }),
    pathways: fc.array(pathArb, { maxLength: 4 }),
    crossLinks: fc.array(pathArb, { maxLength: 4 }),
  },
  { requiredKeys: ["formatVersion", "arenaSize", "config", "coordinateConvention", "groundVariation", "boundary", "zones", "pathways", "crossLinks"] },
);

/** Structurally valid Layout whose placements are already in canonical (id ascending) order. */
const layoutArb: fc.Arbitrary<Layout> = rec({
    header: headerArb,
    placements: placementsArb,
    hidingAreas: fc.array(hidingAreaArb, { maxLength: 4 }),
  })
  .map((l): Layout => ({
    header: l.header,
    placements: [...l.placements].sort((a, b) => byCodeUnit(a.id, b.id)),
    hidingAreas: l.hidingAreas,
  }));

function mustParse(text: string): Layout {
  const result = parser.parse(text);
  if (!result.ok) throw new Error(`parse failed: ${JSON.stringify(result.errors)}`);
  return result.value;
}

/** Text with every JSON string literal removed, so ids cannot look like exponents. */
const withoutStrings = (text: string): string => text.replace(/"(?:[^"\\]|\\.)*"/g, '""');

describe("layout print and parse round trip (property)", () => {
  // Feature: showdown-arena-environment, Property 1: Layout print and parse round trip
  it("parse(print(l)) equals l and print is canonical", () => {
    fc.assert(
      fc.property(layoutArb, (layout) => {
        const text = printer.print(layout);
        const parsed = mustParse(text);

        // Round trip: deep equality with the original.
        expect(parsed).toStrictEqual(layout);

        // Canonical: re-printing the parsed Layout is byte-identical.
        expect(printer.print(parsed)).toBe(text);

        // Exactly one trailing newline.
        expect(text.endsWith("\n")).toBe(true);
        expect(text.endsWith("\n\n")).toBe(false);

        // No exponent notation in any number.
        expect(withoutStrings(text)).not.toMatch(/\d[eE][+-]?\d/);

        // Placements printed in ascending id order.
        const ids = (JSON.parse(text) as { placements: { id: string }[] }).placements.map((p) => p.id);
        expect(ids).toStrictEqual([...ids].sort(byCodeUnit));
      }),
      { numRuns: 100 },
    );
  });

  // Feature: showdown-arena-environment, Property 1: Layout print and parse round trip
  it("Layouts that differ only in placement order print identical bytes", () => {
    fc.assert(
      fc.property(
        layoutArb.chain((layout) =>
          fc.tuple(fc.constant(layout), fc.shuffledSubarray([...layout.placements], {
            minLength: layout.placements.length,
            maxLength: layout.placements.length,
          })),
        ),
        ([layout, shuffled]) => {
          const reordered: Layout = { ...layout, placements: shuffled };
          const text = printer.print(layout);
          expect(printer.print(reordered)).toBe(text);
          // Parsing the reordered print yields the canonical (sorted) Layout.
          expect(mustParse(printer.print(reordered))).toStrictEqual(layout);
        },
      ),
      { numRuns: 100 },
    );
  });
});
