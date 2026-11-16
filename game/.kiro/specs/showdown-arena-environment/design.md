# Design Document

## Overview

The Showdown arena environment is one TypeScript (strict) package, `@showdown/arena`, in a pnpm workspace under `game/`. It produces a top-down battle royale terrain from a single versioned JSON Layout. The arena size is not fixed. A typed `ArenaConfig` defines the size (30 m to 200 m per side, non-square allowed), the boundary, the ground, the centre zone, the corridors, the counts per category, the enabled asset theme, the triangle budget and the GLB size limit. The default is the `showdown-60` preset, a 60 m by 60 m arena. Wherever this document says "60 m", "3600 m2" or "250,000", it describes the default preset, and the real value always comes from the ArenaConfig. The package has no dependency on SyncEngine and contains no game logic.

The Layout is the only source of truth. Everything else is derived and rebuildable:

- The ArenaConfig is the single place to change the map. It is data, validated by `zod`, hashed, and recorded in the Layout header.
- The Generator turns a Seed and an ArenaConfig into a Layout.
- The Layout_Schema parses and validates a Layout and runs the rule checks (counts, zones, overlap, connectivity, budget).
- The Footprint_Query reads footprints from a Layout without touching any 3D object.
- The Scene_Builder turns a Layout and an injected Asset_Loader into a Three.js scene.
- The Exporter turns the same Layout into one self-contained `arena.glb`.
- The Preview_Viewer shows either result with a top-down camera and a debug overlay.

Design decisions and rationale:

| Decision | Rationale |
| --- | --- |
| Split the package into `data` (no Three.js, no DOM) and `render` (Three.js) source trees, plus a `viewer` app tree | Requirement 13.2 and 17.24 need the data modules to compile without Three.js or DOM globals. A directory split plus a compiled-output scan test enforces it. |
| A pure Planner turns a Layout into a ScenePlan (ordered nodes with group path, asset id, transform, Kind, Placement id). The Scene_Builder and the Exporter both consume the plan | Group names, Placement ids and node paths are decided in one place, so the scene and the GLB cannot drift (Requirements 17.5, 17.14). |
| Rules use integer arithmetic on millimetres and a whole-degree sine and cosine table | `Math.sin` and `Math.cos` are not guaranteed bit-identical across engines. Integer geometry keeps validation and generation identical across operating systems (Requirements 12.1, 11.13). Integer millimetres stay exact for arenas up to 200 m (see Integer range and grid bounds). |
| One `ArenaConfig` replaces every hard-coded size, count and budget. Presets are frozen config values, and the Layout header records the config id and hash | Anyone can change the map by editing data. The validator checks a Layout against the config that produced it, and the same config plus Seed gives the same bytes (Requirements 18.1, 18.10, 18.11, 18.12). |
| Wall shapes, the zone layout and extra rules are injected registries passed to factories, never global | A variant can add or replace behaviour without forking the package, and two generators in one process share nothing (Requirements 13.5, 18.15). |
| Seeded generation uses `pure-rand` (xoroshiro128plus) | Audited, deterministic, small, and already the generator behind `fast-check`. No hand-written PRNG (Requirements 12.2, 13.7). |
| Ground, boundary and walls are Three.js primitive geometry (`PlaneGeometry`, `BoxGeometry`) with UVs pointing at swatches of the Kenney `colormap.png` palette | The assets contain no ground tile at Y equal to 0 (Kenney `block-grass-*` is 1 m tall) and no stone wall. A palette swatch gives a real texture map and keeps one shared texture for the whole terrain. |
| The Exporter wraps Three.js `GLTFExporter` and then runs a normalising step with `@gltf-transform/core` | `GLTFExporter` is the maintained exporter for Three.js scenes. Its output is not guaranteed byte-stable, so the normaliser fixes the generator string, re-embeds the original PNG bytes, sorts resources and writes the final binary. A spike task proves byte identity before the rest depends on it. See Error Handling for the fallback. |
| Operations return a result value (`ok` or a list of errors) instead of throwing for validation problems | Callers must receive the full error list and must never see a partial Layout or a partial scene (Requirements 1.4, 3.7, 11.4). |

Library choices, all pinned to exact versions without `^` or `~` when the package is created:

| Need | Library |
| --- | --- |
| 3D rendering, scene graph, GLTF loading in the browser | `three` (with `GLTFLoader` from its addons) |
| GLB export | `three` `GLTFExporter`, then `@gltf-transform/core` for normalising and for the Node asset reader |
| Seeded random numbers | `pure-rand` |
| SHA-256 for the config hash, behind the `Hasher` port | `@noble/hashes` (audited, pure TypeScript, works in Node and browsers). No hand-written hash. |
| Structural schema validation (Layout and ArenaConfig) | `zod` |
| Tests | `vitest`, `fast-check` |
| Viewer dev server and bundling | `vite` |

Exact version numbers are chosen and recorded in `package.json` in the first implementation task. The design does not fix them.

## Asset Survey

The real assets under `c:\Users\Sayan\OneDrive\Desktop\Kiroween-2026\assets` were inspected. The numbers below come from the glTF accessors and materials, not from the pack descriptions.

Findings that shape the design:

1. Kenney GLBs in `Kenney/Models/GLB format` reference one external texture, `Textures/colormap.png` (512 by 512, 11 KB). The requirements introduction names `variation-a.png`, which lives in `Kenney/Models/Textures` and is not the file the GLBs point to. The Asset_Registry therefore references `colormap.png` (a documented correction, see Open Points).
2. `colormap.png` is a palette of flat swatches with a light vertical gradient. It has a green swatch (right side, middle row), brown and orange swatches, and several grey and blue-grey swatches. That is enough for grass, dirt and stone without extra textures.
3. Kenney `block-grass-large` is 2.08 by 1.00 by 2.08 m (92 triangles) with its top at Y equal to 1. It cannot be the ground at Y equal to 0. The ground is built from flat tiles.
4. Nature `Grass.png` is a 112 px wide strip of colour bands used by the grass tuft meshes, not a tiling ground texture. `Rocks_Diffuse.png` is a 2048 by 2048 mossy rock atlas (2.5 MB) laid out for the rock meshes, not a tiling wall texture. Neither is used for terrain primitives.
5. Nature models are large at scale 1. `TwistedTree_1` is 13.5 by 16.7 by 11.6 m and `Fern_1` is 9 m wide. Every Nature asset therefore carries a registry `defaultScale`.
6. Nature materials use `alphaMode` MASK and `doubleSided` for foliage. This is an alpha cutoff on the base colour texture, not an extra map, and it is kept (see Open Points).
7. Nature models ship as `.gltf` plus `.bin` plus PNG files in the same folder. Registry entries list these as `dependencies`.

Measured models used by the design (size is X by Y by Z in metres at scale 1):

| Asset id | Source file | Triangles | Size | Role |
| --- | --- | --- | --- | --- |
| `nature/Bush_Common` | `Nature/glTF/Bush_Common.gltf` | 900 | 1.91 x 1.58 x 1.97 | bush |
| `nature/Bush_Common_Flowers` | `Nature/glTF/Bush_Common_Flowers.gltf` | 1368 | 1.91 x 1.58 x 1.97 | bush |
| `nature/CommonTree_1` | `Nature/glTF/CommonTree_1.gltf` | 6265 | 4.31 x 7.26 x 4.58 | tree |
| `nature/Pine_1` | `Nature/glTF/Pine_1.gltf` | 3947 | 4.94 x 7.32 x 4.54 | tree |
| `nature/TwistedTree_1` | `Nature/glTF/TwistedTree_1.gltf` | 9564 | 13.52 x 16.73 x 11.55 | tree (rare, scaled down) |
| `nature/DeadTree_1` | `Nature/glTF/DeadTree_1.gltf` | 6169 | 6.15 x 9.50 x 5.75 | tree (rare) |
| `kenney/tree` | `Kenney/Models/GLB format/tree.glb` | 408 | 1.09 x 1.93 x 1.11 | tree |
| `kenney/tree-pine` | `Kenney/Models/GLB format/tree-pine.glb` | 204 | 0.95 x 2.00 x 0.95 | tree |
| `kenney/tree-pine-small` | `Kenney/Models/GLB format/tree-pine-small.glb` | 204 | 0.66 x 1.40 x 0.66 | tree |
| `nature/Rock_Medium_1` | `Nature/glTF/Rock_Medium_1.gltf` | 342 | 3.23 x 2.26 x 2.99 | rock |
| `nature/Rock_Medium_2` | `Nature/glTF/Rock_Medium_2.gltf` | 244 | 3.05 x 1.90 x 2.48 | rock |
| `nature/Rock_Medium_3` | `Nature/glTF/Rock_Medium_3.gltf` | 522 | 3.42 x 2.32 x 3.48 | rock |
| `kenney/rocks` | `Kenney/Models/GLB format/rocks.glb` | 100 | 0.65 x 0.40 x 0.66 | rock |
| `kenney/barrel` | `Kenney/Models/GLB format/barrel.glb` | 148 | 0.52 x 0.48 x 0.52 | barrel |
| `kenney/crate` | `Kenney/Models/GLB format/crate.glb` | 156 | 0.50 x 0.50 x 0.50 | crate |
| `kenney/crate-strong` | `Kenney/Models/GLB format/crate-strong.glb` | 428 | 0.60 x 0.60 x 0.60 | crate |
| `nature/Clover_1` | `Nature/glTF/Clover_1.gltf` | 379 | 0.80 x 1.14 x 0.76 | plant |
| `nature/Flower_3_Single` | `Nature/glTF/Flower_3_Single.gltf` | 285 | 0.91 x 2.07 x 0.88 | plant |
| `nature/Grass_Common_Short` | `Nature/glTF/Grass_Common_Short.gltf` | 155 | 0.64 x 1.33 x 0.74 | plant |
| `nature/Mushroom_Common` | `Nature/glTF/Mushroom_Common.gltf` | 880 | 0.56 x 0.46 x 0.78 | plant |
| `nature/Plant_1` | `Nature/glTF/Plant_1.gltf` | 120 | 1.27 x 1.01 x 1.39 | plant |
| `kenney/flowers` | `Kenney/Models/GLB format/flowers.glb` | 264 | 0.78 x 0.14 x 0.79 | plant |

