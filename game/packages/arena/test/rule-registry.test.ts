import { describe, expect, it } from "vitest";
import type { ValidationError } from "../src/data/layout/result.js";
import {
  CoreRuleModificationError,
  DuplicateRuleIdError,
  createRuleRegistry,
  runRules,
  type LayoutRule,
  type RuleContext,
} from "../src/data/schema/rule-registry.js";

const err = (code: string): ValidationError => ({ code, path: "x", message: code });
const rule = (id: string, code: string, core = false): LayoutRule => ({
  id,
  core,
  check: () => [err(code)],
});
const ctx = {} as RuleContext;
const codes = (rules: readonly LayoutRule[]): string[] => runRules(rules, ctx).map((e) => e.code);

const builtIns = (): LayoutRule[] => [
  rule("header", "h", true),
  rule("placement-fields", "p", true),
  rule("bounds", "b", true),
  rule("ground", "g"),
  rule("overlap", "o", true),
];

describe("rule registry", () => {
  it("runs an extra rule and lists its errors after the built-ins", () => {
    const rules = createRuleRegistry(builtIns(), { extraRules: [rule("mine", "m")] });
    expect(rules.map((r) => r.id)).toEqual(["header", "placement-fields", "bounds", "ground", "overlap", "mine"]);
    expect(codes(rules)).toEqual(["h", "p", "b", "g", "o", "m"]);
  });

  it("runs a replacement in place of the built-in rule", () => {
    const rules = createRuleRegistry(builtIns(), { replaceRules: new Map([["ground", rule("ground", "g2")]]) });
    expect(codes(rules)).toEqual(["h", "p", "b", "g2", "o"]);
  });

  it("does not leak extra or replaced rules into a second registry", () => {
    createRuleRegistry(builtIns(), {
      extraRules: [rule("mine", "m")],
      replaceRules: new Map([["ground", rule("ground", "g2")]]),
    });
    const second = createRuleRegistry(builtIns());
    expect(codes(second)).toEqual(["h", "p", "b", "g", "o"]);
  });

  it("returns a frozen list", () => {
    const rules = createRuleRegistry(builtIns());
    expect(Object.isFrozen(rules)).toBe(true);
  });

  it("rejects duplicate ids", () => {
    expect(() => createRuleRegistry(builtIns(), { extraRules: [rule("ground", "x")] })).toThrow(DuplicateRuleIdError);
    expect(() => createRuleRegistry(builtIns(), { extraRules: [rule("a", "x"), rule("a", "y")] })).toThrow(
      DuplicateRuleIdError,
    );
  });

  it.each(["header", "placement-fields", "bounds", "overlap"])("rejects replacing core rule %s", (id) => {
    expect(() => createRuleRegistry(builtIns(), { replaceRules: new Map([[id, rule(id, "z")]]) })).toThrow(
      CoreRuleModificationError,
    );
  });

  it("rejects removing a core rule but allows removing a non-core one", () => {
    expect(() => createRuleRegistry(builtIns(), { removeRules: ["bounds"] })).toThrow(CoreRuleModificationError);
    expect(codes(createRuleRegistry(builtIns(), { removeRules: ["ground"] }))).toEqual(["h", "p", "b", "o"]);
  });
});
