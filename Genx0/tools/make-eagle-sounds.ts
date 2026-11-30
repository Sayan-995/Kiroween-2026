// Turns the recordings in "eagle sound/" into the three eagle files of assets/audio. Run `pnpm assets:prepare` after it.
// Usage: pnpm eagle-sounds
// shortcut: decodes with macOS afconvert, upgrade to a decoder library if this has to run on another OS.
// The output is stable: the noise of the glide comes from a seeded generator.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import FFT from 'fft.js';
import { uniformFloat64 } from 'pure-rand/distribution/uniformFloat64';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';
const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(here, '..', 'eagle sound');
const target = resolve(here, '..', '..', 'assets', 'audio');
interface Pcm {
  readonly rate: number;
  readonly channels: Float32Array[];
}
const length = (pcm: Pcm): number => pcm.channels[0]?.length ?? 0;
/** afconvert writes plain 16-bit WAV, so only its 'fmt ' and 'data' chunks are read. */
function decode(file: string): Pcm {
  const dir = mkdtempSync(join(tmpdir(), 'eagle-'));
  try {
    const wav = join(dir, 'out.wav');
    execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16', join(source, file), wav]);
    const bytes = readFileSync(wav);
    let rate = 0;
    let count = 0;
    for (let at = 12; at + 8 <= bytes.length; ) {
      const id = bytes.toString('ascii', at, at + 4);
      const size = bytes.readUInt32LE(at + 4);
      if (id === 'fmt ') {
        count = bytes.readUInt16LE(at + 10);
        rate = bytes.readUInt32LE(at + 12);
      } else if (id === 'data') {
        const frames = Math.floor(size / 2 / count);
        const channels = Array.from({ length: count }, () => new Float32Array(frames));
        for (let i = 0; i < frames; i += 1) for (let c = 0; c < count; c += 1) channels[c]![i] = bytes.readInt16LE(at + 8 + (i * count + c) * 2) / 32768;
        return { rate, channels };
      }
      at += 8 + size + (size & 1);
    }
    throw new Error(`${file}: no audio data`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function encode(file: string, pcm: Pcm): void {
  const count = pcm.channels.length;
  const frames = length(pcm);
  const bytes = Buffer.alloc(44 + frames * count * 2);
  bytes.write('RIFF', 0, 'ascii');
  bytes.writeUInt32LE(36 + frames * count * 2, 4);
  bytes.write('WAVEfmt ', 8, 'ascii');
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(count, 22);
  bytes.writeUInt32LE(pcm.rate, 24);
  bytes.writeUInt32LE(pcm.rate * count * 2, 28);
  bytes.writeUInt16LE(count * 2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write('data', 36, 'ascii');
  bytes.writeUInt32LE(frames * count * 2, 40);
  for (let i = 0; i < frames; i += 1) {
    for (let c = 0; c < count; c += 1) bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm.channels[c]![i]!)) * 32767), 44 + (i * count + c) * 2);
  }
  writeFileSync(join(target, file), bytes);
  console.log(`${file}: ${(frames / pcm.rate).toFixed(2)} s`);
}
/** Scales the loudest sample to -1 dBFS, so the cue gains compare files at the same peak. */
function normalize(pcm: Pcm): Pcm {
  let peak = 0;
  for (const channel of pcm.channels) for (const v of channel) peak = Math.max(peak, Math.abs(v));
  const scale = 0.89 / peak;
  return { rate: pcm.rate, channels: pcm.channels.map((channel) => channel.map((v) => v * scale)) };
}
/** Root mean square of the first channel between two sample indices. */
function rms(pcm: Pcm, from: number, to: number): number {
  const channel = pcm.channels[0]!;
  let sum = 0;
  for (let i = from; i < to; i += 1) sum += channel[(i + channel.length) % channel.length]! ** 2;
  return Math.sqrt(sum / (to - from));
}
/** Checks that a loop has no seam: the step from its last sample back to `loopStart` is no bigger than the steps inside it. */
function assertSeamless(file: string, pcm: Pcm, loopStart = 0): void {
  for (const channel of pcm.channels) {
    let largest = 0;
    for (let i = 1; i < channel.length; i += 1) largest = Math.max(largest, Math.abs(channel[i]! - channel[i - 1]!));
    const seam = Math.abs(channel[loopStart]! - channel[channel.length - 1]!);
    if (seam > largest) throw new Error(`${file}: the loop seam jumps ${seam.toFixed(4)}, more than any step inside (${largest.toFixed(4)})`);
  }
}
// Wing flaps. 7.25 s to 12.06 s holds 7 evenly spaced flaps (one every 0.687 s) and starts and ends between flaps.
// The end crossfades into the recording just after it, so the loop joins without a click.
{
  const pcm = decode('eagle_wings.wav');
  const start = Math.round(7.25 * pcm.rate);
  const end = Math.round(12.06 * pcm.rate);
  const fade = Math.round(0.03 * pcm.rate);
  const channels = pcm.channels.map((channel) => {
    const loop = channel.slice(start, end);
    for (let i = 0; i < fade; i += 1) loop[i] = channel[start + i]! * (i / fade) + channel[end + i]! * (1 - i / fade);
    return loop;
  });
  const wings = normalize({ rate: pcm.rate, channels });
  assertSeamless('eagle-wings.wav', wings);
  encode('eagle-wings.wav', wings);
}
// Glide wind. The whoosh of the recording is its first second, and it is loudest from 0.78 s to 1.0 s (within 4 dB of
// the peak). That part is time-stretched (same pitch, slower) and read back and forth, so the glide is at full whoosh
// from its first moment. The loop is 0.25 s to the end; the first 0.25 s is only there for the loop seam to fade into. The stretch is Paulstretch: each
// moment of the file is a short window of the recording at the matching place, with its spectrum kept and its phases
// made random, and the windows overlap so the level is constant. Nothing is cut and joined, so there is nothing to hear
// repeat, and the reading place moves slowly enough that the sound only swells.
{
  const pcm = decode('glide.mp3');
  const rate = pcm.rate;
  const size = 4096;
  const hop = size / 2;
  // [time in the file, place in the recording], both in seconds. The loopStart of the glide cue in sound-cues.ts is the 0.25 s.
  const path: readonly (readonly [number, number])[] = [
    [0, 1],
    [0.25, 1],
    [2.25, 0.78],
    [4.25, 1],
  ];
  const loopStart = Math.round(0.25 * rate);
  const total = Math.round(4.25 * rate);
  const placeAt = (t: number): number => {
    for (let i = 1; i < path.length; i += 1) {
      const [t0, p0] = path[i - 1]!;
      const [t1, p1] = path[i]!;
      if (t <= t1) return p0 + ((p1 - p0) * (t - t0)) / (t1 - t0);
    }
    return path[path.length - 1]![1];
  };
  const fft = new FFT(size);
  const hann = Float64Array.from({ length: size }, (_, n) => 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / size));
  const sine = Float64Array.from({ length: size }, (_, n) => Math.sin((Math.PI * n) / size));
  const rng = xoroshiro128plus(20261031);
  const frame = new Array<number>(size).fill(0);
  const spectrum = fft.createComplexArray() as number[];
  const back = fft.createComplexArray() as number[];
  const channels = pcm.channels.map((channel) => {
    const out = new Float32Array(total);
    for (let at = 0; at < total; at += hop) {
      const read = Math.round(placeAt((at + hop) / rate) * rate) - hop;
      for (let n = 0; n < size; n += 1) frame[n] = (channel[read + n] ?? 0) * hann[n]!;
      fft.realTransform(spectrum, frame);
      fft.completeSpectrum(spectrum);
      for (let k = 0; k <= size / 2; k += 1) {
        const magnitude = Math.hypot(spectrum[2 * k]!, spectrum[2 * k + 1]!);
        const phase = k === 0 || k === size / 2 ? 0 : 2 * Math.PI * uniformFloat64(rng);
        spectrum[2 * k] = magnitude * Math.cos(phase);
        spectrum[2 * k + 1] = magnitude * Math.sin(phase);
        if (k > 0 && k < size / 2) {
          spectrum[2 * (size - k)] = spectrum[2 * k]!;
          spectrum[2 * (size - k) + 1] = -spectrum[2 * k + 1]!;
        }
      }
      fft.inverseTransform(back, spectrum);
      // A sine window at half overlap adds the random-phase windows up to a constant power.
      for (let n = 0; n < size && at + n < total; n += 1) out[at + n]! += back[2 * n]! * sine[n]!;
    }
    // The last quarter second fades into what comes just before the loop start, so the jump back continues the sound.
    const fade = Math.round(0.25 * rate);
    for (let i = 0; i < fade; i += 1) {
      const a = ((i / fade) * Math.PI) / 2;
      out[total - fade + i] = out[total - fade + i]! * Math.cos(a) + out[loopStart - fade + i]! * Math.sin(a);
    }
    return out;
  });
  const glide = normalize({ rate, channels });
  assertSeamless('eagle-glide.wav', glide, loopStart);
  const quarter = Math.round(0.25 * rate);
  const db = (at: number): number => 20 * Math.log10(rms(glide, at, at + quarter));
  // The looped part holds the peak: it swells but never jumps, so quarter seconds next to each other, and across the seam, differ by at most 4 dB (the wind's own swells reach about 3).
  for (let at = loopStart; at + 2 * quarter <= total; at += quarter) {
    if (Math.abs(db(at + quarter) - db(at)) > 4) throw new Error(`eagle-glide.wav: the level jumps ${(db(at + quarter) - db(at)).toFixed(1)} dB at ${(at / rate).toFixed(2)} s`);
  }
  if (Math.abs(db(loopStart) - db(total - quarter)) > 4) throw new Error('eagle-glide.wav: the level jumps at the loop seam');
  encode('eagle-glide.wav', glide);
}
// Shriek. The recording holds the same cry twice; the first one starts at 0.38 s. Its echo is cut at 4.2 s and fades out over its last 1.2 s.
{
  const pcm = decode('eagle-sound.mp3');
  const start = Math.round(0.38 * pcm.rate);
  const end = Math.round(4.2 * pcm.rate);
  const fade = Math.round(1.2 * pcm.rate);
  const frames = end - start;
  const channels = pcm.channels.map((channel) => channel.slice(start, end).map((v, i) => v * Math.min(1, (frames - i) / fade)));
  encode('eagle-shriek.wav', normalize({ rate: pcm.rate, channels }));
}
