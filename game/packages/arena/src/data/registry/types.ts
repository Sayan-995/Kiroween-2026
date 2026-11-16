/** Placement categories an asset may be used for. */
export type AssetKind =
  | 'ground'
  | 'boundary'
  | 'wall'
  | 'obstacle'
  | 'bush'
  | 'tree'
  | 'rock'
  | 'plant'
  | 'barrel'
  | 'crate'
  | 'decoration';

export type FootprintHint =
  | { readonly type: 'circle'; readonly rMm: number }
  | { readonly type: 'rect'; readonly halfWMm: number; readonly halfDMm: number };

export interface MaterialSettings {
  /** File name (relative to the directory of sourcePath) of the base colour texture. */
  readonly baseColorTexture: string;
  readonly baseColorSpace: 'srgb';
  readonly normalTexture?: string;
  readonly normalColorSpace?: 'linear';
  /** Hex base colour multiplier. */
  readonly tint: string;
  /** Measured hex colour, see scripts/measure-assets.ts. */
  readonly dominantColor: string;
  readonly alphaCutoff?: number;
  readonly doubleSided: boolean;
  /** Palette sample for primitives. */
  readonly swatchUv?: { readonly u: number; readonly v: number };
}

export interface AssetEntry {
  readonly id: string;
  readonly kind: 'model' | 'box' | 'plane';
  readonly pack: string;
  /** Relative to the asset root (the `assets` folder). glTF or GLB for models, PNG for primitives. */
  readonly sourcePath: string;
  readonly format: 'glTF' | 'GLB' | 'FBX' | 'OBJ' | 'PNG';
  readonly license: 'CC0-1.0';
  /** Files the model reads, relative to the directory of sourcePath. */
  readonly dependencies: readonly string[];
  readonly placementKinds: readonly AssetKind[];
  readonly triangles: number;
  readonly defaultScale: number;
  readonly scaleJitter: number;
  readonly footprintHint?: FootprintHint;
  readonly material: MaterialSettings;
}

export interface AssetRegistry {
  get(id: string): AssetEntry | undefined;
  /** Ascending by id. */
  list(): readonly AssetEntry[];
}
