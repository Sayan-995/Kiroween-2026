import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { ResolvedArena } from '../data/config/resolve.js';
import type { Result } from '../data/layout/result.js';
import type { Layout } from '../data/layout/types.js';
import type { AssetRegistry } from '../data/registry/types.js';
import type { LayoutSchemaApi } from '../data/schema/layout-schema.js';
import type { AssetError } from '../ports/asset-error.js';
import type { FileSink } from '../ports/file-sink.js';
import type { Hasher } from '../ports/hasher.js';
import type { AssetLoader, LoadedAsset } from './asset-loader.js';
import { prepareMaterials } from './export-materials.js';
import type { ExportConfig, ExportError, ExportReport, Exporter } from './exporter-types.js';
import { ensureFileReader } from './file-reader-shim.js';
import { countGlb, measureContributors, normalizeGlb } from './glb-normalize.js';
import { createSceneBuilder } from './scene-builder.js';
import type { BuildError, SceneBuilder } from './scene-builder-types.js';

export interface ExporterDeps {
  readonly registry: AssetRegistry;
  /** The resolved config that produced the Layouts this exporter serves. */
  readonly arena: ResolvedArena;
  readonly layoutSchema: LayoutSchemaApi;
  /** Content identity of texture files, so equal files are embedded once. */
  readonly hasher: Hasher;
  /** Default: a Scene_Builder made from `registry`, `arena` and `layoutSchema`. */
  readonly sceneBuilder?: SceneBuilder;
}

const TOP_CONTRIBUTORS = 3;

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

const fail = (...errors: ExportError[]): Result<ExportReport, ExportError> => ({ ok: false, errors });

function assetFailure(e: AssetError): ExportError {
  return {
    code: e.code === 'missing-texture' ? 'missing-texture' : 'missing-asset',
    assetId: e.assetId,
    ...(e.file !== undefined ? { file: e.file } : {}),
    message: e.message,
  };
}

function buildFailure(e: BuildError): ExportError {
  return {
    code: e.code === 'triangle-budget-exceeded' ? 'triangle-budget-exceeded' : e.code === 'layout-invalid' ? 'layout-invalid' : 'build-failed',
    message: e.message,
    ...(e.path !== undefined ? { path: e.path } : {}),
    ...(e.placementId !== undefined ? { placementId: e.placementId } : {}),
    ...(e.assetId !== undefined ? { assetId: e.assetId } : {}),
    ...(e.file !== undefined ? { file: e.file } : {}),
    ...(e.topKinds !== undefined ? { topKinds: e.topKinds } : {}),
    ...(e.triangles !== undefined ? { triangles: e.triangles } : {}),
    ...(e.budget !== undefined ? { budget: e.budget } : {}),
  };
}

