import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { createFootprintQuery } from "../src/data/footprint/footprint-query.js";
import { COORDINATE_CONVENTION, KINDS, LAYOUT_FORMAT_VERSION, ZONE_NAMES } from "../src/data/layout/index.js";
import type { Layout } from "../src/data/layout/index.js";

// Feature: showdown-arena-environment, Property 8: Footprint_Query rejects invalid arguments
// **Validates: Requirements 5.8, 11.9**

const layout = {
  header: {
    formatVersion: LAYOUT_FORMAT_VERSION,
    arenaSize: { width: 60_000, depth: 60_000 },
    config: { id: "test", hash: "0" },
    coordinateConvention: COORDINATE_CONVENTION,
    groundVariation: { enabled: false, tintRange: 0 },
    boundary: { topHeight: 2000, thickness: 500 },
    zones: [],
    pathways: [],
    crossLinks: [],
  },
  placements: [
    {
      id: "p1",
      kind: KINDS[0],
      asset: "a",
      position: { x: 0, y: 0, z: 0 },
      yaw: 0,
      scale: 1,
      zone: ZONE_NAMES[0],
      footprint: { type: "circle", cx: 0, cz: 0, r: 1000 },
    },
  ],
  hidingAreas: [{ id: "h1", cluster: "c1", footprint: { type: "circle", cx: 0, cz: 0, r: 1000 } }],
} as unknown as Layout;

const query = createFootprintQuery(layout);

const validNames = new Set<string>([...KINDS, ...ZONE_NAMES, "hiding"]);
const badName = fc.oneof(
  fc.constant(undefined),
  fc.constant(null),
  fc.string().filter((s) => !validNames.has(s)),
);
const nonFinite = fc.constantFrom(Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY);
const finite = fc.integer({ min: -100_000, max: 100_000 });
const badNumber = fc.oneof(nonFinite, fc.constant(undefined as unknown as number));

/** The call must not throw and must return ok:false naming the argument, with no value. */
function expectRejected(call: () => unknown, argument: string | readonly string[]): void {
  let result: any;
  expect(() => {
    result = call();
  }).not.toThrow();
  expect(result.ok).toBe(false);
  expect("value" in result).toBe(false);
  expect(result.errors.length).toBeGreaterThan(0);
  const names = typeof argument === "string" ? [argument] : argument;
  for (const e of result.errors) {
    expect(names).toContain(e.argument);
    expect(e.message.length).toBeGreaterThan(0);
  }
}

describe("Footprint_Query rejects invalid arguments", () => {
  it("Feature: showdown-arena-environment, Property 8: Footprint_Query rejects invalid arguments", () => {
    fc.assert(
      fc.property(
        badName,
        badName,
        finite,
        finite,
        fc.integer({ min: 1, max: 100_000 }),
        fc.integer({ min: 1, max: 100_000 }),
        badNumber,
        badNumber,
        fc.boolean(),
        (kind, zone, x, z, dx, dz, badA, badB, useX) => {
          expectRejected(() => query.byKind(kind as unknown as string), "kind");
          expectRejected(() => query.byZone(zone as unknown as string), "zone");

          // min greater than max on at least one axis
          expectRejected(
            () => query.byRegion({ x: x + dx, z }, { x, z: z + dz }),
            ["min", "max", "region"],
          );
          expectRejected(
            () => query.byRegion({ x, z: z + dz }, { x: x + dx, z }),
            ["min", "max", "region"],
          );

          // non-finite coordinates in the region
          expectRejected(
            () => query.byRegion({ x: useX ? badA : x, z: useX ? z : badA }, { x: x + dx, z: z + dz }),
            "min",
          );
          expectRejected(
            () => query.byRegion({ x, z }, { x: useX ? badB : x + dx, z: useX ? z + dz : badB }),
            "max",
          );

          // non-finite coordinates in the point
          const point = { x: useX ? badA : x, z: useX ? z : badA };
          expectRejected(() => query.atPoint(point), "point");
          expectRejected(() => query.isHiddenAt(point), "point");
        },
      ),
      { numRuns: 200 },
    );
  });
});
