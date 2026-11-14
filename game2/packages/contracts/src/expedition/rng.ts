import type { RuleInt } from './numbers.js';

export interface RuleRng {
  nextInt(min: RuleInt, max: RuleInt): RuleInt;
  serialise(): string;
  restore(value: string): void;
}
