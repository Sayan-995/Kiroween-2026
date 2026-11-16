import fc from "fast-check";
import { beforeAll, describe, expect, it } from "vitest";
import { LARGE_100, SHOWDOWN_60, SMALL_40, createNobleHasher } from "../src/data/config/index.js";
import {
  createDefaultWallShapeRegistry,
  createDefaultZoneLayoutRegistry,
  createGenerator,
} from "../src/data/generator/index.js";
import { LAYOUT_FORMAT_VERSION, SIDES, createLayoutPrinter, type Layout, type Placement } from "../src/data/layout/index.js";
import type { ValidationError } from "../src/data/layout/result.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import { createLayoutSchema } from "../src/data/schema/index.js";
import type { ArenaConfig } from "../src/ports/arena-config.js";

const hasher = createNobleHasher();
const registry = createAssetRegistry();
const printer = createLayoutPrinter();
const schema = createLayoutSchema({ registry, hasher });
const generator = createGenerator({
  registry,
  hasher,
  layoutSchema: schema,
  wallShapes: createDefaultWallShapeRegistry(),
  zoneLayouts: createDefaultZoneLayoutRegistry(),
});

/** Density counts at other sizes, as in the generator tests. */
function sized(width: number, depth: number): ArenaConfig {
  const preset = Math.max(width, depth) <= 60 ? SMALL_40 : LARGE_100;
  const tight = Math.min(width, depth) < 40;
  return {
    ...preset,
    id: `invalid-${width}x${depth}`,
    size: { width, depth },
    counts: {
      ...preset.counts,
      ...(tight ? { wallFormations: { mode: "absolute", min: 5, max: 7 }, rocks: { mode: "absolute", min: 2, max: 3 } } : {}),
    },
    triangleBudget: 5_000_000,
  };
}

interface Base {
  readonly name: string;
  readonly config: ArenaConfig;
  readonly layout: Layout;
}

// A few base Layouts, generated once and reused by every run.
const bases: Base[] = [];

beforeAll(() => {
  const configs: [string, ArenaConfig, number][] = [
    ["showdown-60", SHOWDOWN_60, 1],
    ["small-40", SMALL_40, 2],
    ["30x30", sized(30, 30), 1],
    ["40x90", sized(40, 90), 1],
  ];
  for (const [name, config, seed] of configs) {
    const r = generator.generate(seed, config);
    if (!r.ok) throw new Error(`base ${name} failed: ${JSON.stringify(r.errors)}`);
    expect(schema.validate(r.value, config)).toEqual([]);
    bases.push({ name, config, layout: r.value });
  }
}, 240_000);

const has = (errors: readonly ValidationError[], pred: (e: ValidationError) => boolean): boolean => errors.some(pred);

type FaultKind =
  | "wrong-hash"
  | "wrong-config-id"
  | "wrong-width"
  | "wrong-depth"
  | "remove-boundary-side"
  | "out-of-bounds"
  | "duplicate-id"
  | "unknown-asset"
  | "scale"
  | "yaw";

const FAULT_KINDS: readonly FaultKind[] = [
  "wrong-hash",
  "wrong-config-id",
  "wrong-width",
  "wrong-depth",
  "remove-boundary-side",
  "out-of-bounds",
  "duplicate-id",
  "unknown-asset",
  "scale",
  "yaw",
];

interface Injected {
  /** True when this error list names the injected fault. */
  readonly named: (errors: readonly ValidationError[]) => boolean;
  /** Set for faults the structural parse reports before the rule chain runs (code `out-of-range`). */
  readonly structural?: (errors: readonly ValidationError[]) => boolean;
  readonly label: string;
}

const placementNamed =
  (code: string, id: string, field: string) =>
  (errors: readonly ValidationError[]): boolean =>
    has(errors, (e) => e.code === code && e.placementId === id && new RegExp(`^placements\\[\\d+\\]\\.${field}$`).test(e.path));

const pathNamed =
  (code: string, path: string) =>
  (errors: readonly ValidationError[]): boolean =>
    has(errors, (e) => e.code === code && e.path === path);

