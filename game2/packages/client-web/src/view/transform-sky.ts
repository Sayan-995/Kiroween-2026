import { DoubleSide, LinearFilter, Mesh, MeshBasicMaterial, SphereGeometry, SRGBColorSpace, TextureLoader } from 'three';
import type { Scene, Texture } from 'three';
import type { Vec3 } from '@game2/contracts';

/** The orb grows in the first share of the effect and shrinks again in the last share. */
const FADE_IN_SHARE = 0.35;
const FADE_OUT_SHARE = 0.4;
/** Radius of the orb at its biggest, in metres. */
const ORB_RADIUS = 0.7;
/** The picture is multiplied by this grey-green, which makes it paler and darker so that it sits in the landscape. */
const PALE_TINT = 0x9fb0ac;
const SEGMENTS_WIDE = 48;
const SEGMENTS_HIGH = 24;

/**
 * A small orb that wraps the character while it changes form. The panorama is painted on it. It grows, then shrinks
 * again; the bodies trade places while it is at its biggest.
 */
export interface TransformSky {
  /** Starts the effect. */
  play(): void;
  /** Moves the effect on. `center` is the middle of the character. */
  update(center: Vec3, deltaSeconds: number): void;
  dispose(): void;
}

export async function createTransformSky(scene: Scene, textureUrl: string, durationSeconds: number): Promise<TransformSky> {
  const texture: Texture = await new TextureLoader().loadAsync(textureUrl);
  texture.colorSpace = SRGBColorSpace;
  // One big picture that is only seen briefly: no mipmaps keeps the memory and the load time down.
  texture.generateMipmaps = false;
  texture.minFilter = LinearFilter;
  const material = new MeshBasicMaterial({ map: texture, color: PALE_TINT, side: DoubleSide, fog: false, toneMapped: false });
  const mesh = new Mesh(new SphereGeometry(1, SEGMENTS_WIDE, SEGMENTS_HIGH), material);
  mesh.name = 'transform-sky';
  mesh.frustumCulled = false;
  mesh.visible = false;
  scene.add(mesh);

  let elapsed = durationSeconds;

  const envelope = (p: number): number => {
    const rise = Math.min(1, p / FADE_IN_SHARE);
    const fall = Math.min(1, (1 - p) / FADE_OUT_SHARE);
    const t = Math.max(0, Math.min(rise, fall));
    return t * t * (3 - 2 * t);
  };

  return {
    play(): void {
      elapsed = 0;
      mesh.visible = true;
    },
    update(center: Vec3, deltaSeconds: number): void {
      if (elapsed >= durationSeconds) {
        mesh.visible = false;
        return;
      }
      elapsed += deltaSeconds;
      mesh.position.set(center.x, center.y, center.z);
      mesh.scale.setScalar(Math.max(0.001, ORB_RADIUS * envelope(Math.min(1, elapsed / durationSeconds))));
      // A slow turn, so that the panorama is alive while it is on screen.
      mesh.rotation.y = elapsed * 0.6;
    },
    dispose(): void {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}
