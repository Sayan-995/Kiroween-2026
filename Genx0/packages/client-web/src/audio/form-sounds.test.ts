import type { PlayerState } from '@game2/contracts';
import { describe, expect, it } from 'vitest';
import { createFormSounds } from './form-sounds.js';
import type { SoundPlayer } from './sound-player.js';

const moving = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 3, y: 0, z: 0 }, grounded: true } as PlayerState;

function recorder(waterAt?: (x: number, z: number) => number | undefined) {
  const loops = new Map<string, boolean>();
  const rates = new Map<string, number>();
  const shots: string[] = [];
  const player = {
    setLoop: (id: string, on: boolean, rate = 1) => (loops.set(id, on), rates.set(id, rate)),
    playOneShot: (id: string) => shots.push(id),
  } as unknown as SoundPlayer;
  return { loops, rates, shots, sounds: createFormSounds(player, waterAt) };
}
const at = (speed: number): PlayerState => ({ position: { x: 0, y: 0, z: 0 }, velocity: { x: speed, y: 0, z: 0 }, grounded: true }) as PlayerState;

describe('form sounds', () => {
  it('stops the slither as soon as the snake turns back into the soldier', () => {
    const { loops, sounds } = recorder();
    sounds.stepLocal({ form: 'snake', motion: 'walk', current: moving });
    expect(loops.get('snakeSlither')).toBe(true);
    sounds.stepLocal({ form: 'soldier', motion: '', current: moving });
    expect(loops.get('snakeSlither')).toBe(false);
  });
  it('gives Kong no walking loop: his steps follow his drawn feet', () => {
    const { loops, sounds } = recorder();
    sounds.stepLocal({ form: 'kong', motion: 'walk', current: at(2) });
    expect([...loops].filter(([, on]) => on)).toEqual([]);
  });
  it('lands Kong with a thud on the ground and a splash in water, once per landing', () => {
    const dry = recorder(() => undefined);
    dry.sounds.stepLocal({ form: 'kong', motion: 'stand', current: at(0) });
    dry.sounds.stepLocal({ form: 'kong', motion: 'land', current: at(0) });
    dry.sounds.stepLocal({ form: 'kong', motion: 'land', current: at(0) });
    expect(dry.shots).toEqual(['kongLand']);
    const wet = recorder(() => 0.5);
    wet.sounds.stepLocal({ form: 'kong', motion: 'land', current: at(0) });
    expect(wet.shots).toEqual(['kongWaterLand']);
  });
  it('plays nothing for the bite', () => {
    const { shots, sounds } = recorder();
    sounds.stepLocal({ form: 'snake', motion: 'run', current: moving });
    sounds.stepLocal({ form: 'snake', motion: 'bite', current: moving });
    expect(shots).toEqual([]);
  });
});
