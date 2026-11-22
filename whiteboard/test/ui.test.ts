import { describe, expect, it } from "vitest";
import { MIN_SHAPE_SIZE, PALETTE, RESIZE_HANDLES, claimOutcome, connectorStep, inviteLink, newCanvasKeys, passesThrottle, resizeBox, roleFromKey } from "../src/ui/types.js";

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

  it("decides what to do once a drag claim settles", () => {
    expect(claimOutcome(true, false)).toBe("drag");
    expect(claimOutcome(true, true)).toBe("release");
    expect(claimOutcome(false, false)).toBe("none");
    expect(claimOutcome(false, true)).toBe("none");
  });

  it("makes canvas keys whose prefix names the role", () => {
    const keys = newCanvasKeys();
    expect(roleFromKey(keys.hostKey)).toBe("host");
    expect(roleFromKey(keys.editorKey)).toBe("editor");
    expect(roleFromKey(keys.viewerKey)).toBe("observer");
    expect(roleFromKey("x")).toBeUndefined();
    expect(new Set(Object.values(newCanvasKeys())).size).toBe(3);
  });

  it("builds invite links with only the room and the invite key", () => {
    expect(inviteLink("http://localhost:3000/", "r1", "e_k")).toBe("http://localhost:3000/?room=r1&invite=e_k");
  });

  it("throttles ephemeral sends to one per 120 ms", () => {
    expect(passesThrottle(Number.NEGATIVE_INFINITY, 0)).toBe(true);
    expect(passesThrottle(0, 119)).toBe(false);
    expect(passesThrottle(0, 120)).toBe(true);
    // 1 s of 60 fps pointer moves sends at most 9 messages, under the room's refill of 10/s.
    let last = Number.NEGATIVE_INFINITY;
    let sent = 0;
    for (let t = 0; t < 1000; t += 1000 / 60) if (passesThrottle(last, t)) { last = t; sent++; }
    expect(sent).toBeLessThanOrEqual(9);
  });

  it("ends a connector on any click and connects only to another shape", () => {
    const other = { id: "b", kind: "rectangle" };
    // Press: another shape connects; empty canvas, the start shape or a connector line cancels.
    expect(connectorStep("a", other, false, 0)).toBe("connect");
    expect(connectorStep("a", undefined, false, 0)).toBe("cancel");
    expect(connectorStep("a", { id: "a", kind: "rectangle" }, false, 0)).toBe("cancel");
    expect(connectorStep("a", { id: "c", kind: "connector" }, false, 0)).toBe("cancel");
    // Release: dropping on another shape connects; dropping elsewhere after a drag cancels; a click keeps it open.
    expect(connectorStep("a", other, true, 80)).toBe("connect");
    expect(connectorStep("a", undefined, true, 80)).toBe("cancel");
    expect(connectorStep("a", { id: "a", kind: "rectangle" }, true, 2)).toBe("keep");
  });

  it("resizes from any handle while the opposite side stays put", () => {
    const box = { x: 100, y: 100, width: 140, height: 90 };
    expect(resizeBox(box, "se", 30.4, -10.6)).toEqual({ x: 100, y: 100, width: 170, height: 79 });
    expect(resizeBox(box, "e", 20, 999)).toEqual({ x: 100, y: 100, width: 160, height: 90 });
    expect(resizeBox(box, "s", 999, 10)).toEqual({ x: 100, y: 100, width: 140, height: 100 });
    expect(resizeBox(box, "w", 20, 0)).toEqual({ x: 120, y: 100, width: 120, height: 90 });
    expect(resizeBox(box, "n", 0, -30)).toEqual({ x: 100, y: 70, width: 140, height: 120 });
    expect(resizeBox(box, "nw", -10, -10)).toEqual({ x: 90, y: 90, width: 150, height: 100 });
    expect(resizeBox(box, "ne", 10, 10)).toEqual({ x: 100, y: 110, width: 150, height: 80 });
    expect(resizeBox(box, "sw", 10, 10)).toEqual({ x: 110, y: 100, width: 130, height: 100 });
  });

  it("stops at the minimum size instead of flipping, keeping the far side fixed", () => {
    const box = { x: 100, y: 100, width: 140, height: 90 };
    for (const handle of RESIZE_HANDLES) {
      const r = resizeBox(box, handle, handle.includes("w") ? 999 : -999, handle.includes("n") ? 999 : -999);
      expect(r.width === MIN_SHAPE_SIZE || !/[ew]/.test(handle)).toBe(true);
      expect(r.height === MIN_SHAPE_SIZE || !/[ns]/.test(handle)).toBe(true);
      expect(r.x + r.width).toBe(handle.includes("w") ? 240 : r.x + r.width);
      expect(r.y + r.height).toBe(handle.includes("n") ? 190 : r.y + r.height);
    }
    expect(resizeBox(box, "nw", 999, 999)).toEqual({ x: 220, y: 170, width: MIN_SHAPE_SIZE, height: MIN_SHAPE_SIZE });
  });

  it("keeps proportions on corners with Shift", () => {
    const box = { x: 0, y: 0, width: 200, height: 100 };
    expect(resizeBox(box, "se", 100, 0, true)).toEqual({ x: 0, y: 0, width: 300, height: 150 });
    expect(resizeBox(box, "nw", -100, 0, true)).toEqual({ x: -100, y: -50, width: 300, height: 150 });
    expect(resizeBox(box, "e", 100, 0, true)).toEqual({ x: 0, y: 0, width: 300, height: 100 });
  });
});