Barrels and crates are about half a metre wide at scale 1, so the registry gives them a `defaultScale` of 2 to read as cover from a top-down camera. Rocks and trees from Nature are scaled down (for example 0.35 to 0.5 for rocks, 0.3 to 0.6 for trees).

Triangle budget estimate for the default Layout from the `showdown-60` preset (its Triangle_Budget is 250,000; other presets set their own):

| Group | Count | Triangles each | Subtotal |
| --- | --- | --- | --- |
| ground | 36 tiles | 2 | 72 |
| boundary | 4 boxes | 12 | 48 |
| walls | about 100 segments | 12 | about 1,200 |
| bushes | about 64 | 900 to 1,368 | about 72,000 |
| trees | 10 large Nature plus 14 Kenney | about 5,000 and about 300 | about 54,000 |
| cover (rocks) | 14 | about 350 | about 5,000 |
| cover (barrels, crates) | 24 | about 200 | about 5,000 |
| plants | about 80 | about 300 | about 24,000 |
| Total | | | about 165,000 |

The registry stores each model's triangle count, so the data side can check the budget without Three.js. A maximal config (12 clusters of 15 bushes, 200 trees) would exceed the budget, and the Generator must reject it instead of emitting it.

## Units and coordinate convention

- The world unit is the metre. The glTF 2.0 specification defines its units as metres with +Y up, a right-handed coordinate system and front faces toward +Z. Three.js and Unity use the same unit, and so do the Kenney and Quaternius packs.
- Unreal Engine uses centimetres. An Unreal consumer applies a scale of 100 on import. This package never writes centimetres anywhere.
- The Layout JSON and the ArenaConfig JSON store metres as decimals with at most 3 fractional digits.
- Internal rule code uses integer millimetres (`Mm`) only as an exact-arithmetic representation. The parser converts metres to `Mm` exactly and the printer converts back. `Mm` is not part of the public API except in the documented `ScenePlan` fields (`positionMm`) and the geometry types, which are marked as millimetre values by name.
- The ground plane is X and Z, Y is up, and the Layout convention string is `x-east,z-south,y-up,metres`.

## Architecture

### Package layout

```
game/
  package.json                    workspace root, scripts only
  pnpm-workspace.yaml
  tsconfig.base.json              strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes
  packages/
    arena/                        @showdown/arena
      package.json
      CREDITS.md                  Kenney Platformer Kit 4.1, Quaternius Stylized Nature MegaKit (free version), CC0 1.0
      assets/                     only files referenced by the registry
        kenney/...                glb files plus Textures/colormap.png
        nature/...                gltf, bin and PNG files
      data/
        default-layout.json       shipped, hand-checked, regenerated from the default Seed and the showdown-60 preset
        arena.glb                 shipped, derived from default-layout.json
      src/
        index.ts                  the single public entry point
        ports/                    AssetLoader, FileSink, Hasher, Logger-free error types
        data/                     no Three.js, no DOM
          geometry/               integer geometry, sine and cosine table, shapes
          config/                 ArenaConfig types, zod schema, resolver, canonical printer, hash, presets
          layout/                 types, canonical printer, parser
          schema/                 zod structure plus rule registry and rule chain
          registry/               asset registry data and validation
          footprint/              Footprint_Query and spatial index
          generator/              seeded pipeline
            registries/           wall shape registry, zone layout registry (injected, per generator)
          plan/                   ScenePlan builder
        render/                   Three.js allowed
          scene-builder/          Scene_Builder
          exporter/               Exporter and normaliser
          loaders/                browser GLTF adapter and Node adapter
        viewer/                   browser app, not exported from index.ts
      scripts/                    generate-default, export-glb, validate-assets, measure-assets
      test/
```

`src/ports` holds the ports that this package needs. The package does not import the SyncEngine `contracts` package (Requirement 13.8), so it defines its own small ports.

### Component diagram

```mermaid
flowchart LR
  subgraph data[data - no Three.js, no DOM]
    Cfg[ArenaConfig, presets and resolver]
    Gen[Generator]
    Sch[Layout_Schema and rule chain]
    Reg[Asset_Registry]
    FQ[Footprint_Query]
    Plan[ScenePlan builder]
    Lay[(Layout JSON)]
  end
  subgraph render[render - Three.js]
    SB[Scene_Builder]
    Exp[Exporter]
    LdB[Browser GLTF adapter]
    LdN[Node reader adapter]
  end
  View[Preview_Viewer]
  Port{{AssetLoader port}}
  Sink{{FileSink port}}

  Cfg --> Gen
  Cfg --> Sch
  Reg --> Cfg
  Gen --> Lay
  Lay --> Sch
  Reg --> Sch
  Lay --> FQ
  Lay --> Plan
  Plan --> SB
  Plan --> Exp
  SB --> Port
  Exp --> Port
  LdB -.implements.-> Port
  LdN -.implements.-> Port
  Exp --> Sink
  View --> Gen
  View --> SB
  View --> FQ
  View --> LdB
  Exp --> GLB[(arena.glb)]
  GLB -.loaded by viewer toggle.-> View
```

### Data flow

```mermaid
sequenceDiagram
  participant U as Caller
  participant S as Layout_Schema
  participant P as Planner
  participant L as AssetLoader
  participant B as Scene_Builder or Exporter
  U->>S: parse(json)
  S-->>U: Layout or full error list
  U->>P: plan(layout, registry)
  P-->>U: ScenePlan (pure data)
  U->>B: build(plan, loader)
  B->>L: load(assetId) once per distinct asset
  L-->>B: LoadedAsset
  B-->>U: BuildResult or ExportResult
```

### Design patterns

These names appear in documents only, never in code comments.

- Ports and adapters: `AssetLoader` and `FileSink` are ports. The browser GLTF loader, the Node reader and in-memory fakes are adapters.
- Registry: the Asset_Registry maps asset ids to model files and material settings.
- Strategy: one strategy per wall formation shape (straight, L, U, cross, ring with opening), one zone layout strategy (default: centre, four arms and a cross-link diamond), and one per Footprint shape for area, containment and overlap.
- Registry: wall shape strategies, zone layout strategies, rules and asset themes are looked up by id in registries that factories receive as arguments. The ArenaConfig can only name ids that the injected registries contain.
- Chain of Responsibility: the rule chain in the Layout_Schema. Each rule inspects the Layout and the ArenaConfig and appends errors. The chain never stops at the first error, and a variant can append or replace rules.
- Pipeline: the Generator stages (zones, ground and boundary, formations, clusters, cover, trees and rocks, plants, validation) and the Exporter stages (plan, build, export, normalise, size check, atomic write).
- Builder: the Scene_Builder assembles the scene group by group.
- Factory: `createSceneBuilder`, `createExporter`, `createGenerator` and `createFootprintQuery` take their dependencies as arguments and return an object. There is no module-level state.
- Repository: the Footprint_Query is a read-only repository over Layout data.
- Event Sourcing and Observer do not fit this package, because it has no log and no subscriptions.

### Scalability and isolation

- Every factory takes its collaborators (loader, sink, registry, PRNG seed) as arguments. Nothing is read from module scope, global scope or the file system.
- Two arenas built in one process share nothing except immutable registry data. Each build owns its geometry and material caches (Requirements 13.5, 17.25).
- The Footprint_Query builds a uniform-grid spatial index once per Layout, so point and region queries touch only nearby cells. The cell size is derived from the arena size: `max(2000 mm, ceil(longest side in mm / 100 / 500) * 500 mm)`. For every size the schema allows (up to 200 m) this is 2 m, so the default arena keeps 2 m cells and the index has at most 100 by 100 cells. The formula keeps the cell count per axis at or below 100 if the maximum size is ever raised.
- The Generator uses the same grid for overlap checks, so placing N objects costs about O(N) average instead of O(N squared).
- The Exporter writes through the `FileSink` port, so a caller can stream the result to a file, a buffer or a network target.

## Components and Interfaces

All signatures are TypeScript. Types named `Result` use a discriminated union on `ok`.

```ts
type Result<T, E> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly errors: readonly E[] };
```

### ArenaConfig (data)

The ArenaConfig is the single place to change the map. It is plain JSON, with metres as decimals of at most three fractional digits. Counts are integers. The schema converts to `Mm` exactly when it resolves the config.

