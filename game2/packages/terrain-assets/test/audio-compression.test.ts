import { describe, expect, it } from 'vitest';
import { audioOutputName } from '../src/audio-compression.js';

describe('audioOutputName', () => {
  it('turns a WAV into an MP3 name', () => {
    expect(audioOutputName('ambience2.wav', [])).toBe('ambience2.mp3');
    expect(audioOutputName('Jump.WAV', [])).toBe('Jump.mp3');
  });
  it('keeps a listed WAV and any other format', () => {
    expect(audioOutputName('walking2.wav', ['walking2.wav'])).toBe('walking2.wav');
    expect(audioOutputName('gunshot1.mp3', [])).toBe('gunshot1.mp3');
  });
});
