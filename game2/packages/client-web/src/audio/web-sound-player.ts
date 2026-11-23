import { LOOPS, ONE_SHOTS, cueFiles } from './sound-cues.js';
import type { LoopId, OneShotId } from './sound-cues.js';
import type { SoundPlayer } from './sound-player.js';

export interface WebSoundPlayerDeps {
  readonly context: AudioContext;
  /** Reads one file of assets/audio by name. */
  readonly read: (file: string) => Promise<ArrayBuffer>;
  readonly random: () => number;
  /** Loudness of everything, from 0 to 1. */
  readonly masterVolume: number;
  readonly warn: (message: string) => void;
}

/** Time constant of the loop fades, unless the loop sets its own. The level is within 5 % of its target after three times this. */
const FADE_SECONDS = 0.015;
/** A stopped loop is cut off this many fade time constants after its fade starts, once it is silent (below 0.1 %). */
const STOP_AFTER_FADES = 7;
/** A clip that is cut short fades out over its last moments, so the cut does not click. */
const CUT_FADE_SECONDS = 0.04;
/** A loop's speed moves to a new value over this time constant, so the pitch does not jump. */
const RATE_SMOOTHING_SECONDS = 0.05;
/** Rate changes smaller than this are ignored. */
const RATE_EPSILON = 0.01;

/** Plays the cues with the Web Audio API. Files load in the background, and a cue that has not loaded stays silent. */
export function createWebSoundPlayer(deps: WebSoundPlayerDeps): SoundPlayer {
  const { context, random, warn } = deps;
  const master = context.createGain();
  let volume = deps.masterVolume;
  let muted = false;
  master.gain.value = volume;
  master.connect(context.destination);

  const buffers = new Map<string, AudioBuffer>();
  /** Loops that should be playing, with the speed they should play at. */
  const wanted = new Map<LoopId, number>();
  const running = new Map<LoopId, { readonly source: AudioBufferSourceNode; readonly gain: GainNode; rate: number }>();
  const lastVariant = new Map<OneShotId, number>();
  let disposed = false;

  const startLoop = (id: LoopId): void => {
    if (running.has(id)) return;
    const loop = LOOPS[id];
    const buffer = buffers.get(loop.file);
    if (buffer === undefined) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loop.loopStart;
    source.loopEnd = loop.loopEnd;
    const rate = wanted.get(id) ?? 1;
    source.playbackRate.value = rate;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(loop.gain, context.currentTime, loop.fade ?? FADE_SECONDS);
    source.connect(gain).connect(master);
    source.start(0, loop.loopStart);
    running.set(id, { source, gain, rate });
  };

  const stopLoop = (id: LoopId): void => {
    const loop = running.get(id);
    if (loop === undefined) return;
    running.delete(id);
    const fade = LOOPS[id].fade ?? FADE_SECONDS;
    loop.gain.gain.setTargetAtTime(0, context.currentTime, fade);
    loop.source.stop(context.currentTime + STOP_AFTER_FADES * fade);
  };

  const load = async (): Promise<void> => {
    await Promise.all(
      cueFiles().map(async (file) => {
        try {
          const buffer = await context.decodeAudioData(await deps.read(file));
          if (disposed) return;
          buffers.set(file, buffer);
          for (const id of wanted.keys()) startLoop(id);
        } catch (cause) {
          warn(`Sound ${file} failed to load: ${String(cause)}`);
        }
      }),
    );
  };
  void load();

  return {
    playOneShot(id, options): void {
      const clips = ONE_SHOTS[id];
      // Never the same variant twice in a row.
      const last = lastVariant.get(id) ?? -1;
      const index = clips.length === 1 ? 0 : (last + 1 + Math.floor(random() * (clips.length - 1))) % clips.length;
      lastVariant.set(id, index);
      const clip = clips[index];
      const buffer = clip === undefined ? undefined : buffers.get(clip.file);
      if (clip === undefined || buffer === undefined) return;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const rate = (clip.rate ?? 1) * (1 + (random() * 2 - 1) * (clip.jitter ?? 0));
      source.playbackRate.value = rate;
      const level = clip.gain * (options?.volume ?? 1);
      const gain = context.createGain();
      gain.gain.value = level;
      source.connect(gain).connect(master);
      const when = context.currentTime + (options?.delaySeconds ?? 0);
      source.start(when, clip.start ?? 0, clip.duration);
      if (clip.duration !== undefined) {
        const end = when + clip.duration / rate;
        gain.gain.setValueAtTime(level, Math.max(when, end - CUT_FADE_SECONDS));
        gain.gain.linearRampToValueAtTime(0, end);
      }
    },
    setLoop(id, active, rate = 1): void {
      if (active) {
        wanted.set(id, rate);
        const playing = running.get(id);
        if (playing === undefined) {
          startLoop(id);
        } else if (Math.abs(playing.rate - rate) > RATE_EPSILON) {
          playing.rate = rate;
          playing.source.playbackRate.setTargetAtTime(rate, context.currentTime, RATE_SMOOTHING_SECONDS);
        }
      } else {
        wanted.delete(id);
        stopLoop(id);
      }
    },
    setMuted(next): void {
      muted = next;
      master.gain.value = muted ? 0 : volume;
    },
    setVolume(next): void {
      volume = Math.min(1, Math.max(0, next));
      if (!muted) master.gain.setTargetAtTime(volume, context.currentTime, FADE_SECONDS);
    },
    resume(): void {
      context.resume().catch(() => undefined);
    },
    suspend(): void {
      context.suspend().catch(() => undefined);
    },
    dispose(): void {
      disposed = true;
      for (const id of [...running.keys()]) stopLoop(id);
      context.close().catch(() => undefined);
    },
  };
}