```ts
type CountSpec =
  | { readonly mode: 'absolute'; readonly min: number; readonly max: number }       // generator picks in [min, max]; validator accepts [min, max]
  | { readonly mode: 'density'; readonly per100m2: number };                          // resolves to one count, see below

interface ThemeConfig {
  readonly id: string;                                   // 1 to 64 chars
  readonly ground: string;                               // asset id, default 'terrain/ground-tile'
  readonly boundary: string;                             // asset id, default 'terrain/boundary'
  readonly wallSegments: readonly string[];              // at least 3 ids, longest at least 2 x shortest
  readonly bush: readonly string[];                      // at least 1
  readonly tree: readonly string[];                      // at least 3
  readonly rock: readonly string[];                      // at least 2
  readonly plant: readonly string[];                     // at least 4
  readonly barrel: readonly string[];                    // at least 1
  readonly crate: readonly string[];                     // at least 1
}

interface ArenaConfig {
  readonly configVersion: 1;
  readonly id: string;                                   // 1 to 64 chars, lowercase letters, digits and '-'
  readonly size: { readonly width: number; readonly depth: number };            // metres, each 30 to 200, non-square allowed
  readonly boundary: { readonly height: number; readonly thickness: number };   // height 0.5 to 1.5, thickness 1 to 5
  readonly ground: { readonly tileSize: number; readonly tintRange: number; readonly variation: boolean }; // tile 5 to 20 m, tint 0 to 1
  readonly centerZone: { readonly radius: number | 'auto' };                    // at least 8 m, at most 30 percent of the shorter side
  readonly corridors: {
    readonly width: number | 'auto';                     // 2 m or more, at most 12 m
    readonly crossLinkRings: number | 'auto';            // 1 to 4
    readonly zoneLayout: string;                         // id in the zone layout registry, default 'center-arms-diamond'
  };
  readonly agentRadius: number;                          // 0.25 to 1 m, default 0.5
  readonly reachabilityCell: number | 'auto';            // 0.25 to 1 m, default 0.25 (auto)
  readonly counts: {
    readonly wallFormations: CountSpec;
    readonly wallShapes: readonly string[];              // enabled shape ids, at least 3
    readonly bushClusters: CountSpec;
    readonly trees: CountSpec;
    readonly rocks: CountSpec;
    readonly plants: CountSpec;
    readonly barrels: CountSpec;
    readonly crates: CountSpec;
    readonly coverGroups: CountSpec;                     // groups of barrels or crates
  };
  readonly theme: ThemeConfig;
  readonly triangleBudget: number;                       // integer, 10,000 to 5,000,000
  readonly glbSizeLimitBytes: number;                    // integer, at most 536,870,912 (a safe integer, so it is a JSON number)
  readonly generation: { readonly maxAttempts: number }; // 1 to 100, default 20
}

interface ArenaConfigApi {
  parse(json: string, deps: ConfigDeps): Result<ArenaConfig, ConfigError>;
  validate(config: unknown, deps: ConfigDeps): Result<ArenaConfig, ConfigError>;   // zod structure, then semantic rules
  resolve(config: ArenaConfig, hasher: Hasher): ResolvedArena;                       // derived values, pure (see ResolvedArena below)
  print(config: ArenaConfig): string;                                                // canonical JSON
  hash(config: ArenaConfig, hasher: Hasher): string;                                 // SHA-256 hex of print(config)
}
interface ConfigDeps { readonly registry: AssetRegistry; readonly wallShapes: ReadonlySet<string>; readonly zoneLayouts: ReadonlySet<string>; }
interface ConfigError { readonly code: string; readonly path: string; readonly message: string; }
interface Hasher { sha256Hex(text: string): string; }   // port; the default adapter wraps @noble/hashes
```

The config, its schema and the presets live in `src/data/config`. The schema validates structure first with `zod`, then runs semantic rules, and collects every error. Error codes include `unsupported-config-version`, `field-missing`, `unknown-field`, `decimal-precision`, `size-out-of-range`, `tile-size-out-of-range`, `boundary-out-of-range`, `centre-radius-out-of-range`, `corridor-width-out-of-range`, `agent-radius-out-of-range`, `count-range-inverted`, `count-below-hard-minimum`, `count-above-hard-maximum`, `unknown-asset`, `asset-kind-mismatch`, `theme-variety`, `wall-segment-ratio`, `unknown-wall-shape`, `unknown-zone-layout`, `layout-too-tight`, `budget-out-of-range` and `size-limit-out-of-range`. Every error carries the JSON path, for example `theme.tree[2]`.

Derived values (`resolve`), all in integer millimetres and computed without floating point:

| Value | Rule | Default 60 x 60 |
| --- | --- | --- |
| Half-width, half-depth | width / 2 and depth / 2 | 30 m, 30 m |
| Area | width x depth | 3600 m2 |
| Centre radius | `auto`: `max(8000, floor(min(widthMm, depthMm) * 15 / 100))`; an explicit value is used as given | 9000 mm |
| Corridor width | `auto`: 4000 mm | 4000 mm |
| Cross-link rings | `auto`: `max(1, round(min(widthMm, depthMm) / 60000))` with halves rounded up | 1 |
| Ring offset i of n | `Cmin + floor((8 * halfMinMm - 10 * Cmin) * i / (10 * n))` where `Cmin = centreRadius + corridorWidth` and `halfMinMm = min(halfWidthMm, halfDepthMm)`. This is `Cmin` plus i/n of the distance up to 80 percent of the shorter half-side, in integers. The schema requires `8 * halfMinMm >= 10 * Cmin` (error `layout-too-tight`) | 24,000 mm |
| Corridor count | 4 pathways plus 4 cross-links per ring | 8 |
| Ground tiles | `ceil(widthMm / tileMm)` columns by `ceil(depthMm / tileMm)` rows, last row and column trimmed | 6 x 6 of 10 m |
| Reachability cell | explicit, or 250 mm | 250 mm |
| Spatial index cell | see Scalability and isolation | 2000 mm |
| Count (absolute) | the range `[min, max]` | for example formations 10 to 14 |
| Count (density) | `c = floor(per100m2Milli * widthMm * depthMm / 10^11)` where `per100m2Milli` is the density times 1000 as an integer, then `clamp(c, hardMin, hardMax)` | not used by `showdown-60` |

The product `per100m2Milli * widthMm * depthMm` is at most 100,000 x 200,000 x 200,000 = 4 x 10^15, which is below the largest safe integer (about 9.007 x 10^15), so the density needs no big integers. The schema caps density at 100 per 100 m2.

Hard_Bounds, shared by the ArenaConfig schema and the Layout_Schema:

| Category | Hard minimum | Hard maximum |
| --- | --- | --- |
| Wall formations | 3 | `ceil(40 * area / 3600 m2)` |
| Bush clusters | 3 | `ceil(12 * area / 3600 m2)` |
| Trees | 10 | `ceil(200 * area / 3600 m2)` |
| Rocks | 2 | `ceil(150 * area / 3600 m2)` |
| Plants | 4 | `ceil(500 * area / 3600 m2)` |
| Barrels, crates | 2 each | none (the Triangle_Budget limits them) |
| Cover groups | 2 | none |
| Enabled wall shapes | 3 | all registered |
| Centre radius | 8 m | 30 percent of the shorter side |
| Corridor width | 2 m | 12 m |

For the smallest arena (30 m by 30 m, area 900 m2) the maxima are 10 formations, 3 bush clusters, 50 trees, so the minimum of 3 bush clusters equals the maximum there, and the schema accepts exactly 3.

Presets are frozen values exported from `src/data/config/presets.ts`:

| Id | Size | Counts | Budget | GLB limit |
| --- | --- | --- | --- | --- |
| `showdown-60` (default) | 60 x 60 m | absolute: formations 10 to 14, bush clusters 8 to 8, trees 24 to 24, rocks 14 to 14, plants 80 to 80, barrels 12 to 12, crates 12 to 12, cover groups 4 to 4. Tile 10 m, centre radius, corridor width and rings `auto` (9 m, 4 m, 1), boundary 1 m high and 2 m thick, agent radius 0.5 m | 250,000 | 41,943,040 |
| `small-40` | 40 x 40 m | density per 100 m2: formations 0.4, bush clusters 0.35, trees 1.0, rocks 0.6, plants 2.5, barrels 0.6, crates 0.6, cover groups 0.25. Everything else `auto` | 250,000 | 41,943,040 |
| `large-100` | 100 x 100 m | density per 100 m2: formations 0.25, bush clusters 0.12, trees 0.45, rocks 0.25, plants 1.2, barrels 0.2, crates 0.2, cover groups 0.1. Everything else `auto` (centre radius 15 m, 2 rings) | 500,000 | 52,428,800 |

All three presets use the default theme (`kenney-nature`, the assets listed in the Asset Survey). `showdown-60` reproduces the earlier fixed defaults, so the shipped default Layout does not change. The densities of `small-40` and `large-100` are starting values. A test checks that each preset passes the schema and that the Generator produces valid Layouts for 100 Seeds, and the densities are tuned to pass.

A custom theme is another `ThemeConfig` whose asset ids are all registered in the Asset_Registry. The config cannot create assets, it can only select registered ones. To use new models, add them to the registry first (with their licence, dependencies, triangles and footprint hint), then reference them in a theme.

### Geometry (data)

Coordinates inside rule code are integer millimetres (`Mm`). The Layout JSON stores metres as decimals with at most three fractional digits, and the parser converts to `Mm` exactly.

#### Integer range and grid bounds

- Largest coordinate: half of 200 m is 100,000 mm, so any point or difference is below 400,000 mm in magnitude (a point to boundary-outer-edge difference included, boundary thickness at most 5 m).
- Sine and cosine table values are at most 1,000,000. A rotated coordinate is `coordinate x table value`, at most 400,000 x 1,000,000 = 4 x 10^11, and a sum of two of them is at most 8 x 10^11. Both are far below 2^53 (about 9.007 x 10^15).
- Rule code never multiplies two table-scaled values. Squared distances use unscaled millimetres, at most (4 x 10^5)^2 x 2 = 3.2 x 10^11. The area of the largest arena is 200,000 mm x 200,000 mm = 4 x 10^10 square millimetres, and the density product is bounded as shown in ArenaConfig.
- A test asserts that every intermediate value in geometry and rule code, for generated Layouts at 200 m by 200 m, stays at or below `Number.MAX_SAFE_INTEGER`, using a checked-arithmetic wrapper in test builds.
- The sine and cosine table still has 360 entries. Its size does not depend on the arena size.
- Reachability occupancy grid: `ceil(widthMm / cellMm) x ceil(depthMm / cellMm)` cells. At 250 mm a 60 m arena has 240 x 240 = 57,600 cells and a 200 m by 200 m arena has 800 x 800 = 640,000 cells. The grid is one `Uint8Array` (640 KB) and the flood fill queue is one `Int32Array` (about 2.6 MB), so peak memory for the largest arena is about 3.2 MB, allocated once per validation. Time is linear in the cell count plus the cells covered by inflated footprints, with no allocation per cell. The worst case has the validator touch each cell a small constant number of times. When that is too slow or too big, `reachabilityCell` can be raised up to 1 m (a 200 m arena then has 200 x 200 = 40,000 cells). Coarsening changes the inflation to `ceil(agentRadius / cell)` cells, so a coarser cell is slightly more conservative about narrow gaps.

