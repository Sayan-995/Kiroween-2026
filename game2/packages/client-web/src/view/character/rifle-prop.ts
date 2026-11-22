import { AdditiveBlending, BoxGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, Sprite, SpriteMaterial } from 'three';
import type { BufferGeometry, Object3D } from 'three';

type Axis = readonly [number, number, number];

export interface RiflePlacement {
  /** Where the rifle's grip point sits in the right-hand bone's space, in metres. */
  readonly position: Axis;
  /** Where the rifle's own X, Y (up) and Z (barrel) axes point, written in the right-hand bone's space. */
  readonly axes: { readonly x: Axis; readonly y: Axis; readonly z: Axis };
}

/**
 * Every rifle prop is built in metres with its grip point at the origin, the barrel along +Z and up along +Y.
 * Where it sits in the hand depends on the character's rig and aiming pose, so it is set per character
 * (ifleGrip in config/tpp-assets.json): the barrel axis is the direction from the right hand to the left hand
 * and up is the world's up, both written in the right-hand bone's space.
 */
export interface RiflePropInstance {
  readonly root: Object3D;
  /** Child at the tip of the barrel, in the prop's own space: the world position of this is where bullets leave. */
  readonly muzzle: Object3D;
  /** Shows the muzzle flash for the given number of seconds. */
  flash(seconds: number): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

function createFlashTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx !== null) {
    const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gradient.addColorStop(0, 'rgba(255,255,230,1)');
    gradient.addColorStop(0.35, 'rgba(255,190,80,0.8)');
    gradient.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 64, 64);
  }
  return new CanvasTexture(canvas);
}

export interface MuzzleFlash {
  readonly sprite: Sprite;
  flash(seconds: number): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

/** A short-lived glow. Add `sprite` to the muzzle object; its size is in the muzzle's units (metres). */
export function createMuzzleFlash(sizeMeters: number): MuzzleFlash {
  const texture = createFlashTexture();
  const material = new SpriteMaterial({ map: texture, blending: AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false });
  const sprite = new Sprite(material);
  sprite.scale.setScalar(sizeMeters);
  sprite.visible = false;
  let left = 0;
  return {
    sprite,
    flash(seconds: number): void {
      left = seconds;
      sprite.visible = true;
      material.rotation = (material.rotation + 1.7) % (Math.PI * 2);
    },
    update(deltaSeconds: number): void {
      if (left <= 0) return;
      left -= deltaSeconds;
      if (left <= 0) sprite.visible = false;
    },
    dispose(): void {
      material.dispose();
      texture.dispose();
    },
  };
}

/** Plain box-and-cylinder rifle, used when the M16 model cannot be loaded. */
export function createRiflePropInstance(): RiflePropInstance {
  const metal = new MeshStandardMaterial({ color: 0x2a2d30, metalness: 0.7, roughness: 0.45 });
  const polymer = new MeshStandardMaterial({ color: 0x1b1c1d, metalness: 0.1, roughness: 0.8 });
  const geometries: BufferGeometry[] = [];
  const root = new Group();
  root.name = 'rifle-prop';
  // The shapes below are modelled around the receiver; this moves the pistol grip to the origin.
  const body = new Group();
  body.position.set(0, 0.07, 0.08);
  root.add(body);

  const box = (w: number, h: number, d: number, x: number, y: number, z: number, material: MeshStandardMaterial): void => {
    const geometry = new BoxGeometry(w, h, d);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    body.add(mesh);
  };
  box(0.05, 0.1, 0.3, 0, 0, 0, metal); // receiver
  box(0.045, 0.045, 0.28, 0, 0.0, 0.29, polymer); // handguard
  box(0.04, 0.09, 0.22, 0, -0.02, -0.26, polymer); // stock
  box(0.035, 0.15, 0.06, 0, -0.12, 0.04, polymer); // magazine
  box(0.03, 0.05, 0.12, 0, 0.075, -0.02, metal); // sight
  const barrel = new CylinderGeometry(0.011, 0.011, 0.34, 8);
  geometries.push(barrel);
  const barrelMesh = new Mesh(barrel, metal);
  barrelMesh.rotation.x = Math.PI / 2;
  barrelMesh.position.set(0, 0.005, 0.6);
  body.add(barrelMesh);

  const muzzle = new Group();
  muzzle.name = 'muzzle';
  muzzle.position.set(0, 0.005 + 0.07, 0.78 + 0.08);
  root.add(muzzle);
  const flash = createMuzzleFlash(0.4);
  muzzle.add(flash.sprite);

  return {
    root,
    muzzle,
    flash: flash.flash,
    update: flash.update,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      metal.dispose();
      polymer.dispose();
      flash.dispose();
    },
  };
}
