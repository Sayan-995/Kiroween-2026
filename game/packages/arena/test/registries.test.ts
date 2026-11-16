import { describe, expect, it } from "vitest";
import {
  DuplicateStrategyIdError,
  createWallShapeRegistry,
  createZoneLayoutRegistry,
  type WallShapeStrategy,
  type ZoneLayoutStrategy,
} from "../src/data/generator/registries/index.js";

const wall = (id: string): WallShapeStrategy => ({ id, minSegments: 1, maxSegments: 4, build: () => [] });
const layout = (id: string): ZoneLayoutStrategy => ({
  id,
  build: () => ({ zones: [], pathways: [], crossLinks: [] }),
});

describe("wall shape registry", () => {
  it("returns registered strategies and lists ids", () => {
    const a = wall("straight");
    const reg = createWallShapeRegistry([wall("L"), a]);
    expect(reg.get("straight")).toBe(a);
    expect(reg.get("missing")).toBeUndefined();
    expect(reg.ids()).toEqual(["L", "straight"]);
  });

  it("rejects duplicate ids with a named error", () => {
    expect(() => createWallShapeRegistry([wall("U"), wall("U")])).toThrow(DuplicateStrategyIdError);
  });

  it("keeps a strategy invisible to a second registry in the same process", () => {
    const first = createWallShapeRegistry([wall("straight"), wall("extra")]);
    const second = createWallShapeRegistry([wall("straight")]);
    expect(first.get("extra")).toBeDefined();
    expect(second.get("extra")).toBeUndefined();
    expect(second.ids()).toEqual(["straight"]);
  });

  it("copies its input and is immutable", () => {
    const input = [wall("straight")];
    const reg = createWallShapeRegistry(input);
    input.push(wall("late"));
    expect(reg.get("late")).toBeUndefined();
    expect(Object.isFrozen(reg)).toBe(true);
    expect(Object.isFrozen(reg.ids())).toBe(true);
  });
});

describe("zone layout registry", () => {
  it("returns registered strategies and lists ids", () => {
    const a = layout("center-arms-diamond");
    const reg = createZoneLayoutRegistry([a]);
    expect(reg.get("center-arms-diamond")).toBe(a);
    expect(reg.ids()).toEqual(["center-arms-diamond"]);
  });

  it("rejects duplicate ids with a named error", () => {
    expect(() => createZoneLayoutRegistry([layout("x"), layout("x")])).toThrow(DuplicateStrategyIdError);
  });

  it("keeps a strategy invisible to a second registry in the same process", () => {
    const first = createZoneLayoutRegistry([layout("custom")]);
    const second = createZoneLayoutRegistry([layout("other")]);
    expect(first.get("custom")).toBeDefined();
    expect(second.get("custom")).toBeUndefined();
    expect(second.ids()).toEqual(["other"]);
  });
});