/** Inject the chosen faults into a copy of the Layout. Each per-Placement fault gets its own tree. */
function inject(base: Base, kinds: readonly FaultKind[], start: number, side: (typeof SIDES)[number]) {
  const { layout, config } = base;
  const injected: Injected[] = [];
  let header = layout.header;
  let placements: Placement[] = [...layout.placements];

  const trees = placements.map((p, i) => ({ p, i })).filter((t) => t.p.kind === "tree");
  const tree = (k: number) => trees[(start + k) % trees.length] as { p: Placement; i: number };
  const replace = (i: number, p: Placement): void => {
    placements[i] = p;
  };
  const halfW = (layout.header.arenaSize.width as number) / 2;

  for (const kind of kinds) {
    switch (kind) {
      case "wrong-hash": {
        const h = header.config.hash;
        header = { ...header, config: { ...header.config, hash: (h[0] === "0" ? "1" : "0") + h.slice(1) } };
        injected.push({ label: kind, named: pathNamed("config-hash-mismatch", "header.config.hash") });
        break;
      }
      case "wrong-config-id":
        header = { ...header, config: { ...header.config, id: `${header.config.id}-x` } };
        injected.push({ label: kind, named: pathNamed("config-id-mismatch", "header.config.id") });
        break;
      case "wrong-width": {
        const w = header.arenaSize.width;
        header = { ...header, arenaSize: { ...header.arenaSize, width: w < 199_000 ? w + 1000 : w - 1000 } };
        injected.push({ label: kind, named: pathNamed("size-mismatch", "header.arenaSize.width") });
        break;
      }
      case "wrong-depth": {
        const d = header.arenaSize.depth;
        header = { ...header, arenaSize: { ...header.arenaSize, depth: d < 199_000 ? d + 1000 : d - 1000 } };
        injected.push({ label: kind, named: pathNamed("size-mismatch", "header.arenaSize.depth") });
        break;
      }
      case "remove-boundary-side": {
        const target = placements.find((p) => p.kind === "boundary" && p.id.includes(side));
        if (target === undefined) throw new Error(`no boundary side ${side}`);
        placements = placements.filter((p) => p !== target);
        injected.push({
          label: `${kind}:${side}`,
          named: (errors) => has(errors, (e) => e.code === "boundary-side-missing" && e.message.includes(side)),
        });
        break;
      }
      case "out-of-bounds": {
        const { p, i } = tree(0);
        const x = halfW + 5000;
        replace(i, { ...p, position: { ...p.position, x }, footprint: { type: "circle", cx: x, cz: p.position.z, r: 300 } });
        injected.push({ label: kind, named: placementNamed("footprint-out-of-bounds", p.id, "footprint") });
        break;
      }
      case "unknown-asset": {
        const { p, i } = tree(1);
        replace(i, { ...p, asset: "unknown/asset-xyz" });
        injected.push({ label: kind, named: placementNamed("unknown-asset", p.id, "asset") });
        break;
      }
      case "scale": {
        const { p, i } = tree(2);
        replace(i, { ...p, scale: 101 });
        injected.push({ label: kind, named: placementNamed("scale-out-of-range", p.id, "scale"), structural: placementNamed("out-of-range", p.id, "scale") });
        break;
      }
      case "yaw": {
        const { p, i } = tree(3);
        replace(i, { ...p, yaw: 360 });
        injected.push({ label: kind, named: placementNamed("yaw-out-of-range", p.id, "yaw"), structural: placementNamed("out-of-range", p.id, "yaw") });
        break;
      }
      case "duplicate-id": {
        const { p, i } = tree(4);
        const donor = tree(5).p;
        replace(i, { ...p, id: donor.id });
        injected.push({
          label: kind,
          named: (errors) => has(errors, (e) => e.code === "duplicate-id" && e.placementId === donor.id && /^placements\[\d+\]\.id$/.test(e.path)),
        });
        break;
      }
    }
  }
  return { layout: { ...layout, header, placements } as Layout, injected, config };
}

function expectRejected(result: ReturnType<typeof schema.parse>): readonly ValidationError[] {
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("unreachable");
  // Never a partial Layout.
  expect("value" in result).toBe(false);
  expect(result.errors.length).toBeGreaterThan(0);
  for (const e of result.errors) {
    expect(typeof e.code).toBe("string");
    expect(e.code.length).toBeGreaterThan(0);
    expect(typeof e.path).toBe("string");
  }
  return result.errors;
}

