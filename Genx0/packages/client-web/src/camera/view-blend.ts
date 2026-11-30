import { Vector3 } from 'three';
import type { Camera } from 'three';

const smoothstep = (x: number): number => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/**
 * Smooths the jump of the camera when the view changes (first person to chase and back).
 * Call `begin` with the camera as it was drawn last frame, then `apply` after each frame's camera update.
 */
export interface ViewBlend {
  begin(camera: Camera): void;
  apply(camera: Camera, deltaSeconds: number): void;
}

export function createViewBlend(seconds: number): ViewBlend {
  const from = new Vector3();
  let elapsed = seconds;
  return {
    begin(camera): void {
      from.copy(camera.position);
      elapsed = 0;
    },
    apply(camera, deltaSeconds): void {
      if (elapsed >= seconds) return;
      elapsed += deltaSeconds;
      camera.position.lerpVectors(from, camera.position, smoothstep(elapsed / seconds));
    },
  };
}
