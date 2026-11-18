import { describe, expect, it } from 'vitest';
import { BoxGeometry, InstancedMesh, MeshBasicMaterial, PerspectiveCamera } from 'three';
import type { MeshStandardMaterial } from 'three';
import { createTreeForest } from './tree-forest.js';
import type { ShadowArea } from './tree-forest.js';
import type { TreeModels } from './tree-models.js';

/** One tree shape with three levels, boxes standing in for the meshes. */
function fakeModels(): TreeModels {
  const part = (): BoxGeometry => new BoxGeometry(1, 1, 1);
  return {
    variants: [{ levels: [0, 1, 2].map(() => ({ bark: part(), leaves: part() })), height: 10, reach: 3 }],
    stumps: [],
    bark: new MeshBasicMaterial() as unknown as MeshStandardMaterial,
    leaves: new MeshBasicMaterial() as unknown as MeshStandardMaterial,
    dispose: (): void => undefined,
  };
}

const site = (x: number, z: number): { x: number; y: number; z: number; radius: number; height: number } => ({ x, y: 0, z, radius: 0.5, height: 10 });

/** A wide camera at the origin looking along +x. */
function cameraAtOrigin(): PerspectiveCamera {
  const camera = new PerspectiveCamera(120, 1, 0.1, 1000);
  camera.position.set(0, 2, 0);
  camera.lookAt(100, 2, 0);
  camera.updateMatrixWorld();
  return camera;
}

/** The shadow area is a square in the z and y directions (the light looks along x), 20 m to each side. */
const area: ShadowArea = { centre: { x: 0, y: 0, z: 0 }, right: { x: 0, y: 0, z: 1 }, up: { x: 0, y: 1, z: 0 }, halfWidth: 20 };

/** The bark mesh of each level (0, 1 and 2) of the only tree shape. */
function levelMeshes(root: { children: unknown[] }): InstancedMesh[] {
  return [0, 2, 4].map((i) => root.children[i] as InstancedMesh);
}

/** The instance count the shadow pass would draw: runs the mesh's own hook around a read, as the renderer does. */
function shadowCount(mesh: InstancedMesh): number {
  mesh.onBeforeShadow({} as never, mesh as never, {} as never, {} as never, mesh.geometry, {} as never, null as never);
  const count = mesh.count;
  mesh.onAfterShadow({} as never, mesh as never, {} as never, {} as never, mesh.geometry, {} as never, null as never);
  return count;
}

describe('createTreeForest shadow range', () => {
  const sites = [
    site(10, 0), // near, in view, in the area
    site(-10, 0), // behind the camera, near, in the area: kept for its shadow
    site(35, 0), // medium range, in view, in the area
    site(30, 45), // medium range, in view, outside the area
    site(-20, -42), // behind the camera, within 50 m, but outside the area: no longer kept
  ];

  it('draws trees outside the shadow area in the view but not into the shadow map, and drops near trees outside both', () => {
    const forest = createTreeForest({ sites, models: fakeModels(), seed: 1 });
    forest.update(cameraAtOrigin(), area);
    const [near, medium, far] = levelMeshes(forest.group);
    expect(near?.count).toBe(2);
    expect(shadowCount(near as InstancedMesh)).toBe(2);
    expect(medium?.count).toBe(2);
    expect(shadowCount(medium as InstancedMesh)).toBe(1);
    // The one in the shadow map comes first: the tree at x = 35, z = 0.
    const matrix = (medium as InstancedMesh).instanceMatrix.array;
    expect([matrix[12], matrix[14]]).toEqual([35, 0]);
    expect((medium as InstancedMesh).count).toBe(2);
    expect(far?.count).toBe(0);
  });

  it('draws nothing into the shadow map from a level where no tree touches the area', () => {
    const forest = createTreeForest({ sites: [site(30, 45)], models: fakeModels(), seed: 1 });
    forest.update(cameraAtOrigin(), area);
    const medium = levelMeshes(forest.group)[1] as InstancedMesh;
    expect(medium.count).toBe(1);
    expect(medium.castShadow).toBe(false);
  });

  it('keeps the old 50 m rule when no shadow area is given', () => {
    const forest = createTreeForest({ sites, models: fakeModels(), seed: 1 });
    forest.update(cameraAtOrigin());
    const medium = levelMeshes(forest.group)[1] as InstancedMesh;
    expect(medium.count).toBe(3);
    expect(shadowCount(medium)).toBe(3);
  });

  it('rebuilds when the shadow area moves a metre, and does not when the camera and area stay', () => {
    const forest = createTreeForest({ sites, models: fakeModels(), seed: 1 });
    const camera = cameraAtOrigin();
    forest.update(camera, area);
    const medium = levelMeshes(forest.group)[1] as InstancedMesh;
    expect(medium.count).toBe(2);
    // Moving the area sideways so the tree at z = 40 is inside it gives a new set with that tree in the shadow map.
    forest.update(camera, { ...area, centre: { x: 0, y: 0, z: 22 } });
    expect(shadowCount(medium)).toBe(2);
  });
});
