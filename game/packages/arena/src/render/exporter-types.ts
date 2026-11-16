import type { Layout } from '../data/layout/types.js';
import type { Result } from '../data/layout/result.js';
import type { FileSink } from '../ports/file-sink.js';
import type { AssetLoader } from './asset-loader.js';
import type { KindTriangles } from './scene-builder-types.js';

export interface ExportConfig {
  /** Size limit in bytes. Default: the ResolvedArena `glbSizeLimitBytes`. */
  readonly maxBytes?: number;
}

export interface ExportReport {
  /** Equals the triangle count of the scene the Scene_Builder builds from the same Layout. */
  readonly triangles: number;
  /** Nodes that carry a mesh, one per drawn instance. */
  readonly meshes: number;
  readonly nodes: number;
  readonly materials: number;
  readonly bytes: number;
}

export type ExportErrorCode =
  | 'missing-argument'
  | 'invalid-config'
  | 'layout-invalid'
  | 'build-failed'
  | 'triangle-budget-exceeded'
  | 'missing-asset'
  | 'missing-texture'
  | 'size-limit-exceeded'
  | 'export-failed'
  | 'write-failed';

export interface SizeContributor {
  readonly assetId: string;
  readonly bytes: number;
}

/** One reason the export failed. When any error is returned, nothing was written. */
export interface ExportError {
  readonly code: ExportErrorCode;
  readonly message: string;
  /** Set for `missing-argument`. */
  readonly argument?: string;
  /** Field path of a Layout_Schema error. */
  readonly path?: string;
  readonly placementId?: string;
  readonly assetId?: string;
  /** Missing texture or model file name. */
  readonly file?: string;
  /** Set for `triangle-budget-exceeded`: the top three Kinds, highest first, ties by ascending name. */
  readonly topKinds?: readonly KindTriangles[];
  readonly triangles?: number;
  readonly budget?: number;
  /** Set for `size-limit-exceeded`. */
  readonly limit?: number;
  readonly actualBytes?: number;
  /** The three largest contributors, highest first, ties by ascending asset id. */
  readonly contributors?: readonly SizeContributor[];
}

export interface Exporter {
  export(
    layout: Layout,
    loader: AssetLoader,
    sink: FileSink,
    targetPath: string,
    config?: ExportConfig,
  ): Promise<Result<ExportReport, ExportError>>;
}
