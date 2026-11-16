import { describe, expect, it } from "vitest";
import { SHOWDOWN_60, SMALL_40, createNobleHasher, resolve } from "../config/index.js";
import type { ZoneLayoutResult } from "../generator/registries/index.js";
import { buildHeader, verifyHeader } from "./header.js";
import { createLayoutParser } from "./parser.js";
import { createLayoutPrinter } from "./printer.js";
import type { Layout } from "./types.js";

const hasher = createNobleHasher();
const arena = resolve(SHOWDOWN_60, hasher);
const zoneLayout: ZoneLayoutResult = {
  zones: [{ name: "center", id: "z0", shape: { type: "circle", cx: 0, cz: 0, r: 9000 } }],
  pathways: [{ id: "p0", points: [{ x: 0, z: 0 }, { x: 0, z: -20000 }], width: 4000, side: "north" }],
  crossLinks: [],
};

function makeLayout(): Layout {
  const header = buildHeader(arena, zoneLayout, { topHeight: 3000, thickness: 500 }, { enabled: true, tintRange: 0.2 });
  return { header, placements: [], hidingAreas: [] };
}

describe("buildHeader", () => {
  it("records size in mm, config id and hash, convention and version", () => {
    const h = makeLayout().header;
    expect(h.arenaSize).toEqual({ width: arena.widthMm, depth: arena.depthMm });
    expect(h.config).toEqual({ id: arena.configId, hash: arena.configHash });
    expect(h.formatVersion).toBe(1);
    expect(h.coordinateConvention).toBe("x-east,z-south,y-up,metres");
    expect(h.zones).toBe(zoneLayout.zones);
    expect(h.pathways).toBe(zoneLayout.pathways);
    expect(h.boundary).toEqual({ topHeight: 3000, thickness: 500 });
  });

  it("prints size in metres and keeps config after arenaSize, then round-trips", () => {
    const text = createLayoutPrinter().print(makeLayout());
    const doc = JSON.parse(text) as { header: Record<string, unknown> };
    const keys = Object.keys(doc.header);
    expect(keys.slice(0, 3)).toEqual(["formatVersion", "arenaSize", "config"]);
    expect(doc.header.arenaSize).toEqual({ width: arena.widthMm / 1000, depth: arena.depthMm / 1000 });
    const parsed = createLayoutParser().parse(text);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(createLayoutPrinter().print(parsed.value)).toBe(text);
  });
});

describe("verifyHeader", () => {
  it("accepts a matching header", () => {
    expect(verifyHeader(makeLayout(), arena)).toEqual([]);
  });

  it("reports config-hash-mismatch", () => {
    const l = makeLayout();
    const bad: Layout = { ...l, header: { ...l.header, config: { ...l.header.config, hash: "0".repeat(64) } } };
    expect(verifyHeader(bad, arena).map((e) => e.code)).toEqual(["config-hash-mismatch"]);
  });

  it("reports size mismatch against another config", () => {
    const other = resolve(SMALL_40, hasher);
    const codes = verifyHeader(makeLayout(), other).map((e) => e.code);
    expect(codes).toContain("size-mismatch");
    expect(codes).toContain("config-hash-mismatch");
  });

  it("reports missing fields by path", () => {
    const l = makeLayout();
    const broken = { ...l, header: { ...l.header, config: { id: "", hash: "" }, arenaSize: undefined } } as unknown as Layout;
    const errors = verifyHeader(broken, arena);
    const paths = errors.map((e) => e.path);
    expect(paths).toContain("header.arenaSize");
    expect(paths).toContain("header.config.id");
    expect(paths).toContain("header.config.hash");
    expect(errors.every((e) => e.code === "field-missing")).toBe(true);
  });
});
