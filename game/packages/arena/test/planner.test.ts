import { describe, expect, it } from "vitest";
import type { Kind, Layout, Placement } from "../src/data/layout/index.js";
import { SCENE_GROUP_NAMES, planScene, sceneGroupForKind } from "../src/data/plan/index.js";
import { createAssetRegistry } from "../src/data/registry/registry.js";

const registry = createAssetRegistry();

const KIND_GROUPS: ReadonlyArray<readonly [Kind, string]> = [
  ["ground", "ground"],
  ["boundary", "boundary"],
  ["wall", "walls"],
  ["bush", "bushes"],
  ["tree", "trees"],
  ["rock", "cover"],
  ["barrel", "cover"],
  ["crate", "cover"],
  ["obstacle", "cover"],
  ["plant", "plants"],
  ["decoration", "plants"],
];

function place(id: string, kind: Kind, asset: string, group?: string): Placement {
  return {
    id,
    kind,
    asset,
    position: { x: 0, y: 0, z: 0 },
    yaw: 0,
    scale: 1,
    ...(group === undefined ? {} : { group }),
  };
}

function layoutOf(placements: Placement[]): Layout {
  return {
    header: {
      formatVersion: 1,
      arenaSize: { width: 60000, depth: 60000 },
      config: { id: "showdown-60", hash: "h" },
      coordinateConvention: "x-east,z-south,y-up,metres",
      groundVariation: { enabled: false, tintRange: 0 },
      boundary: { topHeight: 1000, thickness: 2000 },
      zones: [],
      pathways: [],
      crossLinks: [],
    },
    placements,
    hidingAreas: [],
  };
}

const all: Placement[] = [
  place("g1", "ground", "terrain/ground-tile"),
  place("bd1", "boundary", "terrain/boundary"),
  place("w2", "wall", "terrain/wall-seg-2", "formation-02"),
  place("w1", "wall", "terrain/wall-seg-1", "formation-01"),
  place("b2", "bush", "nature/Bush_Common", "cluster-02"),
  place("b1", "bush", "nature/Bush_Common", "cluster-01"),
  place("t1", "tree", "kenney/tree"),
  place("r1", "rock", "kenney/rocks"),
  place("ba1", "barrel", "kenney/barrel"),
  place("c1", "crate", "kenney/crate"),
  place("o1", "obstacle", "kenney/crate"),
  place("p1", "plant", "nature/Plant_1"),
  place("d1", "decoration", "kenney/flowers"),
];

describe("planner kind to group mapping", () => {
  it.each(KIND_GROUPS)("maps %s to %s", (kind, group) => {
    expect(sceneGroupForKind(kind)).toBe(group);
  });

  it("only maps to the seven scene groups", () => {
    for (const [kind] of KIND_GROUPS) {
      expect(SCENE_GROUP_NAMES).toContain(sceneGroupForKind(kind));
    }
  });

  it("has seven unique group names", () => {
    expect(SCENE_GROUP_NAMES).toHaveLength(7);
    expect(new Set(SCENE_GROUP_NAMES).size).toBe(7);
  });
});

describe("planScene", () => {
  it("emits one node per placement with the mapped group", () => {
    const r = planScene(layoutOf(all), registry);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.nodes).toHaveLength(all.length);
    const byId = new Map(r.value.nodes.map((n) => [n.placementId, n]));
    for (const p of all) {
      expect(byId.get(p.id)?.groupPath[0]).toBe(sceneGroupForKind(p.kind));
    }
    expect(r.value.sceneGroups).toEqual([...SCENE_GROUP_NAMES]);
  });

  it("is stable regardless of input order", () => {
    const a = planScene(layoutOf(all), registry);
    const b = planScene(layoutOf([...all].reverse()), registry);
    const c = planScene(layoutOf([...all.slice(5), ...all.slice(0, 5)]), registry);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it("orders nodes by group path then placement id", () => {
    const r = planScene(layoutOf(all), registry);
    if (!r.ok) throw new Error("expected ok");
    const keys = r.value.nodes.map((n) => `${n.groupPath.join("/")}#${n.placementId}`);
    expect(keys).toEqual([...keys].sort());
  });

  it("gives walls and bushes a two-level group path", () => {
    const r = planScene(layoutOf(all), registry);
    if (!r.ok) throw new Error("expected ok");
    const byId = new Map(r.value.nodes.map((n) => [n.placementId, n.groupPath]));
    expect(byId.get("w1")).toEqual(["walls", "formation-01"]);
    expect(byId.get("w2")).toEqual(["walls", "formation-02"]);
    expect(byId.get("b1")).toEqual(["bushes", "cluster-01"]);
    expect(byId.get("b2")).toEqual(["bushes", "cluster-02"]);
    expect(byId.get("t1")).toEqual(["trees"]);
  });

  it("reports unknown assets and returns no plan", () => {
    const r = planScene(
      layoutOf([place("t1", "tree", "nope/missing"), place("t2", "tree", "kenney/tree")]),
      registry,
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({
      code: "unknown-asset",
      path: "placements[0].asset",
      placementId: "t1",
    });
  });
});
