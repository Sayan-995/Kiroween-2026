import { describe, expect, it } from 'vitest';
import qualityFile from '../../../../config/quality.json';
import { parseQualityConfig } from '../quality/quality-config.js';
import { clampRenderScale, createGradedOutputPass } from './post-processing.js';

describe('clampRenderScale', () => {
  it('keeps values from 0.25 to 1 and gives full size for a value that is not a number', () => {
    expect(clampRenderScale(0.67)).toBe(0.67);
    expect(clampRenderScale(1)).toBe(1);
    expect(clampRenderScale(0.1)).toBe(0.25);
    expect(clampRenderScale(2)).toBe(1);
    expect(clampRenderScale(Number.NaN)).toBe(1);
    expect(clampRenderScale(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('the shipped presets get lighter from High to Low and High draws at full size', () => {
    const parsed = parseQualityConfig(qualityFile);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { low, medium, high } = parsed.value.presets;
    expect(clampRenderScale(high.renderScale)).toBe(1);
    expect(low.renderScale).toBeLessThanOrEqual(medium.renderScale);
    expect(medium.renderScale).toBeLessThanOrEqual(high.renderScale);
    expect(clampRenderScale(low.renderScale)).toBe(low.renderScale);
  });
});

describe('glow and the output pass', () => {
  it('glow is off on Low and on for Medium and High, so Low skips the glow passes', () => {
    const parsed = parseQualityConfig(qualityFile);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const { low, medium, high } = parsed.value.presets;
    expect([low.bloom, medium.bloom, high.bloom]).toEqual([false, true, true]);
  });

  it('the output pass carries the colour grade in one shader, after the colour space conversion', () => {
    const pass = createGradedOutputPass();
    const shader = pass.material.fragmentShader;
    expect(shader).toContain('uniform float uVignette;');
    expect(shader.indexOf('sRGBTransferOETF')).toBeGreaterThan(-1);
    expect(shader.lastIndexOf('uGrade')).toBeGreaterThan(shader.indexOf('sRGBTransferOETF'));
    expect(shader.trim().endsWith('}')).toBe(true);
    expect(pass.uniforms['uVignette']?.value).toBe(0.2);
    expect(pass.uniforms['uGrade']?.value).toBe(1);
    pass.dispose();
  });
});