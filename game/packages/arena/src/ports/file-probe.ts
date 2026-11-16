/** Read-only view of the file system, injected so data modules stay free of Node and DOM globals. */
export interface FileProbe {
  /** True when a file exists at the path. */
  exists(path: string): boolean;
  /** Text content of the file, or undefined when it cannot be read. */
  readText(path: string): string | undefined;
}
