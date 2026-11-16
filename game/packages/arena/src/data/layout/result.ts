export type Result<T, E> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly E[] };

export interface ValidationError {
  readonly code: string;
  /** Field path, for example `placements[3].position.x` or `header.arenaSize.width`. */
  readonly path: string;
  readonly message: string;
  /** Present when the error is inside a Placement with a readable id. */
  readonly placementId?: string;
}