/** Factory. Holds only its arguments, so exporters never share state. */
export function createExporter(deps: ExporterDeps): Exporter {
  const { registry, arena, layoutSchema, hasher } = deps;
  const sceneBuilder = deps.sceneBuilder ?? createSceneBuilder({ registry, arena, layoutSchema });

  async function run(
    layout: Layout,
    loader: AssetLoader,
    sink: FileSink,
    targetPath: string,
    config: ExportConfig | undefined,
  ): Promise<Result<ExportReport, ExportError>> {
    const missing: ExportError[] = [];
    const need = (value: unknown, argument: string): void => {
      if (value === null || value === undefined) {
        missing.push({ code: 'missing-argument', argument, message: `The ${argument} argument is missing.` });
      }
    };
    need(layout, 'layout');
    need(loader, 'loader');
    need(sink, 'sink');
    need(targetPath, 'targetPath');
    if (missing.length > 0) return fail(...missing);

    const maxBytes = config?.maxBytes ?? arena.glbSizeLimitBytes;
    if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
      return fail({
        code: 'invalid-config',
        message: `maxBytes must be a non-negative integer, got ${String(maxBytes)}.`,
      });
    }

    // Stage 1: validate before any asset is loaded.
    const schemaErrors = layoutSchema.validate(layout);
    if (schemaErrors.length > 0) {
      return fail(
        ...schemaErrors.map((e) => ({
          code: 'layout-invalid' as const,
          message: `${e.code}: ${e.message}`,
          path: e.path,
          ...(e.placementId !== undefined ? { placementId: e.placementId } : {}),
        })),
      );
    }

    // Stage 2: build through the Scene_Builder. The wrapper keeps every load result for the later stages.
    const loaded = new Map<string, LoadedAsset>();
    const assetErrors = new Map<string, AssetError>();
    const tracking: AssetLoader = {
      async load(assetId) {
        const result = await loader.load(assetId);
        if (result.ok) loaded.set(assetId, result.value);
        else for (const e of result.errors) assetErrors.set(`${e.assetId}\u0000${e.code}\u0000${e.file ?? ''}`, e);
        return result;
      },
    };
    const built = await sceneBuilder.build(layout, tracking);

    // The Scene_Builder skips a missing tree or plant model, but an export must not drop Placements.
    if (assetErrors.size > 0) {
      return fail(
        ...[...assetErrors.values()]
          .sort((a, b) => cmp(a.assetId, b.assetId) || cmp(a.file ?? '', b.file ?? '') || cmp(a.code, b.code))
          .map(assetFailure),
      );
    }
    if (!built.ok) return fail(...built.errors.map(buildFailure));
    if (built.diagnostics.length > 0) {
      return fail(
        ...built.diagnostics.map((d) => ({
          code: d.code === 'unknown-asset' ? ('missing-asset' as const) : ('build-failed' as const),
          message: d.message,
          ...(d.assetId !== undefined ? { assetId: d.assetId } : {}),
          ...(d.placementId !== undefined ? { placementId: d.placementId } : {}),
        })),
      );
    }

    // Stage 3: export. One material per asset, texture slots cleared, Placement extras on the nodes.
    const assetOfPlacement = new Map<string, string>();
    for (const p of layout.placements) assetOfPlacement.set(p.id, p.asset);
    const prepared = prepareMaterials(built.scene, { registry, hasher, assetOfPlacement, loaded });
    if (prepared.errors.length > 0) {
      return fail(...[...prepared.errors].sort((a, b) => cmp(a.assetId ?? '', b.assetId ?? '') || cmp(a.file ?? '', b.file ?? '')));
    }

    let raw: Uint8Array;
    try {
      ensureFileReader();
      const result = await new GLTFExporter().parseAsync([...built.scene.children], {
        binary: true,
        onlyVisible: true,
        includeCustomExtensions: false,
      });
      if (!(result instanceof ArrayBuffer)) throw new Error('GLTFExporter did not return binary output');
      raw = new Uint8Array(result);
    } catch (error) {
      return fail({ code: 'export-failed', message: `GLB export failed: ${describe(error)}` });
    }

    // Stage 4: normalise.
    let normalized;
    try {
      normalized = await normalizeGlb(raw, prepared.specs);
    } catch (error) {
      return fail({ code: 'export-failed', message: `GLB normalisation failed: ${describe(error)}` });
    }
    const bytes = normalized.bytes;

    // Stage 5: size limit.
    if (bytes.byteLength > maxBytes) {
      const contributors = measureContributors(normalized.document, assetOfPlacement, prepared.specs).slice(0, TOP_CONTRIBUTORS);
      return fail({
        code: 'size-limit-exceeded',
        limit: maxBytes,
        actualBytes: bytes.byteLength,
        contributors,
        message: `Arena GLB is ${bytes.byteLength} bytes, over the limit of ${maxBytes}. Largest contributors: ${contributors
          .map((c) => `${c.assetId} ${c.bytes}`)
          .join(', ')}.`,
      });
    }

    // Stage 6: one atomic write.
    try {
      await sink.writeAtomic(targetPath, bytes);
    } catch (error) {
      return fail({ code: 'write-failed', message: `Writing ${targetPath} failed: ${describe(error)}`, file: targetPath });
    }

    const counts = countGlb(normalized.document);
    return {
      ok: true,
      value: {
        triangles: built.stats.triangles,
        meshes: counts.meshes,
        nodes: counts.nodes,
        materials: counts.materials,
        bytes: bytes.byteLength,
      },
    };
  }

  return {
    export: (layout, loader, sink, targetPath, config) => run(layout, loader, sink, targetPath, config),
  };
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
