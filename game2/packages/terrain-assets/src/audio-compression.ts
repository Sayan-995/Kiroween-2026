// Compressed sounds for the client. The encoder is behind `AudioToolkit`, so nothing here depends on a concrete tool.
/** The audio tools the sound step needs. The shipped adapter runs ffmpeg (see `ffmpeg-toolkit.ts`). */
export interface AudioToolkit {
  /** Encodes a sound file (WAV) as MP3 at a constant bit rate, with the encoder delay and padding recorded in the file's header. */
  toMp3(source: Uint8Array, kbps: number): Promise<Uint8Array>;
}
export interface AudioReport {
  readonly name: string;
  /** The name in the client's folder: `.wav` becomes `.mp3` unless the file is kept as it is. */
  readonly outName: string;
  readonly sourceBytes: number;
  readonly outputBytes: number;
}
/**
 * The file name the client uses for a source sound. WAV files are encoded as MP3, except those listed in `keepAsWav`
 * (loops that must repeat without a gap, where the saving is small). Other formats are copied unchanged.
 */
export function audioOutputName(name: string, keepAsWav: readonly string[]): string {
  if (!/\.wav$/i.test(name) || keepAsWav.includes(name)) return name;
  return name.replace(/\.wav$/i, '.mp3');
}
