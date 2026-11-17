import { Group, HalfFloatType, WebGLRenderTarget } from 'three';
import type { Camera, Mesh, Scene, WebGLRenderer } from 'three';
import type { ActorBody, BodyFactory } from './character/actor-body.js';

/** Something that is normally hidden and can be shown for the warm-up draw. */
export interface WarmUpExtra {
  show(): void;
  hide(): void;
}

export interface WarmUpOptions {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: Camera;
  /** One body of each is made, drawn once and thrown away. Geometry, materials and textures are shared with the real bodies. */
  readonly bodies: Iterable<BodyFactory>;
  readonly extras?: readonly WarmUpExtra[];
}

/**
 * The first time a body or effect is drawn, the browser compiles its shaders (also the ones for its shadow) and sends its
 * textures to the graphics card, which stalls that frame. This does it while the game loads: one body of every form and
 * the extras are added to the scene and drawn once into a small picture that is never shown, with the shadow map.
 */
export async function warmUpFirstUse(options: WarmUpOptions): Promise<void> {
  const { renderer, scene, camera } = options;
  const extras = options.extras ?? [];
  const group = new Group();
  group.name = 'warm-up';
  const made: ActorBody[] = [];
  for (const factory of options.bodies) {
    const body = factory();
    made.push(body);
    group.add(body.root);
  }
  // Drawn wherever the camera looks, and into the shadow map, so every shader they need is made.
  group.traverse((child) => {
    child.frustumCulled = false;
    const mesh = child as Mesh;
    if (mesh.isMesh === true) mesh.castShadow = true;
  });
  scene.add(group);
  for (const extra of extras) extra.show();
  // The world is drawn into a half-float picture by the post-processing, so the shaders made here are the same ones.
  const target = new WebGLRenderTarget(64, 64, { type: HalfFloatType });
  const previousTarget = renderer.getRenderTarget();
  try {
    renderer.setRenderTarget(target);
    // Compiles in parallel where the browser can; the draw below then finds the shaders ready.
    await renderer.compileAsync(scene, camera);
    renderer.shadowMap.needsUpdate = true;
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previousTarget);
    for (const extra of extras) extra.hide();
    for (const body of made) body.dispose();
    group.removeFromParent();
    target.dispose();
    // The real first frame draws the shadow map again without the warm-up bodies.
    renderer.shadowMap.needsUpdate = true;
  }
}