import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { resolveTouchedPaths } from "./index.js";

describe("resolveTouchedPaths", () => {
  it("returns no paths when the spec declares none", () => {
    expect(resolveTouchedPaths({}, { any: 1 })).toEqual([]);
  });

  it("computes paths from the payload", () => {
    const spec = { paths: (p: unknown) => [`/items/${(p as { id: string }).id}`] };
    expect(resolveTouchedPaths(spec, { id: "a" })).toEqual(["/items/a"]);
  });

  it("drops duplicates and does not return the declared array itself", () => {
    const declared = ["/a", "/b", "/a"];
    const result = resolveTouchedPaths({ paths: () => declared }, null);
    expect(result).toEqual(["/a", "/b"]);
    expect(result).not.toBe(declared);
    expect(declared).toEqual(["/a", "/b", "/a"]);
  });

  it("matches the declared set for any payload paths", () => {
    fc.assert(
      fc.property(fc.array(fc.string()), (declared) => {
        const result = resolveTouchedPaths({ paths: () => declared }, undefined);
        expect(new Set(result)).toEqual(new Set(declared));
        expect(result.length).toBe(new Set(declared).size);
      }),
    );
  });
});
