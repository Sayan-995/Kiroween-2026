import { ErrorCodes } from "@syncengine/contracts";
import type { AppDefinition, Context } from "@syncengine/contracts";
import { describe, expect, it } from "vitest";
import { validateAndApply } from "./validate-apply.js";

interface State {
  count: number;
  tags: string[];
}
type Act = { type: "add"; n: number } | { type: "bad" };

const ctx = {
  actor: "a",
  role: "member",
  seq: 1,
  time: 0,
  rng: { nextInt: () => 0 },
} as unknown as Context;

function app(over: Partial<AppDefinition<State, Act>> = {}): AppDefinition<State, Act> {
  return {
    id: "t",
    version: 1,
    actions: {},
    initialState: () => ({ count: 0, tags: [] }),
    validate: (_s, a) => (a.type === "bad" ? { ok: false, message: "nope" } : { ok: true }),
    apply: (s, a) => (a.type === "add" ? { ...s, count: s.count + a.n } : s),
    ...over,
  };
}

describe("validateAndApply", () => {
  it("applies a valid action and leaves the prior state untouched", () => {
    const prior: State = { count: 1, tags: [] };
    const out = validateAndApply(app(), prior, { type: "add", n: 2 }, ctx);
    expect(out).toEqual({ ok: true, state: { count: 3, tags: [] } });
    expect(prior).toEqual({ count: 1, tags: [] });
  });

  it("rejects with INVALID and does not call apply when validation fails", () => {
    let applied = false;
    const a = app({
      apply: (s) => {
        applied = true;
        return s;
      },
    });
    const out = validateAndApply(a, { count: 0, tags: [] }, { type: "bad" }, ctx);
    expect(out).toMatchObject({ ok: false, code: ErrorCodes.INVALID, message: "nope" });
    expect(applied).toBe(false);
  });

  it("rejects when apply mutates its input, leaving the caller's state intact", () => {
    const a = app({
      apply: (s) => {
        s.tags.push("x");
        return s;
      },
    });
    const prior: State = { count: 0, tags: [] };
    const out = validateAndApply(a, prior, { type: "add", n: 1 }, ctx);
    expect(out).toMatchObject({ ok: false, code: ErrorCodes.INVALID });
    expect(prior.tags).toEqual([]);
  });

  it("rejects when validate mutates its input", () => {
    const a = app({
      validate: (s) => {
        s.count = 9;
        return { ok: true };
      },
    });
    const prior: State = { count: 0, tags: [] };
    expect(validateAndApply(a, prior, { type: "add", n: 1 }, ctx).ok).toBe(false);
    expect(prior.count).toBe(0);
  });

  it("converts thrown rule errors into rejections", () => {
    const boom = () => {
      throw new Error("boom");
    };
    const s: State = { count: 0, tags: [] };
    const v = validateAndApply(app({ validate: boom }), s, { type: "add", n: 1 }, ctx);
    const p = validateAndApply(app({ apply: boom }), s, { type: "add", n: 1 }, ctx);
    expect(v).toMatchObject({ ok: false, code: ErrorCodes.INVALID });
    expect(p).toMatchObject({ ok: false, code: ErrorCodes.INVALID });
  });

  it("is deterministic for the same inputs", () => {
    const s: State = { count: 5, tags: ["a"] };
    const run = () => validateAndApply(app(), s, { type: "add", n: 4 }, ctx);
    expect(run()).toEqual(run());
  });
});
