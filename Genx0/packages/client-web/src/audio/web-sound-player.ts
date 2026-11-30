import { LOOPS, ONE_SHOTS, cueFiles } from './sound-cues.js';
import type { LoopId, OneShotId } from './sound-cues.js';
import type { EmitterLevel, SoundPlayer } from './sound-player.js';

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
/** An emitter loop's loudness and side follow the character over this time constant, smooth at 60 updates a second. */
const EMITTER_SMOOTHING_SECONDS = 0.05;

const clampPan = (pan: number): number => (Number.isFinite(pan) ? Math.min(1, Math.max(-1, pan)) : 0);
const emitterKey = (emitter: string, id: LoopId): string => `${emitter}\u0000${id}`;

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

  /** Loops of sound sources in the world (other characters), keyed by emitter and loop: what should play, and what does. */
  const wantedAt = new Map<string, { readonly emitter: string; readonly id: LoopId; level: EmitterLevel; rate: number }>();
  const emitterLoops = new Map<string, { readonly id: LoopId; readonly source: AudioBufferSourceNode; readonly gain: GainNode; readonly panner: StereoPannerNode; rate: number }>();

  const startEmitterLoop = (key: string): void => {
    const wish = wantedAt.get(key);
    if (wish === undefined || emitterLoops.has(key)) return;
    const loop = LOOPS[wish.id];
    const buffer = buffers.get(loop.file);
    if (buffer === undefined) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.loopStart = loop.loopStart;
    source.loopEnd = loop.loopEnd;
    source.playbackRate.value = wish.rate;
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(loop.gain * wish.level.volume, context.currentTime, loop.fade ?? FADE_SECONDS);
    const panner = context.createStereoPanner();
    panner.pan.value = clampPan(wish.level.pan);
    source.connect(gain).connect(panner).connect(master);
    // Each character's steps start at a random place in the loop, so two players walking together do not sound like one.
    const length = (loop.loopEnd > 0 ? loop.loopEnd : buffer.duration) - loop.loopStart;
    source.start(0, loop.loopStart + random() * Math.max(0, length));
    emitterLoops.set(key, { id: wish.id, source, gain, panner, rate: wish.rate });
  };

  const stopEmitterLoop = (key: string): void => {
    const loop = emitterLoops.get(key);
    if (loop === undefined) return;
    emitterLoops.delete(key);
    const fade = LOOPS[loop.id].fade ?? FADE_SECONDS;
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
          for (const key of wantedAt.keys()) startEmitterLoop(key);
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
      const pan = options?.pan ?? 0;
      if (pan === 0) {
        source.connect(gain).connect(master);
      } else {
        const panner = context.createStereoPanner();
        panner.pan.value = clampPan(pan);
        source.connect(gain).connect(panner).connect(master);
      }
      const when = context.currentTime + (options?.delaySeconds ?? 0);
      source.start(when, clip.start ?? 0, clip.duration);
      if (clip.duration !== undefined) {
        const end = when + clip.duration / rate;
        gain.gain.setValueAtTime(level, Math.max(when, end - (clip.fadeOut ?? CUT_FADE_SECONDS)));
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
    setEmitterLoop(emitter, id, level, rate = 1): void {
      const key = emitterKey(emitter, id);
      if (level === undefined) {
        wantedAt.delete(key);
        stopEmitterLoop(key);
        return;
      }
      wantedAt.set(key, { emitter, id, level, rate });
      const playing = emitterLoops.get(key);
      if (playing === undefined) {
        startEmitterLoop(key);
        return;
      }
      const now = context.currentTime;
      playing.gain.gain.setTargetAtTime(LOOPS[id].gain * level.volume, now, EMITTER_SMOOTHING_SECONDS);
      playing.panner.pan.setTargetAtTime(clampPan(level.pan), now, EMITTER_SMOOTHING_SECONDS);
      if (Math.abs(playing.rate - rate) > RATE_EPSILON) {
        playing.rate = rate;
        playing.source.playbackRate.setTargetAtTime(rate, now, RATE_SMOOTHING_SECONDS);
      }
    },
    stopEmitter(emitter): void {
      for (const [key, wish] of [...wantedAt]) {
        if (wish.emitter !== emitter) continue;
        wantedAt.delete(key);
        stopEmitterLoop(key);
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
      wantedAt.clear();
      for (const key of [...emitterLoops.keys()]) stopEmitterLoop(key);
      context.close().catch(() => undefined);
    },
  };
}
