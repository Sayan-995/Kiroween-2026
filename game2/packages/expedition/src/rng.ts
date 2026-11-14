import type { ModuleId, RuleInt, RuleRng } from '@game2/contracts';
import { isRuleInt } from '@game2/contracts';
import { sha256 } from '@noble/hashes/sha2.js';
import { utf8ToBytes } from '@noble/hashes/utils.js';
import { xoroshiro128plus, xoroshiro128plusFromState } from 'pure-rand/generator/xoroshiro128plus';

type Generator = { next(): number; getState(): readonly number[] };

function streamSeed(seed: RuleInt, moduleId: ModuleId): number {
  const digest = sha256(utf8ToBytes(`${seed}:${moduleId}`));
  return ((digest[0] ?? 0) * 0x1000000 + (digest[1] ?? 0) * 0x10000 + (digest[2] ?? 0) * 0x100 + (digest[3] ?? 0)) >>> 0;
}

function restoreState(value: string, moduleId: ModuleId): Generator {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(`Invalid RNG state for ${moduleId}`);
  }
  if (!Array.isArray(parsed) || !parsed.every((entry) => Number.isSafeInteger(entry))) throw new Error(`Invalid RNG state for ${moduleId}`);
  return xoroshiro128plusFromState(parsed) as Generator;
}

export function createModuleRng(seed: RuleInt, moduleId: ModuleId, serialised?: string): RuleRng {
  let generator: Generator = serialised === undefined ? xoroshiro128plus(streamSeed(seed, moduleId)) : restoreState(serialised, moduleId);
  return {
    nextInt(minimum: RuleInt, maximum: RuleInt): RuleInt {
      if (!isRuleInt(minimum) || !isRuleInt(maximum) || minimum > maximum) throw new Error('Invalid RNG range');
      const range = maximum - minimum + 1;
      if (!Number.isSafeInteger(range) || range <= 0) throw new Error('RNG range exceeds RuleInt range');
      return ((generator.next() >>> 0) % range + minimum) as RuleInt;
    },
    serialise(): string {
      return JSON.stringify(generator.getState());
    },
    restore(value: string): void {
      generator = restoreState(value, moduleId);
    },
  };
}
