import type { LoopId, OneShotId } from './sound-cues.js';

export interface OneShotOptions {
  /** Waits this long before playing. */
  readonly delaySeconds?: number;
  /** Multiplies the loudness. 1 is the clip's normal loudness. */
  readonly volume?: number;
}

/** What the game asks of the sound system. The browser version is in web-sound-player.ts. */
export interface SoundPlayer {
  playOneShot(id: OneShotId, options?: OneShotOptions): void;
  /**
   * Starts or stops a looping sound. Calling it again with the same value does nothing.
   * `rate` is the playback speed (default 1; 0.5 is half as fast and an octave lower). Change it while the loop plays.
   */
  setLoop(id: LoopId, active: boolean, rate?: number): void;
  setMuted(muted: boolean): void;
  /** Loudness of everything, from 0 to 1. Kept while muted, and used again when the sound comes back. */
  setVolume(volume: number): void;
  /** Browsers only allow sound after a click or key press, so call this from one. */
  resume(): void;
  suspend(): void;
  dispose(): void;
}
