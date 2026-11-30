import { type Material, type Mesh, type Object3D } from 'three';

/**
 * The exported material is alpha-blended, but its texture is opaque except for the feather tips. Blending turns off
 * depth writes, so wings, body and tail are sorted wrongly and the bird looks see-through from the front and the back.
 * This makes it a cut-out material instead: opaque, with a hard edge where the texture is transparent.
 */
export function makeEagleOpaque(model: Object3D): void {
  model.traverse((child) => {
    const mesh = child as Mesh;
    if (mesh.isMesh !== true) return;
    const materials: Material[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const material of materials) {
      material.transparent = false;
      material.depthWrite = true;
      material.alphaTest = 0.45;
      material.needsUpdate = true;
    }
  });
}
