import {
  AmbientLight,
  Box3,
  DirectionalLight,
  OrthographicCamera,
  PMREMGenerator,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { Object3D } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export interface WeaponIconOptions {
  readonly widthPx: number;
  readonly heightPx: number;
}

/** Share of the picture left empty around the weapon. */
const MARGIN = 0.08;

/**
 * Draws a weapon once, from the side with the barrel to the right, on a transparent background, and returns it as a
 * data URL. `model` is a weapon prop in metres with the barrel along +Z and up along +Y (the shape every rifle prop
 * of the character view has). A small renderer of its own is used and disposed, so the game's renderer is untouched.
 * Returns undefined when the picture cannot be made.
 */
export function renderWeaponIcon(doc: Document, model: Object3D, options: WeaponIconOptions): string | undefined {
  const canvas = doc.createElement('canvas');
  // Twice the displayed size, so the picture stays sharp on dense screens.
  canvas.width = options.widthPx * 2;
  canvas.height = options.heightPx * 2;
  let renderer: WebGLRenderer | undefined;
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    renderer.setSize(canvas.width, canvas.height, false);
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);

    const scene = new Scene();
    const pmrem = new PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 1.1;
    scene.add(new AmbientLight(0xffffff, 0.8));
    const key = new DirectionalLight(0xffffff, 2);
    key.position.set(-3, 4, -2);
    scene.add(key);
    scene.add(model);
    model.updateMatrixWorld(true);

    const box = new Box3().setFromObject(model, true);
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    // The camera looks along +X from the -X side: screen right is +Z, so the barrel points right.
    const aspect = canvas.width / canvas.height;
    const halfWidth = (size.z / 2) * (1 + MARGIN * 2);
    const halfHeight = Math.max(halfWidth / aspect, (size.y / 2) * (1 + MARGIN * 2));
    const camera = new OrthographicCamera(-halfHeight * aspect, halfHeight * aspect, halfHeight, -halfHeight, 0.01, 20);
    camera.position.set(center.x - 5, center.y, center.z);
    camera.lookAt(center);
    camera.updateMatrixWorld(true);

    renderer.render(scene, camera);
    return canvas.toDataURL('image/png');
  } catch {
    return undefined;
  } finally {
    model.removeFromParent();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
