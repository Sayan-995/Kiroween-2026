import type { Mm } from '../geometry/index.js';
import type { Kind, Layout, Result, ValidationError } from '../layout/index.js';
import type { AssetRegistry } from '../registry/types.js';

export const SCENE_GROUP_NAMES = Object.freeze([
  'ground',
  'boundary',
  'walls',
  'bushes',
  'trees',
  'cover',
  'plants',
] as const);

export type SceneGroupName = (typeof SCENE_GROUP_NAMES)[number];

export interface ScenePlanNode {
  readonly placementId: string;
  readonly kind: Kind;
  readonly assetId: string;
  /** For example ['walls', 'formation-03']. */
  readonly groupPath: readonly string[];
  readonly positionMm: readonly [Mm, Mm, Mm];
  readonly yawDeg: number;
  readonly scale: number;
}

export interface ScenePlan {
  /** Ordered by groupPath, then placementId. */
  readonly nodes: readonly ScenePlanNode[];
  /** Always the seven names. */
  readonly sceneGroups: readonly SceneGroupName[];
}

const KIND_TO_GROUP: Readonly<Record<Kind, SceneGroupName>> = Object.freeze({
  ground: 'ground',
  boundary: 'boundary',
  wall: 'walls',
  bush: 'bushes',
  tree: 'trees',
  rock: 'cover',
  barrel: 'cover',
  crate: 'cover',
  obstacle: 'cover',
  plant: 'plants',
  decoration: 'plants',
});

export function sceneGroupForKind(kind: Kind): SceneGroupName {
  return KIND_TO_GROUP[kind];
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function compareNodes(a: ScenePlanNode, b: ScenePlanNode): number {
  const n = Math.min(a.groupPath.length, b.groupPath.length);
  for (let i = 0; i < n; i++) {
    const c = cmp(a.groupPath[i] as string, b.groupPath[i] as string);
    if (c !== 0) return c;
  }
  if (a.groupPath.length !== b.groupPath.length) return a.groupPath.length - b.groupPath.length;
  return cmp(a.placementId, b.placementId);
}

/** Pure: turns a Layout into ordered scene nodes. Never returns a partial plan. */
export function planScene(layout: Layout, registry: AssetRegistry): Result<ScenePlan, ValidationError> {
  const errors: ValidationError[] = [];
  const nodes: ScenePlanNode[] = [];

  layout.placements.forEach((p, i) => {
    const path = `placements[${i}]`;
    if (registry.get(p.asset) === undefined) {
      errors.push({
        code: 'unknown-asset',
        path: `${path}.asset`,
        message: `Asset "${p.asset}" is not in the asset registry.`,
        placementId: p.id,
      });
      return;
    }
    const group = KIND_TO_GROUP[p.kind];
    let groupPath: readonly string[] = [group];
    if (p.kind === 'wall' || p.kind === 'bush') {
      if (p.group === undefined || p.group === '') {
        errors.push({
          code: 'missing-group',
          path: `${path}.group`,
          message: `A ${p.kind} placement needs a ${p.kind === 'wall' ? 'formation' : 'cluster'} group.`,
          placementId: p.id,
        });
        return;
      }
      groupPath = [group, p.group];
    }
    nodes.push({
      placementId: p.id,
      kind: p.kind,
      assetId: p.asset,
      groupPath,
      positionMm: [p.position.x, p.position.y, p.position.z],
      yawDeg: p.yaw,
      scale: p.scale,
    });
  });

  if (errors.length > 0) return { ok: false, errors };
  nodes.sort(compareNodes);
  return { ok: true, value: { nodes, sceneGroups: SCENE_GROUP_NAMES } };
}