```ts
type Mm = number; // safe integer, millimetres
type Shape =
  | { readonly type: 'rect'; readonly cx: Mm; readonly cz: Mm; readonly halfW: Mm; readonly halfD: Mm; readonly yawDeg: number }
  | { readonly type: 'circle'; readonly cx: Mm; readonly cz: Mm; readonly r: Mm }
  | { readonly type: 'compound'; readonly parts: readonly (Extract<Shape, { type: 'rect' | 'circle' }>)[] };

interface ShapeOps {
  contains(shape: Shape, x: Mm, z: Mm): boolean;       // boundary counts as inside
  overlaps(a: Shape, b: Shape): boolean;               // touching counts as overlap
  distance(a: Shape, b: Shape): Mm;                    // 0 when overlapping, rounded down
  bounds(shape: Shape): { minX: Mm; minZ: Mm; maxX: Mm; maxZ: Mm };
}
```

Footprint rotations are whole degrees. The sine and cosine table has 360 entries, scaled by 1,000,000 and rounded, and a build-time test compares it with `Math.sin` and `Math.cos` to within one unit. Rect overlap uses the separating axis test with integer products. Placements may carry any finite yaw for their mesh; for Placements with a Footprint the Generator emits whole-degree yaw.

### Asset_Registry (data)

```ts
interface AssetEntry {
  readonly id: string;                         // 1 to 128 chars, for example 'kenney/barrel'
  readonly kind: 'model' | 'box' | 'plane';    // 'box' and 'plane' are Three.js primitives
  readonly pack: string;                       // 'Kenney Platformer Kit 4.1' or 'Quaternius Stylized Nature MegaKit (free version)'
  readonly sourcePath: string;                 // relative to assets/, glTF or GLB for models, PNG for primitives
  readonly format: 'glTF' | 'GLB' | 'FBX' | 'OBJ' | 'PNG';
  readonly license: 'CC0-1.0';
  readonly dependencies: readonly string[];    // .bin and texture files the model reads
  readonly placementKinds: readonly Kind[];    // Kinds allowed to use this asset
  readonly triangles: number;                  // measured by scripts/measure-assets
  readonly defaultScale: number;
  readonly scaleJitter: number;                // fraction, 0 for none
  readonly footprintHint?: FootprintHint;      // at scale 1, used by the Generator
  readonly material: MaterialSettings;
}
interface MaterialSettings {
  readonly baseColorTexture: string;           // file name inside dependencies or sourcePath
  readonly baseColorSpace: 'srgb';
  readonly normalTexture?: string;
  readonly normalColorSpace?: 'linear';
  readonly tint: string;                       // hex base colour multiplier
  readonly dominantColor: string;              // measured hex, used for the green bush check
  readonly alphaCutoff?: number;               // foliage mask, no extra map
  readonly doubleSided: boolean;
  readonly swatchUv?: { readonly u: number; readonly v: number }; // palette sample for primitives
}
interface AssetRegistry {
  get(id: string): AssetEntry | undefined;
  list(): readonly AssetEntry[];               // ascending by id
}
```

Primitive entries (all use the Kenney `colormap.png` palette):

| Id | Kind | Swatch | Size |
| --- | --- | --- | --- |
| `terrain/ground-tile` | plane | green | tile size from Layout |
| `terrain/boundary` | box | brown or dark grey | from Layout |
| `terrain/wall-seg-1` | box | blue-grey stone | 1.0 by 0.8 by 1.2 m (length, thickness, height) |
| `terrain/wall-seg-2` | box | blue-grey stone | 2.0 by 0.8 by 1.2 m |
| `terrain/wall-seg-4` | box | blue-grey stone | 4.0 by 0.8 by 1.2 m |

The longest wall segment (4 m) is four times the shortest (1 m), which satisfies Requirement 4.3. A `BoxGeometry` has 24 vertices, which satisfies the 8 vertex minimum in Requirement 4.4.

`validateRegistry(registry, assetRoot, fileProbe)` checks every entry for empty fields, duplicate ids, missing files and missing credits, finishes all entries, and returns every error. It reads files through an injected `FileProbe` so it stays testable.

### Layout and Layout_Schema (data)

```ts
interface LayoutSchemaApi {
  // config is the ArenaConfig that produced the Layout. When it is omitted, the schema looks the header
  // config hash up among the injected presets, and checks the Hard_Bounds only if no preset matches.
  parse(json: string, config?: ArenaConfig): Result<Layout, ValidationError>;
  validate(layout: Layout, config?: ArenaConfig): readonly ValidationError[]; // rule chain
}
interface LayoutSchemaOptions {
  readonly registry: AssetRegistry;
  readonly hasher: Hasher;
  readonly presets: readonly ArenaConfig[];                 // used to resolve a header hash when no config is passed
  readonly extraRules?: readonly LayoutRule[];              // appended after the built-in rules
  readonly replaceRules?: ReadonlyMap<string, LayoutRule>;  // replace a built-in rule by id, except the core rules
}
declare function createLayoutSchema(options: LayoutSchemaOptions): LayoutSchemaApi;
interface LayoutRule {
  readonly id: string;                                      // for example 'wall', 'bush', 'my-variant-rule'
  readonly run: (ctx: RuleContext) => readonly ValidationError[];
}
interface RuleContext { readonly layout: Layout; readonly arena: ResolvedArena; readonly registry: AssetRegistry; readonly index: SpatialIndex; }
interface ValidationError {
  readonly code: string;            // for example 'footprint-out-of-bounds'
  readonly placementId?: string;
  readonly path: string;            // JSON field path, for example 'placements[12].asset'
  readonly message: string;
}
```

`parse` does structural validation with `zod`, then runs the rule chain. It returns either a complete typed Layout or the full error list, never a partial Layout. A failed parse never changes a previously loaded Layout because no state is held.

Rule chain, in order. Each rule returns zero or more `ValidationError`s:

Every rule reads its limits from `ctx.arena` (the resolved ArenaConfig), never from a constant. Each rule also enforces the Hard_Bounds, so a Layout is checked against both the config that produced it and the bounds that keep any map playable. Rules 1 to 3 and 10 are core rules. A caller can append rules or replace the other rules by id, but cannot remove a core rule.

1. Header rule (core): width and depth equal the config size, convention, supported format version (error names the version), config id equals the config id, and config hash equals the hash of the config (error code `config-hash-mismatch`). Without a config, the hash is looked up among the presets, and without a match only the Hard_Bounds and the header size apply.
2. Placement field rule (core): id length 1 to 64, unique ids (error names each duplicate path), asset known to the registry, Kind allowed for the asset, scale in (0, 100], yaw in [0, 360).
3. Bounds rule (core): every Footprint point inside X in [-halfWidth, +halfWidth] and Z in [-halfDepth, +halfDepth]. One error per offending Placement.
4. Ground rule: tiles cover the arena area with no gap, no overlap, nothing outside, using the configured tile size with trimmed last row and column; tint range in [0, 1].
5. Boundary rule: four sides, top height equal to the configured height, thickness equal to the configured thickness, entirely outside the playable area, footprints cover each side with no gap.
6. Wall rule: formation count in the configured range, 2 to 30 segments each, at least three distinct shapes from the enabled shapes with one formation of each, segment footprint within 0.1 m of mesh bounds, segment types from the theme.
7. Bush rule: bush cluster count in the configured range, 5 to 15 bushes each, cluster zone, centre within 4 m of a wall formation or pathway junction, at least 3 quadrants, bush assets from the theme, exactly one non-blocking hiding footprint per cluster. Errors name the cluster and the criterion.
8. Nature rule: tree, rock and plant counts in the configured ranges and model variety from the theme, trunk and rock footprints, plants without footprint, 6 outer-ring trees, 4 trees between formations, 0 trees in `center`.
9. Cover rule: barrel and crate counts in the configured ranges, every enabled crate model used at least once, at least the configured number of groups, every one with a footprint, only the theme models.
10. Overlap rule (core): no two Blocking_Footprints overlap, except segments of the same formation. Uses the spatial index and reports both Placement ids.
11. Center rule: radius equal to the configured radius (at least 8 m), no Blocking_Footprint overlapping it except at most 4 low cover items of at most 1.5 m.
12. Network rule: at least 4 pathways reaching all four sides, cross-links matching the configured rings (at least 2, and 4 per ring for the default zone layout), every pathway and cross-link at least 2 m wide by clearance sampling, connected network.
13. Reachability rule: grid flood fill described below.
14. Budget rule: sum of registry triangles over all Placements at most the configured Triangle_Budget.

Reachability uses an occupancy grid whose cell size and agent radius come from the config (defaults 250 mm and 500 mm). The default 60 m arena has 240 by 240 cells, and the largest arena (200 m by 200 m) has 800 by 800 cells (see Integer range and grid bounds). Blocking footprints are inflated by the agent radius, then open cells are flood filled from the `center` Zone with 4-neighbour steps. Any remaining open component is reported as an unreachable region with its bounding coordinates. Components smaller than the agent footprint disappear under inflation, so tiny corner pockets do not fail the Layout. Pathway width uses analytic `distance` from sampled centre-line points (every 500 mm) to the nearest Blocking_Footprint, and requires twice that clearance to be at least 2,000 mm.

### Canonical printer (data)

```ts
interface LayoutPrinter { print(layout: Layout): string; }
```

The printer builds objects with keys in a fixed order, sorts Placements ascending by id (code-unit order), formats metres from `Mm` with at most three fractional digits and no exponent, and ends with a single newline. Two equivalent Layouts print to identical bytes.

### Footprint_Query (data)

```ts
interface FootprintRecord {
  readonly id: string;               // Placement id, or 'hide:<cluster>' for a hiding area
  readonly kind: Kind | 'hiding';
  readonly zone?: ZoneName;
  readonly role: 'blocking' | 'hiding';
  readonly shape: Shape;
}
interface FootprintQuery {
  byKind(kind: string): Result<readonly FootprintRecord[], QueryError>;
  byZone(zone: string): Result<readonly FootprintRecord[], QueryError>;
  byRegion(min: Point, max: Point): Result<readonly FootprintRecord[], QueryError>;
  atPoint(point: Point): Result<readonly FootprintRecord[], QueryError>;
  isHiddenAt(point: Point): Result<boolean, QueryError>;
}
```

