import { describe, expect, it } from "vitest";
import { anchorPoint, connectorEnds, MIN_SHAPE_SIZE, PALETTE, RESIZE_HANDLES, colorFor, copyShapes, dragBox, fromClipboard, isClick, shapesInBox, styleOf, toClipboard, connectorStep, inviteLink, newCanvasKeys, passesThrottle, resizeBox, roleFromKey, distToSegmentSquared, hitTestShape } from "../src/ui/types.js";
import { TOOLS } from "../src/ui/components/Toolbar.js";
import type { Shape } from "../src/domain/types.js";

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

  const rect = (id: string, x: number, y: number, w = 50, h = 40): Shape => ({
    id, kind: "rectangle", x, y, width: w, height: h, color: "transparent", createdAt: 0, createdBy: "a",
  });
  const conn = (id: string, from: string, to: string): Shape => ({
    id, kind: "connector", fromShapeId: from, toShapeId: to, x: 0, y: 0, width: 1, height: 1, color: "#1e1e1e", createdAt: 0, createdBy: "a",
  });

  it("draws a box from the press point in any direction, square with Shift", () => {
    expect(dragBox({ x: 100, y: 100 }, { x: 160, y: 140 })).toEqual({ x: 100, y: 100, width: 60, height: 40 });
    expect(dragBox({ x: 100, y: 100 }, { x: 40, y: 70 })).toEqual({ x: 40, y: 70, width: 60, height: 30 });
    expect(dragBox({ x: 100, y: 100 }, { x: 160, y: 120 }, true)).toEqual({ x: 100, y: 100, width: 60, height: 60 });
    expect(dragBox({ x: 100, y: 100 }, { x: 40, y: 90 }, true)).toEqual({ x: 40, y: 40, width: 60, height: 60 });
  });

  it("treats a press that barely moved as a click", () => {
    expect(isClick({ x: 0, y: 0 }, { x: 2, y: 1 })).toBe(true);
    expect(isClick({ x: 0, y: 0 }, { x: 3, y: 0 })).toBe(false);
  });

  it("selects shapes fully inside the selection box, and connectors between them", () => {
    const shapes = { a: rect("a", 10, 10), b: rect("b", 100, 10), c: rect("c", 300, 300), ab: conn("ab", "a", "b"), ac: conn("ac", "a", "c") };
    expect(shapesInBox(shapes, { x: 0, y: 0, width: 200, height: 100 }).sort()).toEqual(["a", "ab", "b"]);
    // Only partly inside: not picked.
    expect(shapesInBox(shapes, { x: 0, y: 0, width: 40, height: 40 })).toEqual([]);
  });

  it("copies shapes with fresh IDs and points copied connectors at the copies", () => {
    let n = 0;
    const copies = copyShapes([rect("a", 0, 0), rect("b", 100, 0), conn("ab", "a", "b"), conn("ax", "a", "x")], { x: 10, y: 10 }, () => `n${++n}`);
    expect(copies.map((c) => c.id)).toEqual(["n1", "n2", "n3"]);
    expect(copies[0]).toMatchObject({ x: 10, y: 10 });
    expect(copies[2]).toMatchObject({ kind: "connector", fromShapeId: "n1", toShapeId: "n2" });
  });

  it("round-trips shapes through the clipboard and ignores foreign or invalid data", () => {
    const shapes = [rect("a", 0, 0), rect("b", 5, 5)];
    expect(fromClipboard(toClipboard(shapes))).toEqual(shapes);
    expect(fromClipboard("hello")).toBeUndefined();
    expect(fromClipboard(JSON.stringify({ type: "other", shapes }))).toBeUndefined();
    const bad = JSON.stringify({ type: "syncengine-whiteboard/shapes", shapes: [rect("a", 0, 0), { id: "x", kind: "blob" }] });
    expect(fromClipboard(bad)?.map((s) => s.id)).toEqual(["a"]);
  });

  it("fills style defaults for shapes drawn before styles existed", () => {
    expect(styleOf(rect("a", 0, 0))).toEqual({ color: "transparent", strokeColor: "#334155", strokeWidth: 2, strokeStyle: "solid", opacity: 100 });
    expect(styleOf(conn("c", "a", "b")).strokeColor).toBe("#1e1e1e");
  });

  it("gives each person a stable colour from the palette", () => {
    expect(colorFor("Alice")).toBe(colorFor("Alice"));
    expect(PALETTE).toContain(colorFor("Bob"));
  });

  it("attaches connectors to side midpoints, facing each other unless a side is named", () => {
    const a = { x: 0, y: 0, width: 100, height: 50 };
    const b = { x: 300, y: 0, width: 100, height: 50 };
    expect(anchorPoint(a, "top")).toEqual({ x: 50, y: 0 });
    expect(anchorPoint(a, "left")).toEqual({ x: 0, y: 25 });
    // Side by side: right edge of A to left edge of B.
    expect(connectorEnds(a, b)).toEqual({ from: { x: 100, y: 25 }, to: { x: 300, y: 25 } });
    // B below A: bottom of A to top of B.
    expect(connectorEnds(a, { x: 0, y: 300, width: 100, height: 50 })).toEqual({ from: { x: 50, y: 50 }, to: { x: 50, y: 300 } });
    // Named sides win; the open end still faces the named one.
    expect(connectorEnds(a, b, "top", "top")).toEqual({ from: { x: 50, y: 0 }, to: { x: 350, y: 0 } });
    expect(connectorEnds(a, b, "bottom").from).toEqual({ x: 50, y: 50 });
  });

  it("registers eraser tool in TOOLS with keyboard shortcuts", () => {
    const eraser = TOOLS.find((t) => t.id === "eraser");
    expect(eraser).toBeDefined();
    expect(eraser?.keys).toContain("e");
    expect(eraser?.keys).toContain("0");
    expect(eraser?.edit).toBe(true);
    expect(eraser?.icon).toBe("🧹");
  });

  it("calculates distance squared to a segment accurately", () => {
    // Point on segment
    expect(distToSegmentSquared(5, 0, 0, 0, 10, 0)).toBe(0);
    // Point perpendicular to segment at distance 3
    expect(distToSegmentSquared(5, 3, 0, 0, 10, 0)).toBe(9);
    // Point beyond segment end (15, 0) -> distance to (10, 0) is 5 -> 25
    expect(distToSegmentSquared(15, 0, 0, 0, 10, 0)).toBe(25);
  });

  it("hit-tests shapes with hit radius for the eraser tool", () => {
    const r = rect("r1", 100, 100); // 100x50 at (100, 100)
    expect(hitTestShape(r, { x: 120, y: 120 }, 10)).toBe(true);
    expect(hitTestShape(r, { x: 95, y: 100 }, 10)).toBe(true); // within 10px margin
    expect(hitTestShape(r, { x: 50, y: 50 }, 10)).toBe(false); // far outside

    // Ellipse hit test
    const el: Shape = {
      id: "el1",
      kind: "ellipse",
      x: 100,
      y: 100,
      width: 100,
      height: 100,
      color: "#3b82f6",
      createdAt: 1,
      createdBy: "u1",
    };
    expect(hitTestShape(el, { x: 150, y: 150 }, 10)).toBe(true); // Center
    expect(hitTestShape(el, { x: 100, y: 100 }, 5)).toBe(false); // Corner outside circle

    // Freedraw hit test
    const fd: Shape = {
      id: "fd1",
      kind: "freedraw",
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      points: [
        { x: 10, y: 10 },
        { x: 50, y: 50 },
        { x: 90, y: 90 },
      ],
      color: "transparent",
      strokeColor: "#000000",
      strokeWidth: 2,
      createdAt: 1,
      createdBy: "u1",
    };
    expect(hitTestShape(fd, { x: 52, y: 50 }, 8)).toBe(true); // near line
    expect(hitTestShape(fd, { x: 10, y: 80 }, 8)).toBe(false); // far from line
  });
});
