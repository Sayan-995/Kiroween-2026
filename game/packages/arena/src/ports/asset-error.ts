export type AssetErrorCode =
  | 'unknown-asset'
  | 'missing-model'
  | 'missing-texture'
  | 'load-failed';

/** One failure to load one asset. Carries the asset id and, for textures, the file name. */
export interface AssetError {
  readonly code: AssetErrorCode;
  readonly assetId: string;
  /** File name of the missing texture or model file, when known. */
  readonly file?: string;
  readonly message: string;
}
