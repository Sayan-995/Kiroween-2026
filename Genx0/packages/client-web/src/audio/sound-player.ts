import type { LoopId, OneShotId } from './sound-cues.js';

export interface OneShotOptions {
  /** Waits this long before playing. */
  readonly delaySeconds?: number;
  /** Multiplies the loudness. 1 is the clip's normal loudness. */
  readonly volume?: number;
  /** Left (-1) to right (1). Default 0, the middle. Used for sounds of other characters, from where they are. */
  readonly pan?: number;
}

/** How a sound at a place in the world reaches the listener: how loud (0 to 1, times the cue's gain) and from which side. */
export interface EmitterLevel {
  readonly volume: number;
  /** Left (-1) to right (1). */
  readonly pan: number;
}

/** What the game asks of the sound system. The browser version is in web-sound-player.ts. */
export interface SoundPlayer {
  playOneShot(id: OneShotId, options?: OneShotOptions): void;
  /**
   * Starts or stops a looping sound. Calling it again with the same value does nothing.
   * `rate` is the playback speed (default 1; 0.5 is half as fast and an octave lower). Change it while the loop plays.
   */
  setLoop(id: LoopId, active: boolean, rate?: number): void;
  /**
   * A loop that belongs to one sound source in the world (`emitter`, for example another player's id), so several
   * characters can each have their own steps playing at once. `level` undefined stops it. Call it again on every step
   * with the new loudness, side and speed; changes are smoothed so they do not click.
   */
  setEmitterLoop(emitter: string, id: LoopId, level: EmitterLevel | undefined, rate?: number): void;
  /** Stops every loop of `emitter` (the character left or went out of hearing). */
  stopEmitter(emitter: string): void;
  setMuted(muted: boolean): void;
  /** Loudness of everything, from 0 to 1. Kept while muted, and used again when the sound comes back. */
  setVolume(volume: number): void;
  /** Browsers only allow sound after a click or key press, so call this from one. */
  resume(): void;
  suspend(): void;
  dispose(): void;
}
