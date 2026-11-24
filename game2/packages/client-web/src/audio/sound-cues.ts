/**
 * Which part of which file in assets/audio plays for each game action. Times are in seconds.
 * The numbers come from measuring the files; `gain` evens out loudness between files.
 */
export interface Clip {
  readonly file: string;
  readonly gain: number;
  /** Where in the file the sound starts. Default 0. */
  readonly start?: number;
  /** How much of the file plays. Default: to the end. */
  readonly duration?: number;
  /** Playback speed. Below 1 is lower and longer. */
  readonly rate?: number;
  /** Random speed change of up to this fraction either way, so repeated sounds are not identical. */
  readonly jitter?: number;
  /** Seconds over which a clip cut short (`duration`) fades out at its end. Default: a short fade that only stops clicks. */
  readonly fadeOut?: number;
}

export interface Loop {
  readonly file: string;
  readonly gain: number;
  readonly loopStart: number;
  /** 0 means the end of the file (Web Audio rule). */
  readonly loopEnd: number;
  /** Time constant in seconds of the fade in and out. Default: a short fade that only stops clicks. */
  readonly fade?: number;
}

export type OneShotId = 'shot' | 'reload' | 'reloadBolt' | 'jump' | 'land' | 'eagleCry' | 'snakeTransform' | 'kongTransform' | 'kongStep' | 'kongLand' | 'kongWaterLand';
export type LoopId = 'ambience' | 'walk' | 'sprint' | 'wings' | 'glide' | 'eagleWater' | 'eagleTrees' | 'snakeSlither';

export const ONE_SHOTS: Readonly<Record<OneShotId, readonly Clip[]>> = Object.freeze({
  // gunshot1 holds several shots 1 to 1.5 s apart. Only the two slices with a single crack are used: the slices at 2.91 s and
  // 5.10 s sound like two shots in a row. The one at 1.4 s is cut to 0.3 s because its echo bumps after that sound like extra shots.
  shot: [
    { file: 'gunshot1.mp3', gain: 0.3, start: 1.4, duration: 0.3, jitter: 0.04 },
    { file: 'gunshot1.mp3', gain: 0.3, start: 3.88, duration: 1.15, jitter: 0.04 },
  ],
  // Plays when the reload starts (about 2.4 s long, the loudest part is in the middle).
  reload: [{ file: 'reload1.mp3', gain: 0.5 }],
  // Two short clicks (0.8 s), timed to end together with the reload.
  reloadBolt: [{ file: 'reload2.mp3', gain: 0.6 }],
  jump: [{ file: 'jump1.mp3', gain: 0.8 }],
  // shortcut: no landing recording was provided, so this is one heavy step from the running file, slowed down, upgrade by adding a land sound.
  land: [{ file: 'running1.mp3', gain: 0.9, start: 7.08, duration: 0.3, rate: 0.75 }],
  // The eagle-* files are made from game2/eagle sound by `pnpm eagle-sounds`. This is one cry with its echo.
  eagleCry: [{ file: 'eagle-shriek.mp3', gain: 0.3, jitter: 0.03 }],
  // A hiss as a player turns into the snake: only 2 s to 6 s of the 22.8 s file, so it does not run on after a change back.
  snakeTransform: [{ file: 'snake_transform.ogg', gain: 0.7, start: 2, duration: 4 }],
  // Kong's roar as a player turns into him, up to 2 s into the 57.6 s file. The file opens with 0.78 s of silence, which is
  // skipped so the roar starts with the change. It is loud (-9.7 dB mean) and shrill, so it is kept low.
  kongTransform: [{ file: 'Kong_transformation.mp3', gain: 0.35, start: 0.76, duration: 1.24, fadeOut: 0.8 }],
  // One of Kong's steps, played as a drawn foot touches the ground: the first of the walking file's five steps, every time.
  // It starts just before the thud (0.12 s), where the file is still near silence (1% level), so the step is heard at once
  // without a click; the steps at 2.12 s and 3.12 s start in the tail of the one before, which clicks when cut there.
  // Almost all of it is below 200 Hz, which small speakers barely play, so the gain is as high as the -3.7 dB peaks allow.
  kongStep: [{ file: 'kong-walking.mp3', gain: 1.4, start: 0.105, duration: 0.475 }],
  // Kong lands from a jump: only the first thud, up to 1 s; the file's second heavy hit comes after it. The thud hits at 0.25 s
  // after a faint lead-in, so the cue starts at 0.24 s (3% level, no click) and the hit is heard as the feet touch down.
  kongLand: [{ file: 'kong-landing.mp3', gain: 0.9, start: 0.24, duration: 0.76 }],
  // Kong lands in water: the whole 2.4 s splash.
  kongWaterLand: [{ file: 'kong-water-landing.mp3', gain: 0.9 }],
});

export const LOOPS: Readonly<Record<LoopId, Loop>> = Object.freeze({
  ambience: { file: 'ambience2.mp3', gain: 0.8, loopStart: 0, loopEnd: 0 },
  // Stays a .wav on purpose (see KEEP_AS_WAV in terrain-assets): an MP3 may add padding that leaves a gap at each repeat of a whole-file loop.
  // 4 steps 0.45 s apart. The file length matches the step spacing, so the loop has no gap.
  walk: { file: 'walking2.wav', gain: 0.17, loopStart: 0, loopEnd: 0 },
  // The one stretch of the recording with evenly spaced steps: 7 steps about 0.34 s apart.
  sprint: { file: 'running1.mp3', gain: 0.5, loopStart: 21.04, loopEnd: 23.42 },
  // Stays a .wav, like walk (KEEP_AS_WAV in terrain-assets). 7 wing beats 0.687 s apart.
  wings: { file: 'eagle-wings.wav', gain: 1.2, loopStart: 0, loopEnd: 0, fade: 0.04 },
  // Stays a .wav too. The loudest part of one whoosh, stretched. Full volume from the start; the fade is short so it is heard the moment a glide starts.
  // Most of its energy is below 200 Hz, which small speakers barely play, so the gain is set by the part above 200 Hz: the
  // loop sits about 6 dB over the ambience there.
  glide: { file: 'eagle-glide.wav', gain: 0.35, loopStart: 0.25, loopEnd: 0, fade: 0.03 },
  // The eagle skimming just over the water (replaces the glide wind there). Stays a .wav (KEEP_AS_WAV) so the whole-file loop has no gap.
  eagleWater: { file: 'eagle-water.wav', gain: 0.6, loopStart: 0, loopEnd: 0, fade: 0.15 },
  // The eagle flying through the crowns of trees, the whole file over and over.
  eagleTrees: { file: 'eagle-trees.mp3', gain: 0.6, loopStart: 0, loopEnd: 0, fade: 0.15 },
  // The snake sliding over the ground, the whole file over and over while it moves.
  snakeSlither: { file: 'Snake_walk.ogg', gain: 0.45, loopStart: 0, loopEnd: 0 },
});

/** Every file the cues use, so each is loaded once. */
export function cueFiles(): readonly string[] {
  const files = new Set<string>();
  for (const clips of Object.values(ONE_SHOTS)) for (const clip of clips) files.add(clip.file);
  for (const loop of Object.values(LOOPS)) files.add(loop.file);
  return [...files];
}
