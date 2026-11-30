import type { PhysicsWorld, Vec3 } from '@game2/contracts';
import type { ChaseConfig } from '@game2/sim';
import type { PerspectiveCamera } from 'three';

/** The camera stays this far in front of terrain that is between it and the character. */
const WALL_MARGIN = 0.3;
const MIN_DISTANCE = 0.4;
/** Seconds that the camera takes to go from the ground distance to the flight distance and back. */
const MIX_SECONDS = 0.5;

export interface ChaseCamera {
  /**
   * Puts the camera behind and above the character, looking along (yaw, pitch). It sits closer while the character
   * walks and a little farther while it flies. Terrain between the character and the wanted position pulls the camera
   * in at once; when the way is free it eases back out.
   */
  update(camera: PerspectiveCamera, origin: Vec3, yaw: number, pitch: number, deltaSeconds: number, config: ChaseConfig, airborne: boolean): void;
  /** Forgets the eased distance, so the next update starts from the full distance. */
  reset(): void;
}

export function createChaseCamera(world: PhysicsWorld): ChaseCamera {
  let distance: number | undefined;
  /** 0 on the ground, 1 in the air. */
  let mix = 0;
  /** The point the camera orbits. It trails the bird a little, so the view is not bolted to it. */
  let focusPoint: Vec3 | undefined;
  return {
    reset(): void {
      distance = undefined;
      focusPoint = undefined;
    },
    update(camera, origin, yaw, pitch, deltaSeconds, config, airborne): void {
      mix += ((airborne ? 1 : 0) - mix) * (1 - Math.exp(-deltaSeconds / (MIX_SECONDS / 3)));
      const wantedDistance = config.groundDistance + (config.distance - config.groundDistance) * mix;
      const wantedHeight = config.groundHeight + (config.height - config.groundHeight) * mix;
      // On the ground the view never looks up: the camera stays above the bird and cannot reach its feet.
      const limit = (config.groundMaxPitchDeg * Math.PI) / 180;
      const viewPitch = Math.min(pitch, limit + (Math.PI / 2 - limit) * mix);
      const cosPitch = Math.cos(viewPitch);
      const forward = { x: -Math.sin(yaw) * cosPitch, y: Math.sin(viewPitch), z: -Math.cos(yaw) * cosPitch };
      const target = { x: origin.x, y: origin.y + wantedHeight, z: origin.z };
      const trail = config.lagSeconds <= 0 ? 1 : 1 - Math.exp(-deltaSeconds / config.lagSeconds);
      const previous = focusPoint ?? target;
      // A teleport (a respawn, a change of form) must not drag the camera across the map.
      const jumped = Math.hypot(target.x - previous.x, target.y - previous.y, target.z - previous.z) > 8;
      const focus = jumped ? target : { x: previous.x + (target.x - previous.x) * trail, y: previous.y + (target.y - previous.y) * trail, z: previous.z + (target.z - previous.z) * trail };
      focusPoint = focus;
      const back = { x: -forward.x, y: -forward.y, z: -forward.z };
      const hit = world.raycast(focus, back, wantedDistance + WALL_MARGIN);
      const free = hit === null ? wantedDistance : Math.max(MIN_DISTANCE, Math.min(wantedDistance, hit.distance - WALL_MARGIN));
      if (distance === undefined || free < distance) distance = free;
      else distance += (free - distance) * (1 - Math.exp(-deltaSeconds / config.followSeconds));
      camera.position.set(focus.x + back.x * distance, focus.y + back.y * distance, focus.z + back.z * distance);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(viewPitch, yaw, 0);
    },
  };
}
