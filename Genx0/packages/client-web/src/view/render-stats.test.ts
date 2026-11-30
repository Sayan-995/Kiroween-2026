import { describe, expect, it } from 'vitest';
import { BoxGeometry, Group, InstancedMesh, Mesh, MeshBasicMaterial } from 'three';
import type { BufferGeometry, Camera, Material, Scene, WebGLRenderer } from 'three';
import { OTHER_LABEL, createRenderStats } from './render-stats.js';

const material = new MeshBasicMaterial();

/** Calls the hook the renderer would call for one draw of `mesh`. */
function drawMain(mesh: Mesh): void {
  const geometry: BufferGeometry = mesh.geometry;
  mesh.onBeforeRender({} as WebGLRenderer, {} as Scene, {} as Camera, geometry, material as Material, null as never);
}

function drawShadow(mesh: Mesh): void {
  mesh.onBeforeShadow({} as WebGLRenderer, {} as Scene, {} as Camera, {} as Camera, mesh.geometry, material as Material, null as never);
}

describe('render stats', () => {
  it('counts triangles and calls per group, instances included, and ranks by cost', () => {
    const root = new Group();
    const box = new Mesh(new BoxGeometry(1, 1, 1), material); // 12 triangles
    const crowd = new InstancedMesh(new BoxGeometry(1, 1, 1), material, 10); // 120 triangles
    root.add(box, crowd);
    const stats = createRenderStats();
    stats.track('single', box);
    stats.track('crowd', crowd);

    stats.beginFrame();
    drawMain(box);
    drawMain(crowd);
    drawShadow(crowd);
    stats.endFrame({ calls: 5, triangles: 400 });

    const byLabel = new Map(stats.ranked.map((entry) => [entry.label, entry]));
    expect(byLabel.get('single')).toMatchObject({ calls: 1, triangles: 12 });
    expect(byLabel.get('crowd')).toMatchObject({ calls: 1, triangles: 120, shadowCalls: 1, shadowTriangles: 120 });
    expect(byLabel.get(OTHER_LABEL)).toMatchObject({ calls: 2, triangles: 148 });
    expect(stats.ranked.map((entry) => entry.label)).toEqual(['crowd', OTHER_LABEL, 'single']);
  });

  it('picks up meshes added later, honours the filter, and clears at the start of a frame', () => {
    const root = new Group();
    const stats = createRenderStats();
    stats.track('all', root, (mesh) => mesh.name !== 'skip');
    const late = new Mesh(new BoxGeometry(1, 1, 1), material);
    const skipped = new Mesh(new BoxGeometry(1, 1, 1), material);
    skipped.name = 'skip';
    root.add(late, skipped);
    stats.refresh();

    stats.beginFrame();
    drawMain(late);
    drawMain(skipped);
    stats.endFrame({ calls: 2, triangles: 24 });
    expect(stats.ranked.find((entry) => entry.label === 'all')).toMatchObject({ calls: 1, triangles: 12 });

    stats.beginFrame();
    expect(stats.ranked.find((entry) => entry.label === 'all')).toMatchObject({ calls: 0, triangles: 0 });
  });
});