- Results are sorted ascending by `id` (code-unit order) on every call.
- A region matches a footprint that overlaps or touches it. A point matches a footprint that contains it or has it on its boundary.
- A Kind or Zone outside the defined sets, a region with min greater than max, or a non-finite coordinate returns an error and no footprints.
- A query with no match returns an empty list.
- The query reads only Layout data, uses no clock, randomness, network or files, and does not mutate anything. It returns geometry only and exports no collision, damage, visibility or movement function.
- Hiding footprints have `role: 'hiding'`. They are excluded from `byKind` for blocking Kinds and from any blocking-only helper, and appear only through the `bush`-related hiding queries and `isHiddenAt`.

### Generator (data)

```ts
The earlier `GenerationConfig` (centre radius, corridor width, cross-link offset, counts, `maxAttempts`) is merged into the `ArenaConfig`. Its fields now live in `centerZone`, `corridors`, `counts` and `generation`, and the Generator reads every parameter from `ResolvedArena`, the derived view of the config.

```ts
interface Generator {
  generate(seed: Seed, config?: ArenaConfig): Result<Layout, GenerationError | ConfigError>; // default config: showdown-60
}
interface GeneratorOptions {
  readonly registry: AssetRegistry;
  readonly hasher: Hasher;
  readonly layoutSchema: LayoutSchemaApi;               // runs the rule chain, including injected rules
  readonly wallShapes: WallShapeRegistry;               // default: the five built-in strategies
  readonly zoneLayouts: ZoneLayoutRegistry;             // default: 'center-arms-diamond'
}
declare function createGenerator(options: GeneratorOptions): Generator;
type Seed = number; // integer 0 to 4294967295
```

`generate` validates the config first with `ArenaConfigApi.validate`, using the ids that the injected registries contain. If the config is invalid it returns the complete error list and builds nothing.
```

Pipeline stages (each takes the partial layout plus the PRNG and returns a new partial layout):

1. Zones: the selected zone layout strategy runs. The default `center-arms-diamond` builds the `center` circle on the origin with the configured radius, four straight pathway arms from the centre to the north, south, east and west boundary, and one diamond of four cross-links for each configured ring at the ring offset. Every pathway and cross-link reserves a keep-clear corridor of the configured width.
2. Ground and boundary: tiles of the configured size (`ceil(width / tile)` by `ceil(depth / tile)`, last row and column trimmed, 6 by 6 tiles of 10 m for the default), four boundary boxes with the configured height and thickness around the area. The Layout header records the arena width, the arena depth, the config id and the config hash.
3. Wall formations: one registered strategy per enabled shape. A formation is placed in a free area outside every corridor and the centre, using the spatial index. Segment types are picked from the theme wall segments. The generator picks a count in the configured range, and cycles through the enabled shapes first so that at least three shapes and one formation per shape appear.
4. Bush clusters: the configured count, cluster centres chosen within 4 m of a formation or a pathway junction, assigned round-robin across the four quadrants so at least three quadrants are covered. Each cluster gets 5 to 15 bushes from the theme and one compound hiding footprint.
5. Cover: the configured barrels and crates in the configured number of groups of 2 to 4 within 2 m of each other, placed next to formations and in open space, with at most 4 low cover items allowed in the centre.
6. Trees and rocks: the configured counts, outer-ring trees, trees between formations, none in the centre, theme models (at least three tree models and two rock models), trunk and rock circle footprints from the registry hints.
7. Plants: the configured count, no footprints, theme models (at least four), any free ground outside blocking footprints.
8. Validation: run the full rule chain from the Layout_Schema against the same config, including the budget rule and any injected rules.

If validation fails, the Generator derives attempt `k` from the same seed by jumping the PRNG (`pure-rand` `jump`) and retries up to `generation.maxAttempts`. Attempt number is derived from the Seed only, so the result is still a pure function of the Seed and the ArenaConfig. If every attempt fails, or the config is invalid, `generate` returns an error naming the cause and produces no Layout. Because the config is hashed, the same config and Seed give the same bytes, and a different config (even a different `id`) gives a different header.

### Extension points

All extension points are passed to factories as arguments. There is no global registration, so two generators or two schemas in one process never share mutable state.

| Extension point | Interface | Default | How a variant changes it |
| --- | --- | --- | --- |
| Wall formation shapes (Strategy, Registry) | `WallShapeStrategy` with `id`, `segmentRange`, `build(ctx): readonly WallSegmentPlan[]` | `straight`, `L`, `U`, `cross`, `ring-opening` | Pass a `WallShapeRegistry` with more strategies to `createGenerator`. The config enables shape ids with `counts.wallShapes`, and an id that is not registered is a config error. |
| Zone layout (Strategy, Registry) | `ZoneLayoutStrategy` with `id`, `build(arena: ResolvedArena): ZoneLayoutResult` returning zones, pathways and cross-links | `center-arms-diamond` (centre, four arms, cross-link diamond per ring) | Pass a `ZoneLayoutRegistry` and select it with `corridors.zoneLayout`. The Network and Center rules read the zone layout result from the Layout header, so they work for any layout that has at least four pathways reaching all four sides. |
| Rules (Chain of Responsibility) | `LayoutRule` | The 14 built-in rules | Pass `extraRules` or `replaceRules` to `createLayoutSchema`. Core rules (header, placement fields, bounds, overlap) can be supplemented but not replaced. |
| Asset themes (Registry) | `ThemeConfig` | `kenney-nature` | Add assets to the Asset_Registry, then list their ids in `theme`. |
| Hash and file ports (Adapter) | `Hasher`, `FileSink`, `AssetLoader` | `@noble/hashes` SHA-256 adapter, Node sink, browser and Node loaders | Pass other adapters. |

```ts
interface WallShapeStrategy { readonly id: string; readonly minSegments: number; readonly maxSegments: number; build(ctx: WallShapeContext): readonly WallSegmentPlan[]; }
interface WallShapeRegistry { get(id: string): WallShapeStrategy | undefined; ids(): readonly string[]; }
interface ZoneLayoutStrategy { readonly id: string; build(arena: ResolvedArena): ZoneLayoutResult; }
interface ZoneLayoutRegistry { get(id: string): ZoneLayoutStrategy | undefined; ids(): readonly string[]; }
interface ZoneLayoutResult { readonly zones: readonly ZoneDef[]; readonly pathways: readonly PathDef[]; readonly crossLinks: readonly PathDef[]; }
interface ResolvedArena {
  readonly halfWidthMm: Mm; readonly halfDepthMm: Mm; readonly areaMm2: number;
  readonly centerRadiusMm: Mm; readonly corridorWidthMm: Mm; readonly crossLinkRings: number; readonly ringOffsetsMm: readonly Mm[];
  readonly tileMm: Mm; readonly agentRadiusMm: Mm; readonly reachabilityCellMm: Mm; readonly spatialCellMm: Mm;
  readonly counts: Readonly<Record<'wallFormations' | 'bushClusters' | 'trees' | 'rocks' | 'plants' | 'barrels' | 'crates' | 'coverGroups', { readonly min: number; readonly max: number }>>;
  readonly triangleBudget: number; readonly glbSizeLimitBytes: number;
  readonly configId: string; readonly configHash: string;
}
```

`ResolvedArena` is a pure function of the ArenaConfig and the hash. The registries are immutable after construction (the factory copies its input), and the generator never reads a strategy from module scope.

### Planner (data)

```ts
interface ScenePlanNode {
  readonly placementId: string;
  readonly kind: Kind;
  readonly assetId: string;
  readonly groupPath: readonly string[];   // for example ['walls', 'formation-03']
  readonly positionMm: readonly [Mm, Mm, Mm];
  readonly yawDeg: number;
  readonly scale: number;
}
interface ScenePlan {
  readonly nodes: readonly ScenePlanNode[];       // ordered by groupPath, then placementId
  readonly sceneGroups: readonly SceneGroupName[]; // always the seven names
}
declare function planScene(layout: Layout, registry: AssetRegistry): Result<ScenePlan, ValidationError>;
```

Kind to Scene_Group mapping: `ground` to `ground`, `boundary` to `boundary`, `wall` to `walls`, `bush` to `bushes`, `tree` to `trees`, `rock`, `barrel`, `crate` and `obstacle` to `cover`, `plant` and `decoration` to `plants`. A wall Placement has group path `['walls', <formation>]`. A bush has `['bushes', <cluster>]`. Other Kinds have the single group name. Each Placement is in exactly one group.

### AssetLoader port and adapters (render)

```ts
interface LoadedAsset {
  readonly root: THREE.Object3D;                       // geometry and materials, unlit by itself
  readonly textureFiles: ReadonlyMap<string, Uint8Array>; // original PNG bytes by file name
}
interface AssetLoader {
  load(assetId: string): Promise<Result<LoadedAsset, AssetError>>;
}
```

- Browser adapter: wraps Three.js `GLTFLoader` and resolves files through an injected base URL.
- Node adapter: wraps `@gltf-transform/core` `NodeIO` to read `.gltf`, `.bin` and `.glb` files and builds `BufferGeometry` and materials from the accessor data, keeping the original PNG bytes. It does not decode pixels, so it needs no canvas.
- A missing model, missing registry entry or missing texture file returns one error containing the asset id and (for textures) the file name. Previously loaded assets are untouched.
- Primitive entries (`box`, `plane`) are produced by the loader from the registry entry, so the Scene_Builder treats them like any other asset.

### Scene_Builder (render)

```ts
interface SceneBuilder {
  build(layout: Layout, loader: AssetLoader): Promise<BuildResult>;
}
type BuildResult =
  | { readonly ok: true; readonly scene: THREE.Group; readonly stats: SceneStats; readonly diagnostics: readonly Diagnostic[] }
  | { readonly ok: false; readonly errors: readonly BuildError[] };
interface SceneStats { readonly triangles: number; readonly meshes: number; readonly drawCalls: number; readonly trianglesByKind: Readonly<Record<string, number>>; }
declare function createSceneBuilder(deps: { registry: AssetRegistry; arena: ResolvedArena; layoutSchema: LayoutSchemaApi }): SceneBuilder;
```

Behaviour:

