import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { ASSET_ENTRIES, KENNEY_PACK, NATURE_PACK } from "../src/data/registry/entries.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import { validateRegistry } from "../src/data/registry/validate.js";
import type { FileProbe } from "../src/ports/file-probe.js";

const registry = createAssetRegistry();
const entries = registry.list();

const GOOD_CREDITS = `Packs: ${KENNEY_PACK}, ${NATURE_PACK}. Licence: CC0 1.0`;

/** In-memory probe: every referenced file exists unless listed in `absent`. */
function fakeProbe(opts: { absent?: readonly string[]; credits?: string | undefined } = {}): FileProbe {
  const absent = new Set(opts.absent ?? []);
  return {
    exists: (p) => !absent.has(p),
    readText: (p) => (p === "CREDITS.md" ? ("credits" in opts ? opts.credits : GOOD_CREDITS) : undefined),
  };
}

const baseOptions = (probe: FileProbe) => ({
  probe,
  assetRoot: "assets",
  creditsPath: "CREDITS.md",
  requiredPacks: [KENNEY_PACK, NATURE_PACK],
});

function hex(c: string): [number, number, number] {
  return [
    parseInt(c.slice(1, 3), 16),
    parseInt(c.slice(3, 5), 16),
    parseInt(c.slice(5, 7), 16),
  ];
}

describe("registry content", () => {
  it("has no snow, character, coin or trap asset", () => {
    const banned = /snow|character|coin|trap/i;
    for (const e of entries) {
      expect(banned.test(e.id), e.id).toBe(false);
      expect(banned.test(e.sourcePath), e.sourcePath).toBe(false);
    }
  });

  it("gives every bush a green dominant colour", () => {
    const bushes = entries.filter((e) => e.placementKinds.includes("bush"));
    expect(bushes.length).toBeGreaterThan(0);
    for (const b of bushes) {
      const [r, g, bl] = hex(b.material.dominantColor);
      expect(g, b.id).toBeGreaterThan(r);
      expect(g, b.id).toBeGreaterThan(bl);
    }
  });

  it("has at least three wall segment types, longest at least twice the shortest", () => {
    const lengths = entries
      .filter((e) => e.placementKinds.includes("wall"))
      .map((e) => {
        expect(e.footprintHint?.type, e.id).toBe("rect");
        return e.footprintHint?.type === "rect" ? e.footprintHint.halfWMm * 2 : 0;
      });
    expect(lengths.length).toBeGreaterThanOrEqual(3);
    expect(Math.max(...lengths)).toBeGreaterThanOrEqual(2 * Math.min(...lengths));
  });
});

describe("validateRegistry with a fake probe", () => {
  it("passes when all files and credits exist", () => {
    expect(validateRegistry(ASSET_ENTRIES, baseOptions(fakeProbe())).ok).toBe(true);
  });

  it("reports a missing file with asset id and path", () => {
    const first = entries.find((e) => e.kind === "model");
    if (first === undefined) throw new Error("no model entry");
    const path = `assets/${first.sourcePath}`;
    const r = validateRegistry(ASSET_ENTRIES, baseOptions(fakeProbe({ absent: [path] })));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.code === "missing-file" && e.assetId === first.id && e.path === path)).toBe(true);
    }
  });

  it("reports a missing credits file", () => {
    const r = validateRegistry(ASSET_ENTRIES, baseOptions(fakeProbe({ credits: undefined })));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.code)).toContain("credits-missing");
  });

  it("reports a missing pack name and a missing licence statement", () => {
    const r = validateRegistry(ASSET_ENTRIES, baseOptions(fakeProbe({ credits: `Only ${KENNEY_PACK}` })));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      const codes = r.errors.map((e) => e.code);
      expect(codes).toContain("credits-pack-missing");
      expect(codes).toContain("credits-licence-missing");
      expect(r.errors.filter((e) => e.code === "credits-pack-missing")).toHaveLength(1);
    }
  });

  it("reports duplicate ids and empty fields", () => {
    const first = ASSET_ENTRIES[0];
    if (first === undefined) throw new Error("no entries");
    const bad = [first, first, { ...first, id: "x/empty", pack: "" }];
    const r = validateRegistry(bad, baseOptions(fakeProbe()));
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.errors.some((e) => e.code === "duplicate-id" && e.assetId === first.id)).toBe(true);
      expect(r.errors.some((e) => e.code === "empty-field" && e.path === "pack" && e.assetId === "x/empty")).toBe(true);
    }
  });
});

describe("validateRegistry against the real assets folder", () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const probe: FileProbe = {
    exists: (p) => existsSync(p),
    readText: (p) => (existsSync(p) ? readFileSync(p, "utf8") : undefined),
  };
  const options = {
    probe,
    assetRoot: resolve(root, "assets").replace(/\\/g, "/"),
    creditsPath: resolve(root, "CREDITS.md").replace(/\\/g, "/"),
    requiredPacks: [KENNEY_PACK, NATURE_PACK],
  };

  it("passes for the shipped registry, assets and CREDITS.md", () => {
    const r = validateRegistry(ASSET_ENTRIES, options);
    expect(r.ok ? [] : r.errors.map((e) => e.message)).toEqual([]);
  });

  it("fails when the credits path is wrong", () => {
    const r = validateRegistry(ASSET_ENTRIES, { ...options, creditsPath: options.creditsPath + ".missing" });
    expect(r.ok).toBe(false);
  });
});
