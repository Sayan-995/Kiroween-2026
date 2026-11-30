// The load-time step of `pnpm assets:prepare`: compressed sounds and the small ground-colour picture.
// It also runs on its own: `pnpm assets:load` (seconds, no KTX2 encoding).
// Nothing under <repo>/assets is touched; every output goes to the client's public folder.
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { audioOutputName } from '../src/audio-compression.ts';
import type { AudioReport, AudioToolkit } from '../src/audio-compression.ts';
import type { TextureToolkit } from '../src/texture-compression.ts';
/** Bit rate of the encoded sounds. */
export const AUDIO_KBPS = 128;
/**
 * Loops that play the whole file over and over keep their WAV: an MP3 can carry encoder padding that some browsers do not
 * remove, which would leave a small gap at every repeat. The walking loop is 0.3 MB, so the saving would be small. The eagle's
 * wing beats and glide wind loop the same way (0.9 MB and 0.75 MB).
 */
export const KEEP_AS_WAV: readonly string[] = ['walking2.wav', 'eagle-wings.wav', 'eagle-glide.wav', 'eagle-water.wav'];
/** Longest side of the ground-colour picture the client reads on the CPU (the client shrank the full picture to this size itself before). */
export const GROUND_COLOR_SIZE = 1024;
/** The client builds the same name in `environment.ts`. */
export const GROUND_COLOR_NAME = 'TerrainShader_baseColor.ground-1024.png';
const audioFile = /\.(mp3|wav|ogg|m4a)$/i;
/** Writes the sounds of `sourceDir` to `targetDir` (replaced as a whole): WAV files as MP3, the rest copied. */
export async function prepareAudio(sourceDir: string, targetDir: string, toolkit: AudioToolkit): Promise<AudioReport[]> {
  rmSync(targetDir, { recursive: true, force: true });
  mkdirSync(targetDir, { recursive: true });
  cpSync(join(sourceDir, 'license.txt'), join(targetDir, 'license.txt'));
  const reports: AudioReport[] = [];
  for (const name of readdirSync(sourceDir).filter((file) => audioFile.test(file))) {
    const source = new Uint8Array(readFileSync(join(sourceDir, name)));
    const outName = audioOutputName(name, KEEP_AS_WAV);
    const bytes = outName === name ? source : await toolkit.toMp3(source, AUDIO_KBPS);
    writeFileSync(join(targetDir, outName), bytes);
    reports.push({ name, outName, sourceBytes: source.byteLength, outputBytes: bytes.byteLength });
  }
  return reports;
}
/** Writes the 1024 pixel PNG of the ground colours next to the full picture. Returns the sizes in bytes. */
export async function prepareGroundColor(fullPicture: string, toolkit: TextureToolkit): Promise<GroundColorReport> {
  const source = new Uint8Array(readFileSync(fullPicture));
  const small = await toolkit.resize(source, GROUND_COLOR_SIZE, 'png');
  const target = join(dirname(fullPicture), GROUND_COLOR_NAME);
  writeFileSync(target, small.bytes);
  return { before: source.byteLength, after: small.bytes.byteLength, target };
}
export interface GroundColorReport {
  readonly before: number;
  readonly after: number;
  readonly target: string;
}
const mb = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(2);
export function describeLoadAssets(audio: readonly AudioReport[], ground: GroundColorReport): string[] {
  const lines = audio.map((r) => `${r.name.padEnd(18)} -> ${r.outName.padEnd(18)} ${mb(r.sourceBytes)} -> ${mb(r.outputBytes)} MB`);
  const before = audio.reduce((sum, r) => sum + r.sourceBytes, 0);
  const after = audio.reduce((sum, r) => sum + r.outputBytes, 0);
  lines.push(`sounds total ${mb(before)} -> ${mb(after)} MB`, `ground colours ${GROUND_COLOR_NAME}: ${mb(ground.before)} -> ${mb(ground.after)} MB (${ground.target})`);
  return lines;
}
// Standalone run.
if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const game2 = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
  const assetsRoot = resolve(game2, '..', 'assets');
  const publicAssets = join(game2, 'packages', 'client-web', 'public', 'assets');
  const { createFfmpegToolkit } = await import('../src/ffmpeg-toolkit.ts');
  const { createKtx2Toolkit } = await import('../src/ktx2-toolkit.ts');
  // The full picture is the copy `pnpm assets:prepare` made (already shrunk to the terrain's texture size).
  const groundPicture = join(publicAssets, 'terrain', 'textures', 'TerrainShader_baseColor.png');
  if (!existsSync(groundPicture)) {
    console.error(`prepare-load failed: ${groundPicture} is missing (run "pnpm assets:prepare" once first)`);
    process.exit(1);
  }
  const audio = await prepareAudio(join(assetsRoot, 'audio'), join(publicAssets, 'audio'), createFfmpegToolkit());
  const ground = await prepareGroundColor(groundPicture, createKtx2Toolkit());
  for (const line of describeLoadAssets(audio, ground)) console.log(line);
}