- A missing `layout` or `loader` argument returns an error naming the missing argument before any scene object is created.
- Validation errors from the Layout_Schema stop the build before any asset loads.
- The scene root has seven named child groups. Wall formation and bush cluster parents are named children of `walls` and `bushes`.
- Every mesh gets exactly one material. One geometry and one material object is created per distinct asset id and reused by all instances (instances use shared references, not clones of geometry).
- Ground tiles are `PlaneGeometry` tiles with every vertex at Y equal to 0 and a per-tile tint written to vertex colours when ground variation is enabled. One shared material is used.
- Ground, boundary or ground-tiling failures fail the whole build with an error naming the tile or the missing side. No partial ground or partial boundary ring is returned.
- A formation with fewer than 2 segments or an unknown segment type is skipped with a diagnostic, and the build continues. A tree, rock or plant whose model is missing is skipped with a diagnostic naming the model.
- Materials use a base colour texture and an optional normal map only. Foliage uses an alpha cutoff on the base colour texture.
- The builder receives the `ResolvedArena` of the config that produced the Layout, so the triangle budget, the tile size and the boundary values come from the config and not from constants. One builder instance serves one config.
- Stats are non-negative integers. Triangle count sums every mesh instance. If the total exceeds the configured Triangle_Budget (250,000 for `showdown-60`), the result is an error listing the three Kinds with the highest triangle counts (or all Kinds if fewer than three), ordered highest first, ties broken by ascending Kind name, and no scene is returned.

### Exporter (render)

```ts
interface ExportConfig { readonly maxBytes?: number; /* default: ResolvedArena.glbSizeLimitBytes, 26214400 for showdown-60 */ }
interface ExportReport { readonly triangles: number; readonly meshes: number; readonly nodes: number; readonly materials: number; readonly bytes: number; }
interface FileSink { writeAtomic(path: string, bytes: Uint8Array): Promise<void>; } // temp file then rename
interface Exporter {
  export(layout: Layout, loader: AssetLoader, sink: FileSink, targetPath: string, config?: ExportConfig): Promise<Result<ExportReport, ExportError>>;
}
declare function createExporter(deps: { registry: AssetRegistry; sceneBuilder: SceneBuilder; arena: ResolvedArena }): Exporter;
```

Stages:

1. Validate the Layout first (Requirement 17.19). On failure return the Layout_Schema errors and load nothing.
2. Plan and build the scene through the Scene_Builder, so the triangle budget error (Requirement 10) applies unchanged.
3. Export with `GLTFExporter` in binary mode with `onlyVisible` and embedded images. Each Placement-derived node gets `extras: { placementId, kind }`. No Footprint is written.
4. Normalise with `@gltf-transform/core`: fixed `asset.generator`, original PNG bytes re-embedded from `textureFiles` (no re-encode), duplicate textures merged, nodes and resources in plan order.
5. Check the size. If the size is above `maxBytes`, fail with the limit, the actual size and the three largest contributors by asset id and byte size, ordered by size descending then asset id ascending.
6. Write once through `sink.writeAtomic`. The default Node sink writes `<target>.tmp` in the same directory and renames it, and removes the temp file on failure, so an existing GLB is untouched by a failed export.

When the same asset instances share a material, the exporter may merge static meshes. The mapping from Placement id to geometry stays recoverable because every merged primitive keeps an `extras` entry listing the Placement ids and their index ranges.

GLB node hierarchy: root nodes `ground`, `boundary`, `walls`, `bushes`, `trees`, `cover`, `plants`, with `walls/<formation>` and `bushes/<cluster>` children, matching the Scene_Builder groups because both read the same ScenePlan.

### Preview_Viewer (viewer)

A Vite page with a canvas, a Seed input, a debug overlay checkbox, a source toggle (built scene or `arena.glb`), and a stats panel.

- Camera: orthographic top-down with a tilt setting from 0 to 25 degrees from vertical, initially framing the configured arena plus the boundary (about 64 m across for the 60 m default; for any size the framing extent is the longer side plus twice the boundary thickness).
- Controls: drag pans, wheel zooms. Zoom limits keep the visible area between 10 m and the larger of 80 m and the framing extent. Pan is clamped so the arena stays at least partly in view. The camera controller takes the arena size as input, so it re-frames when the size changes.
- Config panel: a preset picker (`showdown-60`, `small-40`, `large-100`) and a text area for ArenaConfig JSON. `parseConfigInput(text)` parses JSON, validates it with the ArenaConfig schema and returns the config or the complete error list. On success the viewer regenerates the Layout for the current Seed, rebuilds the scene, re-frames the camera and refreshes the stats. On failure it shows every error (code, path, message) and keeps the current arena. The preset picker offers only valid configs.
- Light and background: one directional light with shadows and a soft shadow radius greater than 0, plus a sky colour with HSL lightness of at least 70 percent.
- Seed input: parsed by `parseSeed`, which accepts a non-empty string of decimal digits whose value is at most 4294967295. An invalid Seed shows an error and leaves the current arena unchanged.
- Debug overlay: line outlines for blocking footprints, hiding footprints and zones, in three distinct colours, drawn from Footprint_Query data. Turning the overlay off removes the outline objects.
- Stats: triangle, mesh and draw call numbers refresh within 1 second of a rebuild.
- Errors: an asset failure shows a message with the asset id and the viewer keeps rendering the other assets. A GLB load failure shows a message naming the file and keeps the current arena.
- Source toggle: loads `data/arena.glb` with `GLTFLoader` and shows the same stats.

## Data Models

### Layout JSON (format version 1)

```ts
type Kind = 'ground' | 'boundary' | 'wall' | 'obstacle' | 'bush' | 'tree' | 'rock' | 'plant' | 'barrel' | 'crate' | 'decoration';
type ZoneName = 'center' | 'pathway' | 'bush_cluster' | 'wall_formation' | 'spawn_edge';

interface Layout {
  readonly header: {
    readonly formatVersion: 1;
    readonly arenaSize: { readonly width: number; readonly depth: number };  // metres, from the ArenaConfig (30 to 200), default 60 by 60
    readonly config: { readonly id: string; readonly hash: string };         // ArenaConfig id and SHA-256 hex of its canonical JSON
    readonly coordinateConvention: 'x-east,z-south,y-up,metres';
    readonly seed?: number;
    readonly groundVariation: { readonly enabled: boolean; readonly tintRange: number }; // 0 to 1
    readonly boundary: { readonly topHeight: number; readonly thickness: number };
    readonly zones: readonly ZoneDef[];
    readonly pathways: readonly PathDef[];
    readonly crossLinks: readonly PathDef[];
  };
  readonly placements: readonly Placement[];
  readonly hidingAreas: readonly HidingArea[];
}
interface Placement {
  readonly id: string;               // 1 to 64
  readonly kind: Kind;
  readonly asset: string;            // 1 to 128
  readonly position: { readonly x: number; readonly y: number; readonly z: number };
  readonly yaw: number;              // [0, 360)
  readonly scale: number;            // (0, 100]
  readonly group?: string;           // 1 to 64, formation or cluster name
  readonly zone?: ZoneName;
  readonly footprint?: FootprintJson; // metres in JSON, whole-degree yaw for rects
}
interface HidingArea { readonly id: string; readonly cluster: string; readonly footprint: FootprintJson; } // non-blocking
interface ZoneDef { readonly name: ZoneName; readonly id: string; readonly shape: FootprintJson; }
interface PathDef { readonly id: string; readonly points: readonly { x: number; z: number }[]; readonly width: number; readonly side?: 'north' | 'south' | 'east' | 'west'; }
```

Notes:

- The `zone` field on a Placement and the `hidingAreas` list are additions to the field list in Requirement 11.2. They keep Zone queries and the hiding footprint of a cluster in the Layout itself (see Open Points).
- A hiding area is the compound of its bushes' ground circles. It is never blocking and never appears in blocking queries.
- Footprint kinds: bush and plant Placements have no blocking footprint. Trees and rocks have one circle. Walls, barrels, crates, obstacles and boundary sides have one rect or circle.
- Large numbers are not used in the Layout. The Seed is stored as a JSON number in `[0, 4294967295]`, and the viewer takes it as a decimal string.
- The canonical printer fixes the key order: `header`, `placements`, `hidingAreas`, and inside objects the order of the interfaces above.
- A format change bumps `formatVersion`. Version 1 is the only supported version. The header gained the `config` field and a variable `arenaSize` before any Layout was shipped, so the first shipped format is still version 1. Any later change to the header or the hash input bumps the version, and `configVersion` of the ArenaConfig is bumped the same way.
- The Footprint_Query and the Planner read the arena size from the header, so they work for every valid size and need no config.

Example of one placement:

```json
{
  "id": "bush-03-02",
  "kind": "bush",
  "asset": "nature/Bush_Common",
  "position": { "x": -14.5, "y": 0, "z": 9.25 },
  "yaw": 120,
  "scale": 0.9,
  "group": "cluster-03",
  "zone": "bush_cluster"
}
```

### Derived data

| Data | Derived from | Rebuildable |
| --- | --- | --- |
| Spatial index | Layout | yes, on every Footprint_Query creation |
| ScenePlan | Layout and registry | yes |
| Scene | ScenePlan and AssetLoader | yes |
| `arena.glb` | Layout and AssetLoader | yes, byte-identical |
| `default-layout.json` | default Seed and the `showdown-60` preset | yes, byte-identical |

## Open Points for Requirements

These items surfaced while grounding the design in the real assets. The design works with the stated resolutions, and the requirements can be updated if the user prefers another choice.

