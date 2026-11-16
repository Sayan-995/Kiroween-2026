import { BufferGeometry, Float32BufferAttribute, Group, Mesh, Object3D, type Material } from 'three';
import type { ResolvedArena } from '../data/config/resolve.js';
import type { Layout, Placement } from '../data/layout/types.js';
import { planScene, SCENE_GROUP_NAMES, type ScenePlanNode } from '../data/plan/index.js';
import type { AssetEntry, AssetRegistry } from '../data/registry/types.js';
import type { LayoutSchemaApi } from '../data/schema/layout-schema.js';
import type { AssetError } from '../ports/asset-error.js';
import type { AssetLoader, LoadedAsset } from './asset-loader.js';
import type {
  BuildError,
  BuildResult,
  Diagnostic,
  KindTriangles,
  SceneBuilder,
  SceneStats,
} from './scene-builder-types.js';

export interface SceneBuilderDeps {
  readonly registry: AssetRegistry;
  /** The resolved config that produced the Layouts this builder serves. */
  readonly arena: ResolvedArena;
  readonly layoutSchema: LayoutSchemaApi;
  /** Height of box wall segments in millimetres. The registry has no wall height. Default 2000. */
  readonly wallHeightMm?: number;
}

const DEFAULT_WALL_HEIGHT_MM = 2000;
const MM_PER_M = 1000;
const SIDE_NAMES = ['north', 'south', 'west', 'east'] as const;
type SideName = (typeof SIDE_NAMES)[number];

