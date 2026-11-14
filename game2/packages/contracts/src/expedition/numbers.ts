export type RuleInt = number & { readonly __ruleInt: unique symbol };
export type Mrad = RuleInt;
export type PerMille = RuleInt;

export interface Cm3 {
  readonly x: RuleInt;
  readonly y: RuleInt;
  readonly z: RuleInt;
}

export function isRuleInt(value: unknown): value is RuleInt {
  return typeof value === 'number' && Number.isSafeInteger(value);
}
