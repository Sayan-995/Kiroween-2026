import type { CollisionMesh } from '@game2/contracts';
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial } from 'three';

/** Wireframe of the Collision_Mesh, built from the same arrays the physics uses (not from the visual terrain). */
export function createCollisionOverlay(mesh: CollisionMesh): Mesh {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(mesh.positions, 3));
  geometry.setIndex(new BufferAttribute(mesh.indices, 1));
  const material = new MeshBasicMaterial({ color: 0x00ff88, wireframe: true, transparent: true, opacity: 0.55, depthTest: false });
  const overlay = new Mesh(geometry, material);
  overlay.renderOrder = 999;
  overlay.frustumCulled = false;
  overlay.visible = false;
  return overlay;
}
