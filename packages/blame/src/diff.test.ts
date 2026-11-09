import { describe, expect, it } from "vitest";
import { diffPaths } from "./diff.js";

describe("diffPaths", () => {
  it("returns nothing for equal states", () => {
    expect(diffPaths({ a: { b: [1, 2] } }, { a: { b: [1, 2] } })).toEqual([]);
  });

  it("reports deepest changed leaf paths", () => {
    expect(diffPaths({ a: { b: 1, c: 2 } }, { a: { b: 1, c: 3 } })).toEqual(["/a/c"]);
  });

  it("reports added and removed keys at their own path", () => {
    expect(diffPaths({ a: 1 }, { b: { x: 1 } })).toEqual(["/a", "/b"]);
  });

  it("reports array index changes and length changes", () => {
    expect(diffPaths({ l: [1, 2, 3] }, { l: [1, 9] })).toEqual(["/l/1", "/l/2"]);
  });

  it("reports container kind changes at the path", () => {
    expect(diffPaths({ a: [1] }, { a: { 0: 1 } })).toEqual(["/a"]);
  });

  it("escapes ~ and / in keys", () => {
    expect(diffPaths({ "a/b": 1, "c~d": 1 }, { "a/b": 2, "c~d": 2 })).toEqual(["/a~1b", "/c~0d"]);
  });

  it("handles root-level changes and undefined before state", () => {
    expect(diffPaths(1, 2)).toEqual([""]);
    expect(diffPaths(undefined, { a: 1 })).toEqual([""]);
  });

  it("is independent of key insertion order", () => {
    expect(diffPaths({ b: 1, a: 1 }, { a: 2, b: 2 })).toEqual(["/a", "/b"]);
  });
});