1. Introduction names `variation-a.png` as the shared Kenney texture. The GLBs use `Textures/colormap.png`. The design uses `colormap.png`.
2. Requirement 13.1 limits the public entry point to Layout types, schema, Footprint_Query, Generator, Asset_Registry and Scene_Builder, but Requirement 17 needs the Exporter and the AssetLoader port types to be reachable. The design exports the Exporter factory and the port types together with the Scene_Builder.
3. Requirement 11.2 lists the Placement fields. The design adds an optional `zone` and a Layout-level `hidingAreas` list.
4. Requirement 9.3 forbids all maps except base colour and normal. The design keeps the foliage alpha cutoff, which is a threshold on the base colour texture and not a map.
5. Requirement 11.2 allows any finite yaw. The design keeps that for meshes, and requires whole-degree yaw only for rotated rect footprints so rule checks stay integer-exact.
6. Requirement 5.4 asks for a green leaf material. Nature foliage is a texture, so the registry records a measured `dominantColor` per bush asset and the rule checks that value.
7. Requirement 13.1 now also lists the ArenaConfig type, schema and presets. The design additionally exports the extension types (`WallShapeStrategy`, `ZoneLayoutStrategy`, `LayoutRule`, the registries and `ThemeConfig`) because Requirement 18.15 needs callers to implement them.
8. Requirements 4 to 7 give count defaults that equal the old fixed values (formations 10 to 14, bush clusters 8, trees 24, rocks 14, plants 80, barrels 12, crates 12, cover groups 4). The old minimums (6 formations, 6 clusters, 12 trees and so on) are now the Hard_Bounds minimums (3, 3, 10, 2, 4, 2, 2). They are lower than before, so that small arenas stay valid.
9. The `showdown-60` default theme only lists assets that exist in the Asset Survey. Custom themes can only name registered assets, so a new model needs a registry entry first.
10. The GLB toggle in the viewer loads the shipped `arena.glb` only for the `showdown-60` preset. For any other config the viewer runs the Exporter with an in-memory `FileSink`, loads the bytes, and shows the same stats.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system-essentially, a formal statement about what the system should do. Properties serve as the bridge between human-readable specifications and machine-verifiable correctness guarantees.*

Reflection on the prework merged several items. Header, version, bounds and duplicate checks share one rejection property. Count, zone and proximity rules for walls, bushes, trees, rocks, barrels and crates share one generated-layout property. Group membership, naming and the one-material rule share one scene property. The overlap check and the connectivity check stay separate because they fail in different ways.

The generators used by all of these tests are as follows: a seeded valid Layout generator (the Generator over arbitrary Seeds from `fast-check`), a mutation generator that applies one known fault to a valid Layout, and a fake in-memory AssetLoader that returns small primitive meshes with the registry triangle counts.

### Property 1: Layout print and parse round trip

*For any* valid Layout, printing it, parsing the output and printing again produces byte-identical text, and the second parsed Layout is deeply equal to the first. The printed text has Placements sorted ascending by id and a fixed key order, and two Layouts that differ only in Placement array order print to identical bytes.

**Validates: Requirements 11.1, 11.6, 11.7**

### Property 2: Invalid Layouts are rejected with complete, named errors

*For any* valid Layout and any set of injected faults (unsupported format version, missing or wrong header field including a size that differs from the config or a wrong config hash, a Footprint beyond the boundary, a duplicate id, an unknown asset id, an out-of-range scale or yaw), `parse` returns no Layout and returns one error per injected fault, each naming the Placement id or header field and the field path.

**Validates: Requirements 1.4, 1.5, 1.6, 1.7, 11.2, 11.3, 11.4, 11.5**

### Property 3: Generation is a pure function of Seed and config

*For any* Seed and valid ArenaConfig, two separate `generate` calls (including calls on freshly created Generators and calls interleaved with other Seeds) return canonical Layout JSON with identical bytes. *For any* invalid Seed or config, `generate` returns an error and no Layout.

**Validates: Requirements 12.1, 12.2, 12.7, 13.5, 18.11**

### Property 4: Generated Layouts satisfy every count, zone and placement rule

*For any* Seed, a Layout from `generate` with the `showdown-60` preset passes the whole rule chain against that preset: arena header, exact ground tiling of the arena area (3600 m2), four boundary sides with the configured height and thickness, the configured number of wall formations (10 to 14) of 2 to 30 segments with three distinct shapes, the configured bush clusters (8) of 5 to 15 bushes spread over at least 3 quadrants and within 4 m of a formation or junction, tree, rock and plant counts and model variety, no tree in `center`, at least 6 outer-ring trees and 4 trees between formations, the configured barrels and crates (12 each) in at least 4 groups, and a triangle total of at most the configured budget (250,000). The test runs over at least 100 distinct Seeds. Property 23 repeats the check for other valid sizes and configs.

**Validates: Requirements 1.1, 1.2, 1.3, 2.1, 2.4, 3.1, 3.2, 3.3, 3.5, 4.1, 4.2, 4.6, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.6, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 10.1, 12.3**

### Property 5: No two Blocking_Footprints overlap

*For any* Seed, no two Blocking_Footprints in the generated Layout overlap, except two segments of the same wall formation. *For any* valid Layout and any injected overlap between two Placements, the validator rejects the Layout with an error naming both Placement ids.

**Validates: Requirements 6.8, 12.6**

### Property 6: Open ground is connected and corridors are wide enough

*For any* Seed, every open region of the eroded occupancy grid is reachable from the `center` Zone, the Layout has at least 4 pathways reaching all four sides and at least 2 cross-links, and every pathway and cross-link keeps a clearance of at least 1 m on each side (2 m wide). *For any* valid Layout with an injected wall that seals a region, a pathway narrowed below 2 m, or fewer than 4 pathways, the validator rejects it, names the violated rule and the element, and lists each unreachable region by its bounding coordinates.

**Validates: Requirements 8.3, 8.4, 8.5, 8.6, 8.7, 8.8**

### Property 7: Footprint_Query matches a brute-force model

*For any* valid Layout and any Kind, Zone, axis-aligned region or point, the Footprint_Query returns exactly the records that a brute-force scan of all footprints selects (region overlap or touch, point containment or boundary), returns them ascending by id, and returns an empty list when nothing matches. Calling it twice with identical arguments returns deeply equal results and leaves the Layout unchanged.

**Validates: Requirements 11.8, 11.10, 11.11, 11.12, 16.3**

### Property 8: Footprint_Query rejects invalid arguments

*For any* undefined Kind or Zone name, any region with min greater than max on an axis, and any point with a non-finite coordinate, the Footprint_Query returns an error that names the invalid argument and returns no footprints.

**Validates: Requirements 5.8, 11.9**

### Property 9: Hiding areas cover their bushes and never block

*For any* generated Layout and any bush cluster, the cluster has exactly one hiding footprint that contains the ground circle of every bush in the cluster, and the hiding footprint is absent from every blocking query. `isHiddenAt` returns true for a point exactly when at least one hiding footprint contains it or has it on its boundary.

**Validates: Requirements 5.5, 5.7**

### Property 10: Scene groups, names and materials follow the plan

*For any* valid Layout built with the fake loader, every mesh sits under the Scene_Group that the Kind mapping assigns, no Placement appears in two groups, no non-ground mesh is in `ground`, no non-boundary mesh is in `boundary`, each wall formation and bush cluster has exactly one uniquely named parent under `walls` or `bushes`, modular obstacles are not children of a formation, every mesh has exactly one non-null material, and every mesh has at least one triangle of real 3D geometry.

**Validates: Requirements 2.8, 3.6, 4.5, 4.7, 5.6, 6.5, 7.5, 9.1, 10.2**

### Property 11: Ground is flat and tiles the arena

*For any* valid Layout (of any valid arena size), the built ground geometry has every vertex at Y equal to 0 and inside the playable area, with at least 2 triangles per tile, and the tile areas sum to the arena area (width x depth) with no gap and no overlap. *For any* Layout with a tile that leaves a gap, overlaps or extends outside, or a tint range outside 0 to 1, the build fails with an error naming the tile or the tint range and returns no scene.

**Validates: Requirements 2.2, 2.3, 2.5, 2.7**

### Property 12: Geometry and materials are reused per asset

*For any* valid Layout, the number of distinct geometry objects and distinct material objects in the built scene equals the number of distinct asset ids used, regardless of how many times each asset is placed.

**Validates: Requirements 10.3**

### Property 13: Scene stats and budget errors are consistent

*For any* valid Layout, the reported triangle count equals the sum over mesh instances of the triangle count of each mesh, and triangle, mesh and draw call counts are non-negative integers. *For any* Layout whose total exceeds the Triangle_Budget, the build returns no scene and an error listing the three Kinds (or all, if fewer) with the highest triangle counts, ordered from highest to lowest with ties broken by ascending Kind name, identically on every run.

**Validates: Requirements 10.4, 10.5, 10.6, 10.7**

### Property 14: Seed parsing is total and strict

*For any* string, `parseSeed` accepts it exactly when it is a non-empty string of decimal digits whose value is at most 4294967295, and otherwise returns an error. *For any* accepted Seed, two parses return the same number, and generating from it twice gives the same Layout.

**Validates: Requirements 14.3, 14.4**

### Property 15: Camera limits hold under any input sequence

*For any* sequence of pan and zoom inputs, the visible area stays between 10 m and 80 m across, and the arena stays at least partly in view.

**Validates: Requirements 14.8**

### Property 16: Building one arena does not affect another

*For any* two valid Layouts A and B, building A and then B in the same process gives scenes and stats equal to building each alone, and exporting A and then B gives GLB bytes equal to exporting each alone.

**Validates: Requirements 13.5, 17.25**

### Property 17: Export is deterministic

*For any* valid Layout, the same loader assets and the same config, two exports produce GLB files with identical bytes.

**Validates: Requirements 17.4**

### Property 18: GLB round-trip parity with the built scene

*For any* valid Layout, loading the exported GLB gives the same triangle count, the same set of Placement ids (read from `extras`, together with each Kind) and the same Scene_Group and formation or cluster names as the scene built from the same Layout. The report triangle count equals the built scene triangle count, all loaded ground vertices are at Y equal to 0, and every loaded vertex has X and Z within the playable area plus the boundary thickness. The file contains no Footprint data, no external file reference, and materials with only a base colour and an optional normal map.

**Validates: Requirements 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.14, 17.15, 17.22**

### Property 19: Failed exports leave no file and no change

*For any* valid Layout and any injected failure (missing asset, missing texture, invalid Layout, budget exceeded, size limit exceeded, sink failure at any step), the export returns the matching error, nothing new exists at the target path, and an existing file at the target is byte-for-byte unchanged. For an invalid Layout, the loader is never called. A size-limit error lists the three largest contributors by asset id and byte size, highest first with ties by ascending asset id.