/** Kinds whose missing model is skipped with a diagnostic. */
function isSkippableKind(kind: string): boolean {
  return kind === 'tree' || kind === 'rock' || kind === 'plant' || kind === 'decoration' || kind === 'bush';
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function describeAssetError(e: AssetError): string {
  return e.file === undefined ? `${e.assetId}: ${e.message}` : `${e.assetId} (${e.file}): ${e.message}`;
}

function firstMesh(root: Object3D): Mesh | undefined {
  let found: Mesh | undefined;
  root.traverse((o) => {
    if (found === undefined && (o as Mesh).isMesh === true) found = o as Mesh;
  });
  return found;
}

function triangleCount(geometry: BufferGeometry): number {
  const count = geometry.index?.count ?? geometry.getAttribute('position').count;
  return Math.floor(count / 3);
}

/**
 * Deterministic fraction in [0, 1] from a tile centre in millimetres. Integer arithmetic only,
 * so the same Layout always gives the same tint.
 */
function tintFraction(xMm: number, zMm: number): number {
  const mix = (Math.abs(Math.round(xMm)) % 9973) * 31 + (Math.abs(Math.round(zMm)) % 9967) * 17 + (xMm < 0 ? 5 : 0) + (zMm < 0 ? 11 : 0);
  return (mix % 1001) / 1000;
}

/** Side of a boundary box from its footprint centre. North and south boxes also cover the corners. */
function boundarySide(cx: number, cz: number, arena: ResolvedArena): SideName {
  if (cz < -arena.halfDepthMm) return 'north';
  if (cz > arena.depthMm - arena.halfDepthMm) return 'south';
  return cx < 0 ? 'west' : 'east';
}

function rectOf(p: Placement): { cx: number; cz: number; halfW: number; halfD: number; yawDeg: number } | undefined {
  const f = p.footprint;
  return f !== undefined && f.type === 'rect' ? f : undefined;
}

/** Factory. Holds only its arguments, so builders never share state. */
export function createSceneBuilder(deps: SceneBuilderDeps): SceneBuilder {
  const { registry, arena, layoutSchema } = deps;
  const wallHeightMm = deps.wallHeightMm ?? DEFAULT_WALL_HEIGHT_MM;

  async function build(layout: Layout, loader: AssetLoader): Promise<BuildResult> {
    const missing: BuildError[] = [];
    if (layout === null || layout === undefined) {
      missing.push({ code: 'missing-argument', argument: 'layout', message: 'The layout argument is missing.' });
    }
    if (loader === null || loader === undefined) {
      missing.push({ code: 'missing-argument', argument: 'loader', message: 'The loader argument is missing.' });
    }
    if (missing.length > 0) return { ok: false, errors: missing };

    const schemaErrors = layoutSchema.validate(layout);
    if (schemaErrors.length > 0) {
      return {
        ok: false,
        errors: schemaErrors.map((e) => ({
          code: 'layout-invalid' as const,
          message: `${e.code}: ${e.message}`,
          path: e.path,
          ...(e.placementId !== undefined ? { placementId: e.placementId } : {}),
        })),
      };
    }

    const errors: BuildError[] = [];
    const diagnostics: Diagnostic[] = [];
    const { groundVariation } = layout.header;
    if (groundVariation.enabled && !(groundVariation.tintRange >= 0 && groundVariation.tintRange <= 1)) {
      errors.push({
        code: 'invalid-tint-range',
        path: 'header.groundVariation.tintRange',
        message: `Ground tint range ${String(groundVariation.tintRange)} is outside 0 to 1.`,
      });
    }

    // Formations that cannot be built are dropped before planning.
    const badFormations = new Map<string, Diagnostic>();
    const segmentCount = new Map<string, number>();
    for (const p of layout.placements) {
      if (p.kind !== 'wall' || p.group === undefined || p.group === '') continue;
      segmentCount.set(p.group, (segmentCount.get(p.group) ?? 0) + 1);
      if (registry.get(p.asset) === undefined && !badFormations.has(p.group)) {
        badFormations.set(p.group, {
          code: 'formation-unknown-segment',
          formation: p.group,
          assetId: p.asset,
          message: `Formation ${p.group} skipped: segment type ${p.asset} is not in the asset registry.`,
        });
      }
    }
    for (const [formation, n] of segmentCount) {
      if (n < 2 && !badFormations.has(formation)) {
        badFormations.set(formation, {
          code: 'formation-too-small',
          formation,
          message: `Formation ${formation} skipped: it has ${n} segment(s), at least 2 are needed.`,
        });
      }
    }

    for (const formation of [...badFormations.keys()].sort(cmp)) {
      diagnostics.push(badFormations.get(formation) as Diagnostic);
    }

    const kept: Placement[] = [];
    for (const p of layout.placements) {
      if (p.kind === 'wall' && p.group !== undefined && badFormations.has(p.group)) continue;
      if (registry.get(p.asset) === undefined && !(p.kind === 'wall' && (p.group === undefined || p.group === ''))) {
        if (p.kind === 'ground' || p.kind === 'boundary') {
          errors.push({
            code: 'unknown-asset',
            placementId: p.id,
            assetId: p.asset,
            message: `Asset ${p.asset} of ${p.id} is not in the asset registry.`,
          });
        } else {
          diagnostics.push({
            code: 'unknown-asset',
            placementId: p.id,
            assetId: p.asset,
            message: `Asset ${p.asset} of ${p.id} is not in the asset registry, so it is not in the scene.`,
          });
        }
        continue;
      }
      kept.push(p);
    }
    if (errors.length > 0) return { ok: false, errors };

    const plan = planScene({ ...layout, placements: kept }, registry);
    if (!plan.ok) {
      return {
        ok: false,
        errors: plan.errors.map((e) => ({
          code: 'plan-failed' as const,
          message: `${e.code}: ${e.message}`,
          path: e.path,
          ...(e.placementId !== undefined ? { placementId: e.placementId } : {}),
        })),
      };
    }
    const nodes = plan.value.nodes;
    const placementById = new Map<string, Placement>();
    for (const p of kept) placementById.set(p.id, p);

    errors.push(...checkGround(nodes, placementById));
    errors.push(...checkBoundary(nodes, placementById));
    if (errors.length > 0) return { ok: false, errors };

    // One load per asset id, in ascending id order.
    const loaded = new Map<string, LoadedAsset>();
    const failed = new Map<string, readonly AssetError[]>();
    for (const assetId of [...new Set(nodes.map((n) => n.assetId))].sort(cmp)) {
      const result = await loader.load(assetId);
      if (result.ok) loaded.set(assetId, result.value);
      else failed.set(assetId, result.errors);
    }

    const skippedFormations = new Set<string>();
    for (const node of nodes) {
      const failure = failed.get(node.assetId);
      if (failure === undefined) continue;
      if (node.kind === 'wall') {
        const formation = node.groupPath[1] as string;
        if (!skippedFormations.has(formation)) {
          skippedFormations.add(formation);
          diagnostics.push({
            code: 'formation-asset-failed',
            formation,
            assetId: node.assetId,
            message: `Formation ${formation} skipped: ${failure.map(describeAssetError).join('; ')}`,
          });
        }
      }
    }

    const root = new Group();
    root.name = 'arena';
    const groups = new Map<string, Group>();
    for (const name of SCENE_GROUP_NAMES) {
      const g = new Group();
      g.name = name;
      groups.set(name, g);
      root.add(g);
    }
    const groupFor = (path: readonly string[]): Group => {
      const key = path.join('/');
      const existing = groups.get(key);
      if (existing !== undefined) return existing;
      const parent = groupFor(path.slice(0, -1));
      const g = new Group();
      g.name = path[path.length - 1] as string;
      groups.set(key, g);
      parent.add(g);
      return g;
    };

    const trianglesByKind = new Map<string, number>();
    const geometryTriangles = new Map<BufferGeometry, number>();
    let meshes = 0;
    const register = (node: ScenePlanNode, object: Object3D): void => {
      object.traverse((o) => {
        if ((o as Mesh).isMesh !== true) return;
        const mesh = o as Mesh;
        const material: Material | Material[] | null | undefined = mesh.material;
        if (material === null || material === undefined || Array.isArray(material)) {
          errors.push({
            code: 'missing-material',
            placementId: node.placementId,
            assetId: node.assetId,
            message: `Mesh of ${node.placementId} must have exactly one material.`,
          });
          return;
        }
        let tri = geometryTriangles.get(mesh.geometry);
        if (tri === undefined) {
          tri = triangleCount(mesh.geometry);
          geometryTriangles.set(mesh.geometry, tri);
        }
        meshes += 1;
        trianglesByKind.set(node.kind, (trianglesByKind.get(node.kind) ?? 0) + tri);
      });
    };

    const tintOn = groundVariation.enabled && groundVariation.tintRange > 0;
    const groundMaterials = new Map<string, Material>();

    for (const node of nodes) {
      const asset = loaded.get(node.assetId);
      const entry = registry.get(node.assetId) as AssetEntry;
      const placement = placementById.get(node.placementId) as Placement;

      if (asset === undefined) {
        const failure = failed.get(node.assetId) ?? [];
        if (node.kind === 'wall') continue; // formation skipped above
        if (isSkippableKind(node.kind)) {
          diagnostics.push({
            code: 'missing-model',
            placementId: node.placementId,
            assetId: node.assetId,
            message: `Model ${failure.map(describeAssetError).join('; ')} is missing, so ${node.placementId} is not in the scene.`,
          });
        } else {
          for (const e of failure) {
            errors.push({
              code: 'asset-load-failed',
              placementId: node.placementId,
              assetId: e.assetId,
              ...(e.file !== undefined ? { file: e.file } : {}),
              message: describeAssetError(e),
            });
          }
        }
        continue;
      }
      if (node.kind === 'wall' && skippedFormations.has(node.groupPath[1] as string)) continue;

      const target = groupFor(node.groupPath);
      let object: Object3D;

      if (node.kind === 'ground') {
        const fp = rectOf(placement) as NonNullable<ReturnType<typeof rectOf>>;
        const template = firstMesh(asset.root);
        if (template === undefined || Array.isArray(template.material)) {
          errors.push({
            code: 'missing-material',
            placementId: node.placementId,
            assetId: node.assetId,
            message: `Ground asset ${node.assetId} has no single-material mesh.`,
          });
          continue;
        }
        let geometry = template.geometry;
        let material: Material = template.material;
        if (tintOn) {
          const shared = groundMaterials.get(node.assetId) ?? template.material.clone();
          shared.vertexColors = true;
          groundMaterials.set(node.assetId, shared);
          material = shared;
          geometry = template.geometry.clone();
          const t = tintFraction(fp.cx, fp.cz);
          const shade = 1 - groundVariation.tintRange * t;
          const count = geometry.getAttribute('position').count;
          const colors = new Float32Array(count * 3).fill(shade);
          geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
        }
        const tile = new Mesh(geometry, material);
        tile.scale.set((fp.halfW * 2) / MM_PER_M, 1, (fp.halfD * 2) / MM_PER_M);
        tile.position.set(fp.cx / MM_PER_M, 0, fp.cz / MM_PER_M);
        object = tile;
      } else if (node.kind === 'boundary' || (node.kind === 'wall' && entry.kind === 'box')) {
        const fp = rectOf(placement) ?? hintRect(entry, placement);
        const isBoundary = node.kind === 'boundary';
        let widthMm = fp.halfW * 2;
        let depthMm = fp.halfD * 2;
        let heightMm = wallHeightMm;
        if (isBoundary) {
          heightMm = arena.boundaryHeightMm;
          const side = boundarySide(fp.cx, fp.cz, arena);
          if (side === 'north' || side === 'south') depthMm = arena.boundaryThicknessMm;
          else widthMm = arena.boundaryThicknessMm;
        }
        object = asset.root.clone(true);
        object.scale.set(widthMm / MM_PER_M, heightMm / MM_PER_M, depthMm / MM_PER_M);
        object.position.set(
          (isBoundary ? fp.cx : node.positionMm[0]) / MM_PER_M,
          (node.positionMm[1] + heightMm / 2) / MM_PER_M,
          (isBoundary ? fp.cz : node.positionMm[2]) / MM_PER_M,
        );
        object.rotation.y = isBoundary ? 0 : (-node.yawDeg * Math.PI) / 180;
      } else {
        object = asset.root.clone(true);
        object.scale.setScalar(node.scale);
        object.position.set(
          node.positionMm[0] / MM_PER_M,
          node.positionMm[1] / MM_PER_M,
          node.positionMm[2] / MM_PER_M,
        );
        object.rotation.y = (-node.yawDeg * Math.PI) / 180;
      }

      object.name = node.placementId;
      object.userData = { placementId: node.placementId, kind: node.kind };
      target.add(object);
      register(node, object);
    }
    if (errors.length > 0) return { ok: false, errors };

    let triangles = 0;
    for (const n of trianglesByKind.values()) triangles += n;
    if (triangles > arena.triangleBudget) {
      const ranked: KindTriangles[] = [...trianglesByKind]
        .map(([kind, t]) => ({ kind, triangles: t }))
        .sort((a, b) => b.triangles - a.triangles || cmp(a.kind, b.kind))
        .slice(0, 3);
      return {
        ok: false,
        errors: [
          {
            code: 'triangle-budget-exceeded',
            triangles,
            budget: arena.triangleBudget,
            topKinds: ranked,
            message: `Scene has ${triangles} triangles, over the budget of ${arena.triangleBudget}. Largest Kinds: ${ranked
              .map((k) => `${k.kind} ${k.triangles}`)
              .join(', ')}.`,
          },
        ],
      };
    }

    const byKind: Record<string, number> = {};
    for (const [kind, t] of [...trianglesByKind].sort((a, b) => cmp(a[0], b[0]))) byKind[kind] = t;
    const stats: SceneStats = { triangles, meshes, drawCalls: meshes, trianglesByKind: byKind };
    return { ok: true, scene: root, stats, diagnostics };
  }

  /** Footprint size from the registry hint when a Placement has no rect footprint. */
  function hintRect(entry: AssetEntry, p: Placement) {
    const hint = entry.footprintHint;
    const s = p.scale;
    return {
      cx: p.position.x,
      cz: p.position.z,
      halfW: hint !== undefined && hint.type === 'rect' ? hint.halfWMm * s : 500 * s,
      halfD: hint !== undefined && hint.type === 'rect' ? hint.halfDMm * s : 500 * s,
      yawDeg: p.yaw,
    };
  }

  /** Every ground tile must sit on the configured tile grid, with no gap, overlap or overhang. */
  function checkGround(nodes: readonly ScenePlanNode[], byId: ReadonlyMap<string, Placement>): BuildError[] {
    const errors: BuildError[] = [];
    const fault = (id: string, message: string): void => {
      errors.push({ code: 'ground-fault', placementId: id, message: `Ground tile ${id}: ${message}` });
    };
    const minX = -arena.halfWidthMm;
    const minZ = -arena.halfDepthMm;
    const maxX = minX + arena.widthMm;
    const maxZ = minZ + arena.depthMm;
    const tile = arena.tileMm;
    const seen = new Map<string, string>();
    for (const node of nodes) {
      if (node.kind !== 'ground') continue;
      const fp = rectOf(byId.get(node.placementId) as Placement);
      if (fp === undefined) {
        fault(node.placementId, 'has no rect footprint.');
        continue;
      }
      const x0 = fp.cx - fp.halfW;
      const x1 = fp.cx + fp.halfW;
      const z0 = fp.cz - fp.halfD;
      const z1 = fp.cz + fp.halfD;
      if (x0 < minX || x1 > maxX || z0 < minZ || z1 > maxZ) {
        fault(node.placementId, 'extends outside the playable area.');
        continue;
      }
      const col = (x0 - minX) / tile;
      const row = (z0 - minZ) / tile;
      const wantX1 = Math.min(x0 + tile, maxX);
      const wantZ1 = Math.min(z0 + tile, maxZ);
      if (fp.yawDeg !== 0 || !Number.isInteger(col) || !Number.isInteger(row) || x1 !== wantX1 || z1 !== wantZ1) {
        fault(node.placementId, `does not match the ${tile} mm tile grid.`);
        continue;
      }
      const key = `${row},${col}`;
      const other = seen.get(key);
      if (other !== undefined) {
        fault(node.placementId, `overlaps ${other}.`);
        continue;
      }
      seen.set(key, node.placementId);
    }
    if (errors.length === 0) {
      for (let row = 0; row < arena.tileRows; row += 1) {
        for (let col = 0; col < arena.tileColumns; col += 1) {
          if (!seen.has(`${row},${col}`)) {
            errors.push({ code: 'ground-fault', message: `Ground has a gap: no tile at row ${row}, column ${col}.` });
          }
        }
      }
    }
    return errors;
  }

  /** All four boundary sides must be present, each with a rect footprint. */
  function checkBoundary(nodes: readonly ScenePlanNode[], byId: ReadonlyMap<string, Placement>): BuildError[] {
    const present = new Set<SideName>();
    const errors: BuildError[] = [];
    for (const node of nodes) {
      if (node.kind !== 'boundary') continue;
      const fp = rectOf(byId.get(node.placementId) as Placement);
      if (fp === undefined) {
        errors.push({
          code: 'missing-boundary-side',
          placementId: node.placementId,
          message: `Boundary ${node.placementId} has no rect footprint, so its side cannot be built.`,
        });
        continue;
      }
      present.add(boundarySide(fp.cx, fp.cz, arena));
    }
    for (const side of SIDE_NAMES) {
      if (!present.has(side)) {
        errors.push({ code: 'missing-boundary-side', side, message: `The ${side} boundary side is missing.` });
      }
    }
    return errors;
  }

  return { build };
}
