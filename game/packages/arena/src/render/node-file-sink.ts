import { rename, rm, writeFile } from 'node:fs/promises';
import type { FileSink, FileSinkError } from '../ports/file-sink.js';

/**
 * Node FileSink: writes `<target>.tmp` in the target directory, then renames over the target.
 * On any failure the temp file is removed and an existing target is left untouched.
 * Failures reject with a FileSinkError.
 */
export class NodeFileSink implements FileSink {
  async writeAtomic(path: string, bytes: Uint8Array): Promise<void> {
    const tmp = `${path}.tmp`;
    try {
      await writeFile(tmp, bytes);
      await rename(tmp, path);
    } catch (e) {
      await rm(tmp, { force: true }).catch(() => undefined);
      const error: FileSinkError = {
        path,
        message: e instanceof Error ? e.message : String(e),
      };
      throw error;
    }
  }
}
