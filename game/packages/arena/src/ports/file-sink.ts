/** Write target for exported files. Implementations write to a temp location, then rename. */
export interface FileSink {
  writeAtomic(path: string, bytes: Uint8Array): Promise<void>;
}

/** Why a write through a FileSink failed. */
export interface FileSinkError {
  readonly path: string;
  readonly message: string;
}