describe("invalid Layout rejection (property)", () => {
  // Feature: showdown-arena-environment, Property 2: Invalid Layouts are rejected with complete, named errors
  // **Validates: Requirements 1.4, 1.5, 1.6, 1.7, 11.2, 11.3, 11.4, 11.5**
  it("rejects injected rule faults and reports every one, named by code and path or Placement id", () => {
    fc.assert(
      fc.property(
        fc.nat(bases.length === 0 ? 3 : bases.length - 1),
        fc.subarray([...FAULT_KINDS], { minLength: 1 }),
        fc.nat(1000),
        fc.constantFrom(...SIDES),
        (baseIndex, kinds, start, side) => {
          const base = bases[baseIndex % bases.length] as Base;
          const { layout, injected, config } = inject(base, kinds, start, side);
          const text = printer.print(layout);

          const parsed = schema.parse(text, config);
          const errors = expectRejected(parsed);
          // A structural fault stops the parse before the rule chain, so then only structural faults are required.
          const structural = injected.filter((f) => f.structural !== undefined);
          const required = structural.length > 0 ? structural.map((f) => ({ label: f.label, named: f.structural as Injected["named"] })) : injected;
          for (const fault of required) {
            expect(fault.named(errors), `${base.name}: ${fault.label} not named in ${JSON.stringify(errors.map((e) => [e.code, e.path]))}`).toBe(true);
          }

          // validate() on the typed Layout names the same faults.
          const validated = schema.validate(layout, config);
          for (const fault of injected) expect(fault.named(validated)).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: showdown-arena-environment, Property 2: Invalid Layouts are rejected with complete, named errors
  // **Validates: Requirements 1.4, 1.5, 1.6, 1.7, 11.2, 11.3, 11.4, 11.5**
  it("reports every dropped required JSON field and unknown field together, with no Layout", () => {
    type Drop = { path: (string | number)[]; label: string; placement?: number };
    fc.assert(
      fc.property(
        fc.nat(bases.length - 1),
        fc.subarray(
          [
            "header.config.hash",
            "header.config.id",
            "header.boundary",
            "header.arenaSize.width",
            "header.zones",
            "header.coordinateConvention",
            "placement.asset",
            "placement.position",
            "placement.kind",
            "unknown-header-field",
          ],
          { minLength: 1 },
        ),
        fc.nat(1000),
        (baseIndex, picks, start) => {
          const base = bases[baseIndex % bases.length] as Base;
          const json = JSON.parse(printer.print(base.layout)) as {
            header: Record<string, unknown>;
            placements: Record<string, unknown>[];
          };
          const expected: { code: string; path: string; id?: string }[] = [];
          let k = 0;
          for (const pick of picks) {
            if (pick === "unknown-header-field") {
              json.header.extraField = 1;
              expected.push({ code: "unknown-field", path: "header.extraField" });
            } else if (pick.startsWith("placement.")) {
              const idx = (start + k) % json.placements.length;
              k += 1;
              const field = pick.slice("placement.".length);
              const id = json.placements[idx]?.id as string;
              delete json.placements[idx]?.[field];
              expected.push({ code: "field-missing", path: `placements[${idx}].${field}`, id });
            } else {
              const parts = pick.split(".");
              let obj: Record<string, unknown> = json as unknown as Record<string, unknown>;
              for (const part of parts.slice(0, -1)) obj = obj[part] as Record<string, unknown>;
              delete obj[parts[parts.length - 1] as string];
              expected.push({ code: "field-missing", path: pick });
            }
          }
          const errors = expectRejected(schema.parse(JSON.stringify(json), base.config));
          for (const want of expected) {
            expect(
              has(errors, (e) => e.code === want.code && e.path === want.path && (want.id === undefined || e.placementId === want.id)),
              `${base.name}: ${want.code} ${want.path} not in ${JSON.stringify(errors.map((e) => [e.code, e.path]))}`,
            ).toBe(true);
          }
        },
      ),
      { numRuns: 100 },
    );
  });

  // Feature: showdown-arena-environment, Property 2: Invalid Layouts are rejected with complete, named errors
  // **Validates: Requirements 1.4, 1.5, 1.6, 1.7, 11.2, 11.3, 11.4, 11.5**
  it("rejects an unsupported format version and names header.formatVersion", () => {
    fc.assert(
      fc.property(
        fc.nat(bases.length - 1),
        fc.oneof(
          fc.integer({ min: -5, max: 50 }).filter((v) => v !== LAYOUT_FORMAT_VERSION),
          fc.string({ maxLength: 8 }),
        ),
        (baseIndex, version) => {
          const base = bases[baseIndex % bases.length] as Base;
          const json = JSON.parse(printer.print(base.layout)) as { header: Record<string, unknown> };
          json.header.formatVersion = version;
          const errors = expectRejected(schema.parse(JSON.stringify(json), base.config));
          expect(has(errors, (e) => e.code === "unsupported-format-version" && e.path === "header.formatVersion")).toBe(true);
        },
      ),
      { numRuns: 100 },
    );
  });
});
