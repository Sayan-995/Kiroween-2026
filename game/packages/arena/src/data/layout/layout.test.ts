import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  KINDS,
  createLayoutParser,
  createLayoutPrinter,
  metresToMm,
  mmToMetresString,
  plainNumberString,
  type Layout,
  type Placement,
} from "./index.js";

const parser = createLayoutParser();
const printer = createLayoutPrinter();

function sampleLayout(): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: 60000, depth: 40500 },
      config: { id: "showdown-60", hash: "abc123" },
      coordinateConvention: "x-east,z-south,y-up,metres",
      seed: 7,
      groundVariation: { enabled: true, tintRange: 0.25 },
      boundary: { topHeight: 1000, thickness: 2000 },
      zones: [{ name: "center", id: "center", shape: { type: "circle", cx: 0, cz: 0, r: 9000 } }],
      pathways: [{ id: "p-n", points: [{ x: 0, z: -9000 }, { x: 0, z: -30000 }], width: 4000, side: "north" }],
      crossLinks: [],
    },
    placements: [
      {
        id: "b",
        kind: "bush",
        asset: "nature/Bush_Common",
        position: { x: -14500, y: 0, z: 9250 },
        yaw: 120,
        scale: 0.9,
        group: "cluster-03",
        zone: "bush_cluster",
      },
      {
        id: "a",
        kind: "wall",
        asset: "wall",
        position: { x: 1, y: 0, z: -1 },
        yaw: 0,
        scale: 1,
        footprint: { type: "rect", cx: 1, cz: -1, halfW: 1500, halfD: 250, yawDeg: 45 },
      },
    ],
    hidingAreas: [
      {
        id: "hide:cluster-03",
        cluster: "cluster-03",
        footprint: { type: "compound", parts: [{ type: "circle", cx: -14500, cz: 9250, r: 800 }] },
      },
    ],
  };
}

describe("units", () => {
  it("converts metres to millimetres exactly", () => {
    expect(metresToMm(14.5)).toBe(14500);
    expect(metresToMm(-0.001)).toBe(-1);
    expect(metresToMm(0.1)).toBe(100);
    expect(metresToMm(1.0005)).toBeUndefined();
    expect(metresToMm(0.0001)).toBeUndefined();
  });

  it("prints millimetres with at most three digits and no exponent", () => {
    expect(mmToMetresString(0)).toBe("0");
    expect(mmToMetresString(-1)).toBe("-0.001");
    expect(mmToMetresString(9250)).toBe("9.25");
    expect(mmToMetresString(60000)).toBe("60");
  });

  it("expands exponent notation", () => {
    expect(plainNumberString(1e-7)).toBe("0.0000001");
    expect(plainNumberString(1.5e-7)).toBe("0.00000015");
    expect(plainNumberString(1e21)).toBe("1000000000000000000000");
    expect(plainNumberString(0.9)).toBe("0.9");
  });
});