**Validates: Requirements 17.11, 17.13, 17.16, 17.17, 17.18, 17.19**

### Property 20: Registry validation reports every defect

*For any* registry with injected defects (empty field, duplicate id, missing file, FBX or OBJ reference where glTF or GLB exists), validation reports one error per defect naming the asset id and the field or path, checks all entries before returning, and reports failure.

**Validates: Requirements 15.1, 15.3, 15.5, 15.6**

The next six properties cover the ArenaConfig. Their generators are: a valid ArenaConfig generator (width and depth drawn from 30 to 200 m independently, optional `auto` values, absolute or density counts, a theme chosen from registered assets) and a config mutation generator that injects known faults.

### Property 21: ArenaConfig print and parse round trip

*For any* valid ArenaConfig, printing it, parsing the output and printing again produces byte-identical text, the second parsed config is deeply equal to the first, and the config hash is the same for both. Two configs that differ only in JSON key order print to identical bytes and hash equally.

**Validates: Requirements 18.1, 18.3, 18.10**

### Property 22: Invalid configs are rejected with complete errors and nothing is generated

*For any* valid ArenaConfig and any set of injected faults (size outside 30 to 200 m, more than 3 fractional digits, tile size, centre radius or corridor width out of range, count below a Hard_Bounds minimum or above a maximum, inverted count range, unknown or misplaced theme asset id, unknown wall shape or zone layout id, too few enabled shapes, unsupported `configVersion`, an unknown field), `validate` returns no config and exactly one error per injected fault, each with a named code and the JSON path. `generate`, `createSceneBuilder` and the Exporter given the same config return the same error list, produce no Layout, scene or file, and leave previously produced results unchanged.

**Validates: Requirements 18.2, 18.3, 18.4, 18.8, 18.9, 18.15**

### Property 23: Generated Layouts satisfy the rules for random valid sizes and seeds

*For any* valid ArenaConfig (random width and depth, absolute or density counts, preset or custom theme) and any Seed for which generation succeeds, the Layout passes the whole rule chain against that config and against the Hard_Bounds: header size and config hash, tiling of the area, boundary, counts in the configured ranges, three distinct wall shapes, quadrant spread, centre radius, corridor width, connectivity, no overlap and the configured budget. *For any* valid config and any Seed, `generate` either returns such a Layout or a `GenerationError` and no Layout. The test runs over at least 100 distinct combinations, including non-square sizes and both extremes (30 by 30 and 200 by 200 m). A second case checks that the Footprint_Query matches a brute-force scan and that the Exporter bounds follow the size for each of those Layouts.

**Validates: Requirements 12.3, 12.7, 18.2, 18.6, 18.7, 18.8, 18.12, 18.14**

### Property 24: Determinism for config and Seed

*For any* valid ArenaConfig and Seed, two `generate` calls (fresh generators, interleaved with other configs and Seeds) return identical bytes, and the header records the arena width, the arena depth, the config id and the config hash of that config. Changing any config field that changes the hash changes the header, and the same config content with a different `id` gives a different header.

**Validates: Requirements 18.10, 18.11, 12.1**

### Property 25: Counts scale with the arena and never fall below the minimum

*For any* valid ArenaConfig and Seed, every generated count lies inside the resolved range for that size, is at least the Hard_Bounds minimum, and is at most the Hard_Bounds maximum. *For any* two sizes with the same density configuration where the second area is larger, each density-based resolved count is greater than or equal to the first. The centre radius is at least 8 m and at most 30 percent of the shorter side, the number of cross-link rings follows the rule in Requirement 18.6, and the number of ground tiles equals `ceil(width / tile) x ceil(depth / tile)`.

**Validates: Requirements 18.6, 18.7, 18.8**

### Property 26: The default preset reproduces the shipped Layout

*For* the `showdown-60` preset and the documented default Seed, `generate` returns bytes identical to `data/default-layout.json`. Calling `generate` with no config gives the same bytes as passing `showdown-60`. The header holds width 60, depth 60, config id `showdown-60` and the hash of that preset, and the Exporter output for the shipped Layout is byte-identical to `data/arena.glb`. This is an example-based check on one fixed input, so it is run as a vitest example with the default Seed rather than as a randomised property.

**Validates: Requirements 12.5, 17.23, 18.5, 18.16**

## Error Handling

All validation and build problems come back as values. Nothing is thrown for expected failures. Unexpected programmer errors (for example a violated internal invariant) may throw, and tests treat any throw from a public function on valid or mutated input as a failure.

| Situation | Behaviour |
| --- | --- |
| Unsupported format version, bad header, out-of-bounds Footprint, duplicate id, unknown asset | `parse` returns the full list of `ValidationError`s with Placement id and field path. No partial Layout. Nothing is retained between calls. |
| Rule chain failure (counts, bush rules, overlap, center, network, reachability, budget) | Each failed rule adds errors that name the rule and the element. All rules run. |
| Invalid ArenaConfig (any path, from the generator, the builder, the exporter or the viewer) | The complete `ConfigError` list with codes and JSON paths. Nothing is generated, built or written, and earlier results are unchanged. |
| Layout header hash differs from the supplied config | `config-hash-mismatch` error. The other rules still run. |
| Invalid Seed, or all attempts fail | `generate` returns a `GenerationError` naming the cause. No Layout is produced. |
| Missing `layout` or `loader` argument | Scene_Builder and Exporter return an error naming the missing argument before creating any object. |
| Ground tiling fault, missing boundary side | The build fails with an error naming the tile or the side. No partial scene. |
| Wall formation with fewer than 2 segments or an unknown segment type | The formation is skipped, a diagnostic is added, and the build continues. |
| Missing tree, rock or plant model | The Placement is skipped with a diagnostic naming the model. The build continues. |
| Missing registry entry at build time | Error contains the asset id. The asset is not added. |
| Missing texture file | The loader returns one error with the asset id and the file name. Other loaded assets are unchanged. |
| Triangle budget exceeded | Error with the top three Kinds, no scene, no GLB file. |
| GLB size above the limit | Error with the limit, the actual size and the top three contributors. No file written. |
| Sink failure | The temp file is removed. The target path is unchanged. |
| Viewer: invalid Seed | An error message appears. The current arena stays. |
| Viewer: asset or GLB load failure | A message names the asset id or the file. Other assets keep rendering. The viewer stays responsive. |

Fallback for byte determinism: if the spike task shows that `GLTFExporter` followed by the normaliser is not byte-stable, the Exporter switches to building the glTF document directly with `@gltf-transform/core` from the ScenePlan and the Node asset reader. The ScenePlan, the Exporter interface and Properties 16 to 19 stay the same.

## Testing Strategy

Property-based testing applies here. The Layout parser and printer, the Generator, the rule chain, the Footprint_Query, the Planner and the stats are pure functions with large input spaces. Property tests use `fast-check` with `vitest`. Each property is one property-based test with at least 100 iterations (Property 4 uses at least 100 distinct Seeds), and each test carries a comment tag in this format:

`Feature: showdown-arena-environment, Property {number}: {property text}`

Property-based testing does not apply to the following, and they use other tests:

- GLTF library behaviour and the `GLTFExporter` internals: integration tests with 1 to 3 real assets from `assets/`.
- Viewer rendering, lights, background colour and overlay colours: example tests with a headless renderer and a snapshot of scene settings.
- Package configuration (strict TypeScript, pinned versions, entry point exports, no SyncEngine dependency, no excluded assets): smoke tests that read `package.json`, `tsconfig` and the compiled output.

### Unit and example tests

- Registry: every entry has a source, format, licence and existing files; the pack names and CC0 1.0 text appear in `CREDITS.md`; no snow, character, coin or trap asset exists; `colormap.png` and the foliage textures have the stated colour spaces.
- Bush assets have a green `dominantColor` (green channel above red and blue).
- Wall segment types: at least three, longest at least twice the shortest, box geometry with at least 8 vertices and a texture.
- Missing argument errors for Scene_Builder and Exporter, missing model and missing texture errors, skipped formation diagnostics, missing boundary side.
- Hand-authored Layout builds without the Generator.
- Default Layout: regenerating from the documented Seed gives the shipped bytes, and regenerating `arena.glb` gives the shipped bytes (a build check, not a property).
- Atomic write with a real temp directory and the Node sink.

### Integration tests

- Node asset reader against real files in `assets/`: load `kenney/barrel`, `nature/Bush_Common` and `nature/Rock_Medium_1`; compare triangle counts with the registry values (148, 900 and 342).
- Full pipeline on the default Layout: generate, build, export, reload with `GLTFLoader` in a Node environment, and compare stats.
- Viewer smoke test with a headless browser: first frame within 5 seconds, Seed change, debug overlay on and off, GLB toggle.

### Config and scale checks

- Each preset (`showdown-60`, `small-40`, `large-100`) passes the schema, and the Generator produces valid Layouts for 100 Seeds on each. The preset hashes are pinned in a test, so an accidental preset change fails the build.
- Integer range: at 200 m by 200 m, a checked-arithmetic wrapper asserts that no intermediate value in geometry and rule code exceeds `Number.MAX_SAFE_INTEGER`.
- Reachability at 200 m by 200 m with a 250 mm cell completes within a recorded time bound (a benchmark test that records the time and fails above 10 times the recorded baseline), and the same Layout validated with a 1 m cell gives the same pass or fail result.
- Extension points: a test registers an extra wall shape, an extra zone layout and an extra rule in one generator, and checks that a second generator created in the same process does not see them.

### Boundary checks

- Compiled output of `src/data` has no import of `three` and no `window` or `document` reference.
- No module-level mutable state: a lint rule forbids top-level `let`, mutable exported objects and mutable module-scope collections.
- Build gate: strict TypeScript compiles with 0 errors, and the package has no declared dependency on any SyncEngine package.

### Tasks that depend on the design

- Spike: prove byte-identical GLB output from `GLTFExporter` plus the normaliser on two runs and two operating systems, or switch to the documented fallback.
- Script `measure-assets` computes triangle counts, bounds and dominant colours from the real files and fails the build if the registry differs.
