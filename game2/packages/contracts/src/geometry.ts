/** A point or vector in metres. World space is right-handed with Y up. */
export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface Bounds3 {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** Static collision triangles in world space. Positions are 3 floats per vertex, indices 3 per triangle. */
export interface CollisionMesh {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
  readonly bounds: Bounds3;
}

export interface RayHit {
  readonly distance: number;
  readonly point: Vec3;
  readonly normal: Vec3;
}
