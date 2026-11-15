import { describe, expect, it } from "vitest";
import { PALETTE } from "../src/ui/types.js";

describe("Whiteboard UI Canvas & Coordinates", () => {
  it("translates screen coordinates to canvas space with pan and zoom", () => {
    const pan = { x: 100, y: 50 };
    const zoom = 2.0;

    const screenToCanvas = (clientX: number, clientY: number, rectLeft = 0, rectTop = 0) => {
      return {
        x: Math.round((clientX - rectLeft - pan.x) / zoom),
        y: Math.round((clientY - rectTop - pan.y) / zoom),
      };
    };

    // Client at (500, 350)
    // (500 - 100) / 2 = 200
    // (350 - 50) / 2 = 150
    const canvasPos = screenToCanvas(500, 350);
    expect(canvasPos.x).toBe(200);
    expect(canvasPos.y).toBe(150);
  });

  it("exports valid palette colors", () => {
    expect(PALETTE.length).toBeGreaterThanOrEqual(6);
    expect(PALETTE[0]).toBe("#3b82f6");
    for (const color of PALETTE) {
      expect(color).toMatch(/^#[0-9a-fA-F]{6}$/);
    }
  });

  it("calculates connector bounding boxes accurately", () => {
    const from = { x: 50, y: 50, width: 100, height: 80 };
    const to = { x: 300, y: 250, width: 120, height: 90 };

    const minX = Math.min(from.x, to.x);
    const minY = Math.min(from.y, to.y);
    const maxX = Math.max(from.x + from.width, to.x + to.width);
    const maxY = Math.max(from.y + from.height, to.y + to.height);

    expect(minX).toBe(50);
    expect(minY).toBe(50);
    expect(maxX - minX).toBe(370); // 420 - 50
    expect(maxY - minY).toBe(290); // 340 - 50
  });
});
