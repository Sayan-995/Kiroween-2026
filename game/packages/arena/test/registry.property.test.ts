import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { AssetEntry } from "../src/data/registry/types.js";
import { validateRegistry } from "../src/data/registry/validate.js";
import type { FileProbe } from "../src/ports/file-probe.js";

const ASSET_ROOT = "assets";
const CREDITS_PATH = "CREDITS.md";
const LICENCE = "CC0 1.0";

type EmptyField =
  | "pack"
  | "sourcePath"
  | "format"
  | "license"
  | "placementKinds"
  | "material.baseColorTexture"
  | "material.tint"
  | "material.dominantColor"
  | "dependencies[0]";

const EMPTY_FIELDS: readonly EmptyField[] = [
  "pack",
  "sourcePath",
  "format",
  "license",
  "placementKinds",
  "material.baseColorTexture",
  "material.tint",
  "material.dominantColor",
  "dependencies[0]",
];

type EntryDefect =
  | { readonly type: "none" }
  | { readonly type: "empty"; readonly field: EmptyField; readonly blank: string }
  | { readonly type: "missing-source" }
  | { readonly type: "missing-dep" }
  | { readonly type: "duplicate" };

const entryDefectArb: fc.Arbitrary<EntryDefect> = fc.oneof(
  fc.constant<EntryDefect>({ type: "none" }),
  fc.record({
    type: fc.constant("empty" as const),
    field: fc.constantFrom(...EMPTY_FIELDS),
    blank: fc.constantFrom("", " ", "   ", "\t"),
  }),
  fc.constant<EntryDefect>({ type: "missing-source" }),
  fc.constant<EntryDefect>({ type: "missing-dep" }),
  fc.constant<EntryDefect>({ type: "duplicate" }),
);

type CreditsDefect = "ok" | "file-missing" | "drop-licence" | "drop-packs";

const scenarioArb = fc.record({
  defects: fc.array(entryDefectArb, { minLength: 0, maxLength: 8 }),
  credits: fc.constantFrom<CreditsDefect>("ok", "file-missing", "drop-licence", "drop-packs"),
  packCount: fc.integer({ min: 1, max: 4 }),
  dropMask: fc.array(fc.boolean(), { minLength: 4, maxLength: 4 }),
});

const join = (a: string, b: string): string => (a === "" ? b : `${a}/${b}`);

function cleanEntry(i: number, pack: string): AssetEntry {
  return {
    id: `asset-${i}`,
    kind: "model",
    pack,
    sourcePath: `${pack}/model-${i}.glb`,
    format: "GLB",
    license: "CC0-1.0",
    dependencies: [`tex-${i}.png`],
    placementKinds: ["tree"],
    triangles: 100,
    defaultScale: 1,
    scaleJitter: 0,
    material: {
      baseColorTexture: `tex-${i}.png`,
      baseColorSpace: "srgb",
      tint: "#ffffff",
      dominantColor: "#336699",
      doubleSided: false,
    },
  };
}

function applyEmpty(e: AssetEntry, field: EmptyField, blank: string): AssetEntry {
  switch (field) {
    case "pack":
      return { ...e, pack: blank };
    case "sourcePath":
      return { ...e, sourcePath: blank };
    case "format":
      return { ...e, format: blank as AssetEntry["format"] };
    case "license":
      return { ...e, license: blank as AssetEntry["license"] };
    case "placementKinds":
      return { ...e, placementKinds: [] };
    case "material.baseColorTexture":
      return { ...e, material: { ...e.material, baseColorTexture: blank } };
    case "material.tint":
      return { ...e, material: { ...e.material, tint: blank } };
    case "material.dominantColor":
      return { ...e, material: { ...e.material, dominantColor: blank } };
    case "dependencies[0]":
      return { ...e, dependencies: [blank] };
  }
}

describe("validateRegistry", () => {
  // Feature: showdown-arena-environment, Property 20: Registry validation reports every defect
  // **Validates: Requirements 15.1, 15.3, 15.5, 15.6**
  it("Feature: showdown-arena-environment, Property 20: Registry validation reports every defect", () => {
    fc.assert(
      fc.property(scenarioArb, ({ defects, credits, packCount, dropMask }) => {
        const packs = Array.from({ length: packCount }, (_, k) => `Pack-${k}-Z`);
        const existing = new Set<string>();
        const entries: AssetEntry[] = [];
        const expected: string[] = [];
        const key = (code: string, id: string, path: string): string => `${code}|${id}|${path}`;

        defects.forEach((defect, i) => {
          const clean = cleanEntry(i, packs[i % packs.length] as string);
          const base = clean.sourcePath.slice(0, clean.sourcePath.lastIndexOf("/"));
          // Every clean file exists; defects below point at paths that are absent.
          existing.add(join(ASSET_ROOT, clean.sourcePath));
          existing.add(join(ASSET_ROOT, join(base, "tex-" + i + ".png")));

          let entry = clean;
          switch (defect.type) {
            case "empty":
              entry = applyEmpty(clean, defect.field, defect.blank);
              expected.push(key("empty-field", clean.id, defect.field));
              break;
            case "missing-source": {
              const sourcePath = `${clean.pack}/absent-${i}.glb`;
              entry = { ...clean, sourcePath };
              expected.push(key("missing-file", clean.id, join(ASSET_ROOT, sourcePath)));
              break;
            }
            case "missing-dep": {
              entry = { ...clean, dependencies: [`absent-${i}.png`] };
              expected.push(
                key("missing-file", clean.id, join(ASSET_ROOT, join(base, `absent-${i}.png`))),
              );
              break;
            }
            default:
              break;
          }
          entries.push(entry);
          if (defect.type === "duplicate") {
            entries.push(clean);
            expected.push(key("duplicate-id", clean.id, "id"));
          }
        });

        let creditsText: string | undefined;
        if (credits === "file-missing") {
          creditsText = undefined;
          expected.push(key("credits-missing", "", CREDITS_PATH));
        } else {
          const dropped = credits === "drop-packs" ? dropMask : [false, false, false, false];
          const named = packs.filter((_, k) => !dropped[k]);
          packs.forEach((p, k) => {
            if (dropped[k]) expected.push(key("credits-pack-missing", "", CREDITS_PATH));
            void p;
          });
          const hasLicence = credits !== "drop-licence";
          if (!hasLicence) expected.push(key("credits-licence-missing", "", CREDITS_PATH));
          creditsText = `${named.join("\n")}\n${hasLicence ? LICENCE : "public"}\n`;
        }

        const probe: FileProbe = {
          exists: (p) => existing.has(p),
          readText: (p) => (p === CREDITS_PATH ? creditsText : undefined),
        };

        const result = validateRegistry(entries, {
          probe,
          assetRoot: ASSET_ROOT,
          creditsPath: CREDITS_PATH,
          requiredPacks: packs,
          requiredLicence: LICENCE,
        });

        if (expected.length === 0) {
          expect(result.ok).toBe(true);
          return;
        }
        expect(result.ok).toBe(false);
        if (result.ok) return;

        // Exactly one error per defect, all entries checked.
        expect(result.errors.length).toBe(expected.length);
        const actual = result.errors.map((e) => key(e.code, e.assetId, e.path)).sort();
        expect(actual).toEqual([...expected].sort());

        // Each message names the asset id (when there is one) and the field or path.
        for (const e of result.errors) {
          if (e.assetId !== "") expect(e.message).toContain(e.assetId);
          if (e.code !== "duplicate-id") expect(e.message).toContain(e.path);
        }
      }),
      { numRuns: 200 },
    );
  });
});
