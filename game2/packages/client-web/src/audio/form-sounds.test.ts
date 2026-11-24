import type { PlayerState } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { createFormSounds } from './form-sounds.js';
import type { SoundPlayer } from './sound-player.js';

const moving = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 3, y: 0, z: 0 }, grounded: true } as PlayerState;

function recorder() {
  const loops = new Map<string, boolean>();
  const shots: string[] = [];
  const player = { setLoop: (id: string, on: boolean) => loops.set(id, on), playOneShot: (id: string) => shots.push(id) } as unknown as SoundPlayer;
  return { loops, shots, sounds: createFormSounds(player) };
}

describe('form sounds', () => {
  it('stops the slither as soon as the snake turns back into the soldier', () => {
    const { loops, sounds } = recorder();
    sounds.stepLocal({ form: 'snake', motion: 'walk', current: moving });
    expect(loops.get('snakeSlither')).toBe(true);
    sounds.stepLocal({ form: 'soldier', motion: '', current: moving });
    expect(loops.get('snakeSlither')).toBe(false);
  });
  it('plays nothing for the bite', () => {
    const { shots, sounds } = recorder();
    sounds.stepLocal({ form: 'snake', motion: 'run', current: moving });
    sounds.stepLocal({ form: 'snake', motion: 'bite', current: moving });
    expect(shots).toEqual([]);
  });
});
