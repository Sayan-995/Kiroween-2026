import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHOWDOWN_60, createNobleHasher, resolve as resolveConfig } from "../src/data/config/index.js";
import { createLayoutParser } from "../src/data/layout/index.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";
import { createLayoutSchema } from "../src/data/schema/layout-schema.js";
import { createExporter } from "../src/render/exporter.js";
import { createNodeAssetLoader } from "../src/render/node-asset-loader.js";
import type { FileSink } from "../src/ports/file-sink.js";

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), "..");

describe("shipped arena.glb", () => {
  it("regenerating from the shipped default Layout gives bytes identical to the shipped file", async () => {
    const hasher = createNobleHasher();
    const registry = createAssetRegistry();
    const exporter = createExporter({
      registry,
      arena: resolveConfig(SHOWDOWN_60, hasher),
      layoutSchema: createLayoutSchema({ registry, hasher }),
      hasher,
    });
    const parsed = createLayoutParser().parse(readFileSync(resolve(pkg, "data/default-layout.json"), "utf8"));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    let written: Uint8Array | undefined;
    const sink: FileSink = {
      async writeAtomic(_path, bytes) {
        written = bytes;
      },
    };
    const result = await exporter.export(
      parsed.value,
      createNodeAssetLoader({ registry, assetRoot: resolve(pkg, "assets") }),
      sink,
      "arena.glb",
    );
    expect(result.ok).toBe(true);
    expect(written).toBeDefined();
    expect(Buffer.from(written!).equals(readFileSync(resolve(pkg, "data/arena.glb")))).toBe(true);
  }, 120_000);
});
