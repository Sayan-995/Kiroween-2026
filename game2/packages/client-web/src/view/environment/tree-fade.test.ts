import { describe, expect, it } from 'vitest';
import { FADE_FULL, addFade, fadeInValue, fadeOutValue, fadeShows } from './tree-fade.js';

describe('fade values', () => {
  it('shows a fully shown level at every dither value', () => {
    for (const dither of [0, 0.3, 0.999999]) expect(fadeShows(FADE_FULL, dither)).toBe(true);
  });

  it('gives each pixel to exactly one of the two levels during a cross-fade', () => {
    for (const keep of [0.05, 0.25, 0.5, 0.75, 0.95]) {
      for (let dither = 0; dither < 1; dither += 0.01) {
        const outgoing = fadeShows(fadeOutValue(keep), dither);
        const incoming = fadeShows(fadeInValue(keep), dither);
        expect(outgoing === incoming).toBe(false);
      }
    }
  });

  it('draws a share of pixels equal to keep for the outgoing level', () => {
    const steps = 1000;
    let shown = 0;
    for (let i = 0; i < steps; i += 1) if (fadeShows(fadeOutValue(0.3), i / steps)) shown += 1;
    expect(shown / steps).toBeCloseTo(0.3, 2);
  });
});

describe('addFade', () => {
  it('adds the attribute, the varying and the discard to shader sources', () => {
    const shader = {
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <clipping_planes_fragment>\n}',
    };
    addFade(shader);
    expect(shader.vertexShader).toContain('attribute float instanceFade');
    expect(shader.vertexShader).toContain('vFade = instanceFade');
    expect(shader.fragmentShader).toContain('discard');
    expect(shader.fragmentShader).toContain('fadeDither');
  });
});