describe("LayoutPrinter", () => {
  it("uses fixed key order, sorted placements and one trailing newline", () => {
    const text = printer.print(sampleLayout());
    expect(text.endsWith("}\n")).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text.indexOf('"a"')).toBeLessThan(text.indexOf('"b"'));
    const keys = Object.keys(JSON.parse(text) as object);
    expect(keys).toEqual(["header", "placements", "hidingAreas"]);
    const header = Object.keys((JSON.parse(text) as { header: object }).header);
    expect(header).toEqual([
      "formatVersion",
      "arenaSize",
      "config",
      "coordinateConvention",
      "seed",
      "groundVariation",
      "boundary",
      "zones",
      "pathways",
      "crossLinks",
    ]);
    const placement = (JSON.parse(text) as { placements: object[] }).placements[1];
    expect(Object.keys(placement as object)).toEqual([
      "id",
      "kind",
      "asset",
      "position",
      "yaw",
      "scale",
      "group",
      "zone",
    ]);
    expect(/[eE][+-]?\d/.test(text.replace(/"[^"]*"/g, ""))).toBe(false);
  });

  it("prints equivalent layouts to identical bytes", () => {
    const layout = sampleLayout();
    const reversed: Layout = { ...layout, placements: [...layout.placements].reverse() };
    expect(printer.print(reversed)).toBe(printer.print(layout));
  });
});

describe("LayoutParser", () => {
  it("round-trips the sample layout", () => {
    const text = printer.print(sampleLayout());
    const parsed = parser.parse(text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value.header.arenaSize).toEqual({ width: 60000, depth: 40500 });
    expect(printer.print(parsed.value)).toBe(text);
  });

  it("names an unsupported format version", () => {
    const doc = JSON.parse(printer.print(sampleLayout())) as { header: { formatVersion: number } };
    doc.header.formatVersion = 2;
    const result = parser.parse(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]?.code).toBe("unsupported-format-version");
    expect(result.errors[0]?.message).toContain("2");
  });

  it("reports missing header fields by path", () => {
    const doc = JSON.parse(printer.print(sampleLayout())) as {
      header: { arenaSize?: unknown; config?: { hash?: unknown } };
    };
    delete doc.header.arenaSize;
    delete doc.header.config?.hash;
    const result = parser.parse(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const paths = result.errors.map((e) => e.path);
    expect(paths).toContain("header.arenaSize");
    expect(paths).toContain("header.config.hash");
    expect(result.errors.every((e) => e.code === "field-missing")).toBe(true);
  });

  it("returns every error with placement id and path, and no partial layout", () => {
    const doc = JSON.parse(printer.print(sampleLayout())) as { placements: Record<string, unknown>[] };
    const [first, second] = doc.placements as [Record<string, unknown>, Record<string, unknown>];
    first["yaw"] = 360;
    second["scale"] = 0;
    second["extra"] = 1;
    (second["position"] as Record<string, unknown>)["x"] = 1.0005;
    const result = parser.parse(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect("value" in result).toBe(false);
    const byPath = new Map(result.errors.map((e) => [e.path, e]));
    expect(byPath.get("placements[0].yaw")).toMatchObject({ code: "out-of-range", placementId: "a" });
    expect(byPath.get("placements[1].scale")).toMatchObject({ code: "out-of-range", placementId: "b" });
    expect(byPath.get("placements[1].extra")).toMatchObject({ code: "unknown-field" });
    expect(byPath.get("placements[1].position.x")).toMatchObject({ code: "decimal-precision" });
    expect(result.errors).toHaveLength(4);
  });

  it("rejects invalid JSON text", () => {
    const result = parser.parse("{");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]?.code).toBe("invalid-json");
  });

  it("rejects too many fractional digits in the header", () => {
    const doc = JSON.parse(printer.print(sampleLayout())) as { header: { arenaSize: { width: number } } };
    doc.header.arenaSize.width = 60.0001;
    const result = parser.parse(JSON.stringify(doc));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatchObject({ code: "decimal-precision", path: "header.arenaSize.width" });
  });
});

const mmArb = fc.integer({ min: -100000, max: 100000 });
const shapeArb = fc.oneof(
  fc.record({ type: fc.constant("circle" as const), cx: mmArb, cz: mmArb, r: fc.integer({ min: 0, max: 5000 }) }),
  fc.record({
    type: fc.constant("rect" as const),
    cx: mmArb,
    cz: mmArb,
    halfW: fc.integer({ min: 0, max: 5000 }),
    halfD: fc.integer({ min: 0, max: 5000 }),
    yawDeg: fc.integer({ min: 0, max: 359 }),
  }),
);
const idArb = fc.string({ minLength: 1, maxLength: 12 });
const placementArb: fc.Arbitrary<Placement> = fc.record(
  {
    id: idArb,
    kind: fc.constantFrom(...KINDS),
    asset: fc.string({ minLength: 1, maxLength: 20 }),
    position: fc.record({ x: mmArb, y: mmArb, z: mmArb }),
    yaw: fc.double({ min: 0, max: 359.999, noNaN: true }),
    scale: fc.double({ min: 1e-9, max: 100, noNaN: true }),
    group: idArb,
    zone: fc.constantFrom("center", "pathway", "bush_cluster", "wall_formation", "spawn_edge" as const),
    footprint: shapeArb,
  },
  { requiredKeys: ["id", "kind", "asset", "position", "yaw", "scale"] },
) as fc.Arbitrary<Placement>;

describe("round trip property", () => {
  it("parse(print(layout)) prints back to identical bytes", () => {
    fc.assert(
      fc.property(fc.array(placementArb, { maxLength: 8 }), (placements) => {
        const unique = [...new Map(placements.map((p) => [p.id, p])).values()];
        const layout: Layout = { ...sampleLayout(), placements: unique };
        const text = printer.print(layout);
        const parsed = parser.parse(text);
        expect(parsed.ok).toBe(true);
        if (!parsed.ok) return;
        const again = printer.print(parsed.value);
        expect(again).toBe(text);
        const reparsed = parser.parse(again);
        expect(reparsed.ok && reparsed.value).toEqual(parsed.value);
      }),
      { numRuns: 100 },
    );
  });
});
