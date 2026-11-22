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
 * textures to the graphics card, which stalls that frame. This does it ahead: one body of every form is compiled, then the
 * bodies and the extras are added to the scene and drawn once into a small picture that is never shown, with the shadow map.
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
  // The world is drawn into a half-float picture by the post-processing, so the shaders made here are the same ones.
  const target = new WebGLRenderTarget(64, 64, { type: HalfFloatType });
  const previousTarget = renderer.getRenderTarget();
  try {
    // Compiled in parallel where the browser can, with the scene's lights and fog, while the bodies are not in the scene
    // yet: this can run while the game is playing, and no frame drawn meanwhile may show them.
    await renderer.compileAsync(group, camera, scene);
    // Then drawn once, with the shadow map, in one go, so nothing else is drawn while they are in the scene.
    scene.add(group);
    for (const extra of extras) extra.show();
    renderer.setRenderTarget(target);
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