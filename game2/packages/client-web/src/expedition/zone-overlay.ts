import type { PhysicsWorld, ZoneConfig } from '@game2/contracts';
import { BufferGeometry, Group, LineBasicMaterial, LineLoop, LineSegments, Vector3 } from 'three';

export interface ZoneOverlay {
  readonly root: Group;
  toggle(): void;
  dispose(): void;
}

function groundPoint(world: PhysicsWorld, x: number, z: number, fallbackY: number): Vector3 {
  const hit = world.raycast({ x, y: 1000, z }, { x: 0, y: -1, z: 0 }, 2000);
  return new Vector3(x, hit?.point.y ?? fallbackY, z);
}

function marker(world: PhysicsWorld, x: number, y: number, z: number, material: LineBasicMaterial): LineSegments {
  const point = groundPoint(world, x, z, y);
  const size = 0.8;
  const geometry = new BufferGeometry().setFromPoints([
    new Vector3(point.x - size, point.y + 0.05, point.z), new Vector3(point.x + size, point.y + 0.05, point.z),
    new Vector3(point.x, point.y + 0.05, point.z - size), new Vector3(point.x, point.y + 0.05, point.z + size),
  ]);
  return new LineSegments(geometry, material);
}

/** Builds a hidden, ground-conforming zone and point-of-interest wireframe. */
export function createZoneOverlay(zones: ZoneConfig, world: PhysicsWorld): ZoneOverlay {
  const root = new Group();
  root.name = 'expedition-zone-overlay';
  root.visible = false;
  const materials: LineBasicMaterial[] = [];
  const geometries: BufferGeometry[] = [];

  for (const zone of zones.zones) {
    const outlineMaterial = new LineBasicMaterial({ color: 0x58d8ff, transparent: true, opacity: 0.8, depthTest: false });
    const outlineGeometry = new BufferGeometry().setFromPoints(zone.polygon.map(([x, z]) => groundPoint(world, x / 100, z / 100, 0)));
    const outline = new LineLoop(outlineGeometry, outlineMaterial);
    outline.renderOrder = 1000;
    root.add(outline);
    materials.push(outlineMaterial);
    geometries.push(outlineGeometry);

    for (const point of zone.points) {
      const pointMaterial = new LineBasicMaterial({ color: 0xffd166, depthTest: false });
      const pointMarker = marker(world, point.at.x / 100, point.at.y / 100, point.at.z / 100, pointMaterial);
      pointMarker.renderOrder = 1001;
      root.add(pointMarker);
      materials.push(pointMaterial);
      geometries.push(pointMarker.geometry);
    }
  }

  return {
    root,
    toggle(): void {
      root.visible = !root.visible;
    },
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
      root.removeFromParent();
    },
  };
}
