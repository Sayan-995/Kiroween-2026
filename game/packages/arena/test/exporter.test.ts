import { WebIO } from "@gltf-transform/core";
import { describe, expect, it } from "vitest";
import { createExporter } from "../src/render/exporter.js";
import { createFakeAssetLoader, createMemoryFileSink } from "../src/render/fake-asset-loader.js";
import type { AssetLoader } from "../src/render/asset-loader.js";
import { createSceneBuilder } from "../src/render/scene-builder.js";
import { ARENA_GLB_GENERATOR } from "../src/render/glb-normalize.js";
import type { Layout } from "../src/data/layout/types.js";
import { arena, hasher, layoutSchema, registry, validLayout } from "./support/valid-layout.js";

const TARGET = "out/arena.glb";
const GROUPS = ["ground", "boundary", "walls", "bushes", "trees", "cover", "plants"];

const exporter = (over: Partial<typeof arena> = {}) =>
  createExporter({ registry, arena: { ...arena, ...over }, layoutSchema, hasher });

describe("createExporter", () => {
  it("writes one self-contained GLB and reports counts that match the Scene_Builder", async () => {
    const layout = validLayout();
    const loader = createFakeAssetLoader({ registry });
    const sink = createMemoryFileSink();
    const result = await exporter().export(layout, loader, sink, TARGET);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const bytes = sink.files.get(TARGET) as Uint8Array;
    expect(result.value.bytes).toBe(bytes.byteLength);

    const built = await createSceneBuilder({ registry, arena, layoutSchema }).build(layout, createFakeAssetLoader({ registry }));
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(result.value.triangles).toBe(built.stats.triangles);
    expect(result.value.meshes).toBe(built.stats.meshes);
    for (const n of Object.values(result.value)) expect(Number.isInteger(n) && n >= 0).toBe(true);

    const io = new WebIO();
    const json = (await io.binaryToJSON(bytes)).json;
    expect(json.asset.generator).toBe(ARENA_GLB_GENERATOR);
    expect((json.buffers ?? []).every((b) => b.uri === undefined)).toBe(true);
    expect((json.images ?? []).length).toBeGreaterThan(0);
    expect((json.images ?? []).every((i) => i.bufferView !== undefined && i.uri === undefined)).toBe(true);

    const doc = await io.readBinary(bytes);
    const root = doc.getRoot();
    expect(root.getDefaultScene()?.listChildren().map((n) => n.getName())).toEqual(GROUPS);
    for (const m of root.listMaterials()) {
      expect(m.getEmissiveTexture()).toBeNull();
      expect(m.getOcclusionTexture()).toBeNull();
      expect(m.getMetallicRoughnessTexture()).toBeNull();
    }
    const ids = new Set(
      root.listNodes().flatMap((n) => {
        const extras = n.getExtras() as Record<string, unknown>;
        expect(extras["footprint"]).toBeUndefined();
        return typeof extras["placementId"] === "string" ? [extras["placementId"], extras["kind"]] : [];
      }),
    );
    for (const p of layout.placements) expect(ids.has(p.id)).toBe(true);
    const walls = root.listNodes().find((n) => n.getName() === "walls");
    expect(walls?.listChildren().map((n) => n.getName()).length).toBe(10);
  });

  it("produces identical bytes for two exports of the same input", async () => {
    const layout = validLayout();
    const sinkA = createMemoryFileSink();
    const sinkB = createMemoryFileSink();
    await exporter().export(layout, createFakeAssetLoader({ registry }), sinkA, TARGET);
    await exporter().export(layout, createFakeAssetLoader({ registry }), sinkB, TARGET);
    expect(sinkA.files.get(TARGET)).toBeDefined();
    expect(Buffer.from(sinkA.files.get(TARGET) as Uint8Array).equals(Buffer.from(sinkB.files.get(TARGET) as Uint8Array))).toBe(true);
  });

  it("rejects an invalid Layout before loading any asset", async () => {
    const layout = validLayout();
    const bad: Layout = { ...layout, placements: layout.placements.filter((p) => p.kind !== "tree") };
    const loader = createFakeAssetLoader({ registry });
    const sink = createMemoryFileSink();
    const result = await exporter().export(bad, loader, sink, TARGET);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.every((e) => e.code === "layout-invalid")).toBe(true);
    expect(loader.loadCount.size).toBe(0);
    expect(sink.files.size).toBe(0);
  });

  it("fails with the triangle budget error and writes nothing", async () => {
    const sink = createMemoryFileSink();
    const result = await exporter({ triangleBudget: 100 }).export(validLayout(), createFakeAssetLoader({ registry }), sink, TARGET);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const e = result.errors[0];
      expect(e?.code).toBe("triangle-budget-exceeded");
      expect(e?.budget).toBe(100);
      expect(e?.topKinds?.length).toBeGreaterThan(0);
      expect(e?.topKinds?.length).toBeLessThanOrEqual(3);
    }
    expect(sink.files.size).toBe(0);
  });

  it("fails with the size error: limit, actual size and three largest contributors", async () => {
    const sink = createMemoryFileSink();
    const result = await exporter().export(validLayout(), createFakeAssetLoader({ registry }), sink, TARGET, { maxBytes: 1000 });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const e = result.errors[0];
    expect(e?.code).toBe("size-limit-exceeded");
    expect(e?.limit).toBe(1000);
    expect(e?.actualBytes).toBeGreaterThan(1000);
    const c = e?.contributors ?? [];
    expect(c).toHaveLength(3);
    for (let i = 1; i < c.length; i += 1) {
      const a = c[i - 1] as { assetId: string; bytes: number };
      const b = c[i] as { assetId: string; bytes: number };
      expect(a.bytes > b.bytes || (a.bytes === b.bytes && a.assetId < b.assetId)).toBe(true);
    }
    expect(sink.files.size).toBe(0);
  });

  it("uses the config size limit by default", async () => {
    const sink = createMemoryFileSink();
    const result = await exporter({ glbSizeLimitBytes: 500 }).export(validLayout(), createFakeAssetLoader({ registry }), sink, TARGET);
    expect(result.ok === false && result.errors[0]?.limit).toBe(500);
    expect(sink.files.size).toBe(0);
  });

  it("fails naming the asset when a tree model is missing", async () => {
    const layout = validLayout();
    const tree = layout.placements.find((p) => p.kind === "tree")?.asset as string;
    const sink = createMemoryFileSink();
    const loader = createFakeAssetLoader({ registry, missingModels: new Set([tree]) });
    const result = await exporter().export(layout, loader, sink, TARGET);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.map((e) => [e.code, e.assetId])).toContainEqual(["missing-asset", tree]);
    expect(sink.files.size).toBe(0);
  });

  it("fails naming the asset and file when a texture file is missing", async () => {
    const layout = validLayout();
    const plant = layout.placements.find((p) => p.kind === "plant")?.asset as string;
    const sink = createMemoryFileSink();
    const loader = createFakeAssetLoader({ registry, missingTextures: new Map([[plant, "leaf.png"]]) });
    const result = await exporter().export(layout, loader, sink, TARGET);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual(expect.objectContaining({ code: "missing-texture", assetId: plant, file: "leaf.png" }));
    expect(sink.files.size).toBe(0);
  });

  it("fails when a loaded asset lacks its base colour file", async () => {
    const base = createFakeAssetLoader({ registry });
    const loader: AssetLoader = {
      async load(id) {
        const r = await base.load(id);
        return r.ok ? { ok: true, value: { root: r.value.root, textureFiles: new Map() } } : r;
      },
    };
    const sink = createMemoryFileSink();
    const result = await exporter().export(validLayout(), loader, sink, TARGET);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.every((e) => e.code === "missing-texture" && e.assetId !== undefined && e.file !== undefined)).toBe(true);
    }
    expect(sink.files.size).toBe(0);
  });

  it("reports a write failure and a missing argument", async () => {
    const failing = { async writeAtomic(): Promise<void> { throw new Error("disk full"); } };
    const result = await exporter().export(validLayout(), createFakeAssetLoader({ registry }), failing, TARGET);
    expect(result.ok === false && result.errors[0]?.code).toBe("write-failed");

    const missing = await exporter().export(undefined as unknown as Layout, createFakeAssetLoader({ registry }), createMemoryFileSink(), TARGET);
    expect(missing.ok === false && missing.errors[0]?.argument).toBe("layout");
  });

  it("gives the same bytes for a Layout exported alone or after another export", async () => {
    const layout = validLayout();
    const shared = exporter();
    const alone = createMemoryFileSink();
    await exporter().export(layout, createFakeAssetLoader({ registry }), alone, TARGET);
    const other: Layout = { ...layout, placements: layout.placements.filter((p) => !p.id.startsWith("plant-79")) };
    await shared.export(other, createFakeAssetLoader({ registry }), createMemoryFileSink(), "x.glb");
    const after = createMemoryFileSink();
    await shared.export(layout, createFakeAssetLoader({ registry }), after, TARGET);
    expect(Buffer.from(after.files.get(TARGET) as Uint8Array).equals(Buffer.from(alone.files.get(TARGET) as Uint8Array))).toBe(true);
  });
});
