import type { AssetRegistry } from '../data/registry/types.js';

export const CONFIG_VERSION = 1 as const;

/** How many items of a category a config asks for. */
export type CountSpec =
  | { readonly mode: 'absolute'; readonly min: number; readonly max: number }
  | { readonly mode: 'density'; readonly per100m2: number };

export interface ThemeConfig {
  readonly id: string;
  readonly ground: string;
  readonly boundary: string;
  readonly wallSegments: readonly string[];
  readonly bush: readonly string[];
  readonly tree: readonly string[];
  readonly rock: readonly string[];
  readonly plant: readonly string[];
  readonly barrel: readonly string[];
  readonly crate: readonly string[];
}

export interface ArenaConfig {
  readonly configVersion: 1;
  readonly id: string;
  readonly size: { readonly width: number; readonly depth: number };
  readonly boundary: { readonly height: number; readonly thickness: number };
  readonly ground: { readonly tileSize: number; readonly tintRange: number; readonly variation: boolean };
  readonly centerZone: { readonly radius: number | 'auto' };
  readonly corridors: {
    readonly width: number | 'auto';
    readonly crossLinkRings: number | 'auto';
    readonly zoneLayout: string;
  };
  readonly agentRadius: number;
  readonly reachabilityCell: number | 'auto';
  readonly counts: {
    readonly wallFormations: CountSpec;
    readonly wallShapes: readonly string[];
    readonly bushClusters: CountSpec;
    readonly trees: CountSpec;
    readonly rocks: CountSpec;
    readonly plants: CountSpec;
    readonly barrels: CountSpec;
    readonly crates: CountSpec;
    readonly coverGroups: CountSpec;
  };
  readonly theme: ThemeConfig;
  readonly triangleBudget: number;
  readonly glbSizeLimitBytes: number;
  readonly generation: { readonly maxAttempts: number };
}

export interface ConfigError {
  readonly code: string;
  /** JSON path, for example `theme.tree[2]`. */
  readonly path: string;
  readonly message: string;
}

/** Injected id sets and registry the config is checked against. */
export interface ConfigDeps {
  readonly registry: AssetRegistry;
  readonly wallShapes: ReadonlySet<string>;
  readonly zoneLayouts: ReadonlySet<string>;
}

export type ConfigResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly errors: readonly ConfigError[] };
