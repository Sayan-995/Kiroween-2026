import { describe, expect, it } from 'vitest';
import { parseSeed } from './seed.js';
import { frameArena, framingExtent, pan, reframe, setTilt, zoomBy, zoomLimits } from './camera-controller.js';

describe('parseSeed', () => {
  it('accepts valid seeds', () => {
    expect(parseSeed('0')).toEqual({ ok: true, value: 0 });
    expect(parseSeed('4294967295')).toEqual({ ok: true, value: 4294967295 });
    expect(parseSeed('0000000042')).toEqual({ ok: true, value: 42 });
  });
  it('rejects invalid seeds', () => {
    for (const s of ['', '4294967296', '-1', '1.5', ' 1', '1e3', '１２', '99999999999999999999']) {
      expect(parseSeed(s).ok).toBe(false);
    }
  });
});

describe('camera controller', () => {
  const arena = { width: 60, depth: 60, boundaryThickness: 2 };

  it('frames the arena plus boundary', () => {
    expect(framingExtent(arena)).toBe(64);
    expect(frameArena(arena).visibleSize).toBe(64);
  });
  it('clamps zoom to the limits', () => {
    const s = frameArena(arena);
    expect(zoomBy(s, 0.0001).visibleSize).toBe(10);
    expect(zoomBy(s, 1000).visibleSize).toBe(80);
    const big = { width: 200, depth: 120, boundaryThickness: 5 };
    expect(zoomLimits(big).max).toBe(210);
    expect(zoomBy(frameArena(big), 1000).visibleSize).toBe(210);
  });
  it('clamps pan so the arena stays in view', () => {
    const p = pan(frameArena(arena), 1000, -1000);
    expect(p.centerX).toBe(32);
    expect(p.centerZ).toBe(-32);
  });
  it('clamps tilt and reframes for a new size', () => {
    const s = setTilt(frameArena(arena), 90);
    expect(s.tiltDeg).toBe(25);
    expect(setTilt(s, -5).tiltDeg).toBe(0);
    const r = reframe(pan(s, 10, 10), { width: 40, depth: 40, boundaryThickness: 2 });
    expect(r.visibleSize).toBe(44);
    expect(r.centerX).toBe(0);
    expect(r.tiltDeg).toBe(25);
  });
});
