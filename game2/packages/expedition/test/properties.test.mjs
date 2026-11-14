import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { assertRuleInts, pointInPolygon } from '../dist/index.js';

describe('Feature: expedition-core property tests', () => {
  it('Property 4: integer payloads are accepted and fractions are rejected', () => {
    fc.assert(fc.property(fc.integer({ min: -1000000, max: 1000000 }), (value) => {
      expect(() => assertRuleInts({ value })).not.toThrow();
      expect(() => assertRuleInts({ value: value + 0.5 })).toThrow();
    }), { numRuns: 100 });
  });
  it('Property 7: polygon containment agrees for axis-aligned rectangles', () => {
    fc.assert(fc.property(fc.integer({ min: -100, max: 100 }), fc.integer({ min: -100, max: 100 }), (x, z) => {
      expect(pointInPolygon([x, z], [[0, 0], [10, 0], [10, 10], [0, 10]])).toBe(x >= 0 && x <= 10 && z >= 0 && z <= 10);
    }), { numRuns: 100 });
  });
});
