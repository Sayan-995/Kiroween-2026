import { describe, expect, it } from "vitest";
import {
  checkGlb,
  exportNormalised,
  loadPaletteBytes,
  sha256Hex,
} from "../scripts/glb-spike-lib.ts";

describe("GLB export determinism (spike)", () => {
  it("two exports of the fixture are byte-identical", async () => {
    const a = await exportNormalised();
    const b = await exportNormalised();
    expect(sha256Hex(a)).toBe(sha256Hex(b));
    expect(Buffer.compare(Buffer.from(a), Buffer.from(b))).toBe(0);
  });

  it("embeds the original texture, has no external reference, uses only base colour", async () => {
    const checks = await checkGlb(await exportNormalised(), loadPaletteBytes());
    expect(checks).toEqual({
      embedsTexture: true,
      noExternalReference: true,
      onlyBaseColourAndNormal: true,
      extrasPreserved: true,
      pngBytesIdentical: true,
    });
  });
});
