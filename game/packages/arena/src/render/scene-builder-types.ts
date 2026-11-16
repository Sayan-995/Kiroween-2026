import type { Group } from 'three';
import type { Layout } from '../data/layout/types.js';
import type { AssetLoader } from './asset-loader.js';

export type BuildErrorCode =
  | 'missing-argument'
  | 'layout-invalid'
  | 'plan-failed'
  | 'unknown-asset'
  | 'ground-fault'
  | 'invalid-tint-range'
  | 'missing-boundary-side'
  | 'asset-load-failed'
  | 'missing-material'
  | 'triangle-budget-exceeded';

export interface KindTriangles {
  readonly kind: string;
  readonly triangles: number;
}

/** One reason the whole build failed. No scene is returned with it. */
export interface BuildError {
  readonly code: BuildErrorCode;
  readonly message: string;
  /** Set for `missing-argument`: `layout` or `loader`. */
  readonly argument?: string;
  readonly placementId?: string;
  readonly assetId?: string;
  /** Texture or model file name from the loader. */
  readonly file?: string;
  /** Set for `missing-boundary-side`: north, south, east or west. */
  readonly side?: string;
  /** Field path of a Layout_Schema error. */
  readonly path?: string;
  /** Set for `triangle-budget-exceeded`: the top three Kinds, highest first, ties by ascending name. */
  readonly topKinds?: readonly KindTriangles[];
  readonly triangles?: number;
  readonly budget?: number;
}

export type DiagnosticCode =
  | 'formation-too-small'
  | 'formation-unknown-segment'
  | 'formation-asset-failed'
  | 'missing-model'
  | 'unknown-asset';

/** A problem that did not stop the build. The affected object is left out of the scene. */
export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly message: string;
  readonly formation?: string;
  readonly placementId?: string;
  readonly assetId?: string;
}

export interface SceneStats {
  readonly triangles: number;
  readonly meshes: number;
  /** One draw call per mesh: instances are not merged. */
  readonly drawCalls: number;
  readonly trianglesByKind: Readonly<Record<string, number>>;
}

export type BuildResult =
  | {
      readonly ok: true;
      readonly scene: Group;
      readonly stats: SceneStats;
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly errors: readonly BuildError[] };

export interface SceneBuilder {
  /** `layout` and `loader` are checked first, so a missing one creates no object. */
  build(layout: Layout, loader: AssetLoader): Promise<BuildResult>;
}
