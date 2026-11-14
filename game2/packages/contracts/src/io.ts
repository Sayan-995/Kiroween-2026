/** Source of time. The simulation never reads a clock directly. */
export interface Clock {
  nowMs(): number;
}

/** Reads named files as bytes (HTTP in the browser, the file system in Node). */
export interface ByteSource {
  read(name: string): Promise<Uint8Array>;
}
