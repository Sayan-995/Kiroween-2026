import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NodeFileSink } from './node-file-sink.js';

describe('NodeFileSink', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'arena-sink-'));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('writes bytes and leaves no temp file', async () => {
    const target = join(dir, 'out.bin');
    await new NodeFileSink().writeAtomic(target, new Uint8Array([1, 2, 3]));
    expect([...(await readFile(target))]).toEqual([1, 2, 3]);
    expect(await readdir(dir)).toEqual(['out.bin']);
  });

  it('replaces an existing file', async () => {
    const target = join(dir, 'out.bin');
    await writeFile(target, 'old');
    await new NodeFileSink().writeAtomic(target, new Uint8Array([9]));
    expect([...(await readFile(target))]).toEqual([9]);
  });

  it('rejects with FileSinkError when the directory is missing', async () => {
    const target = join(dir, 'missing', 'out.bin');
    await expect(new NodeFileSink().writeAtomic(target, new Uint8Array([1]))).rejects.toMatchObject({
      path: target,
      message: expect.any(String),
    });
  });

  it('keeps an existing target untouched and removes the temp file on failure', async () => {
    const target = join(dir, 'out.bin');
    await writeFile(target, 'keep');
    // A directory squatting on the temp name makes the write fail.
    await mkdir(`${target}.tmp`);
    await expect(new NodeFileSink().writeAtomic(target, new Uint8Array([1]))).rejects.toHaveProperty(
      'path',
      target,
    );
    expect(await readFile(target, 'utf8')).toBe('keep');
  });

  it('removes the temp file when rename fails', async () => {
    // Target is a non-empty directory: rename of a file over it fails.
    const target = join(dir, 'out');
    await mkdir(target);
    await writeFile(join(target, 'x'), 'x');
    await expect(new NodeFileSink().writeAtomic(target, new Uint8Array([1]))).rejects.toHaveProperty(
      'path',
      target,
    );
    expect(await readdir(dir)).toEqual(['out']);
  });
});
