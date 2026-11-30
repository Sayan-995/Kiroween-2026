// The shipped AudioToolkit: the ffmpeg binary of the `ffmpeg-static` package (LAME for MP3).
import ffmpegPath from 'ffmpeg-static';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AudioToolkit } from './audio-compression.js';
const run = promisify(execFile);
export function createFfmpegToolkit(): AudioToolkit {
  return {
    async toMp3(source: Uint8Array, kbps: number): Promise<Uint8Array> {
      if (ffmpegPath === null) throw new Error('ffmpeg-static has no binary for this platform');
      // Files, not pipes: ffmpeg can only write the length and delay fields at the start of an MP3 when the output can be rewound.
      const folder = await mkdtemp(join(tmpdir(), 'game2-audio-'));
      try {
        const input = join(folder, 'in.wav');
        const output = join(folder, 'out.mp3');
        await writeFile(input, source);
        await run(ffmpegPath, ['-y', '-v', 'error', '-i', input, '-vn', '-map_metadata', '-1', '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, output]);
        return new Uint8Array(await readFile(output));
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
