# Implementation Plan: Showdown Arena Environment

## Overview

The package `@showdown/arena` is built bottom-up in TypeScript (strict) under `game/`. Pure data modules come first (geometry, ArenaConfig and presets, Layout, registry, rule chain, Footprint_Query, Generator, Planner). The ArenaConfig task comes before every rule chain and generator task that reads it. Then come the rendering modules (loaders, Scene_Builder, Exporter), then the viewer and the public entry point. A spike task early on proves byte-identical GLB export, so the Exporter design is settled before later work depends on it. Each correctness property from design.md is its own optional test sub-task placed next to the code it checks.

Conventions for all tasks:

- Code lives under `game/packages/arena/` as laid out in design.md. Data modules under `src/data` import no Three.js and use no DOM globals.
- Rules use integer millimetres and the whole-degree sine and cosine table. No wall-clock time, unseeded randomness or floats in rule code.
- Dependencies are injected (loader, sink, hasher, registry, seed, wall shape registry, zone layout registry, extra rules). No module-level mutable state.
- Nothing about the map is hard-coded. Arena size, half-extents, area, tile size, centre radius, corridor width, counts, budget, GLB size limit, agent radius and grid cells come from the `ArenaConfig` through `ResolvedArena`. The `showdown-60` preset (60 m by 60 m) is the default value of the config, not a constant in rule or generator code.
- The world unit is the metre (glTF 2.0, Three.js, Unity). Integer millimetres are only an internal exact-arithmetic representation. Never introduce centimetres.
- Do not hand-write loaders, glTF or GLB writers, image decoders, or random number algorithms. Use the pinned libraries.
- Property tests use `fast-check` with `vitest`, at least 100 iterations, with a comment tag `Feature: showdown-arena-environment, Property N: ...`.

## Tasks

- [x] 1. Scaffold the workspace and pin dependencies
  - [x] 1.1 Create the pnpm workspace and the `@showdown/arena` package with exact pinned dependency versions
    - Create `game/package.json`, `game/pnpm-workspace.yaml`, `game/tsconfig.base.json` (strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) and `game/packages/arena/package.json`, `tsconfig.json`, `vitest` config and the `src/data`, `src/render`, `src/viewer`, `src/ports`, `test`, `scripts` folders
    - Look up the current stable version of each library with `pnpm view <name> version` and record exact versions with no `^` or `~`: `three`, `@types/three`, `@gltf-transform/core`, `pure-rand`, `zod`, `@noble/hashes`, `vitest`, `fast-check`, `vite`, `typescript`
    - Add an ESLint config that forbids top-level `let` and mutable module-scope collections, and add scripts `build`, `test` (single run), `lint`
    - Declare no dependency on any SyncEngine package
    - Confirm `pnpm install` and `pnpm -r build` succeed on the empty package
    - _Requirements: 13.6, 13.7, 13.8, 16.1, 12.2, 17.2_

  - [x] 1.2 Write smoke tests for package configuration
    - Assert every dependency version is exact (no range operators), no SyncEngine dependency exists, and `tsc --noEmit` passes in strict mode
    - _Requirements: 13.6, 13.7, 13.8, 16.1_

- [x] 2. Spike: byte-identical GLB export
  - [x] 2.1 Prove that `GLTFExporter` plus the `@gltf-transform/core` normaliser produces identical bytes across runs
    - Write `scripts/spike-glb-determinism.ts` that builds a small fixture scene from primitive meshes with a textured material and Placement `extras`, exports it twice in one process and in two separate processes, normalises (fixed generator string, original PNG bytes re-embedded, sorted resources) and compares bytes
    - Check that the output embeds the texture, has no external reference and uses only base colour and optional normal map
    - Write the outcome and the chosen route (exporter plus normaliser, or the documented fallback of building the glTF document directly with `@gltf-transform/core`) to `game/packages/arena/SPIKE-GLB.md`
    - Add a vitest test that fails if two exports of the fixture differ
    - _Requirements: 17.2, 17.4, 17.6, 17.7, 17.8_

- [x] 3. Geometry, Layout types and canonical printer
  - [x] 3.1 Implement integer geometry in `src/data/geometry`
    - Define `Mm`, `Shape` (rect, circle, compound), the 360-entry sine and cosine table scaled by 1,000,000, and `ShapeOps` (`contains`, `overlaps` by separating axis test, `distance`, `bounds`)
    - Touching counts as overlap and boundary counts as inside
    - Keep every intermediate value a safe integer for coordinates up to 400,000 mm (arenas up to 200 m): never multiply two table-scaled values, and expose a checked-arithmetic helper that tests can swap in
    - _Requirements: 11.13, 12.1, 8.5, 1.5_

  - [x] 3.2 Write unit tests for geometry
    - Compare the table with `Math.sin` and `Math.cos` to within one unit, and cover contains, overlaps and distance edge cases (touching, rotated, compound), including shapes at the corners of a 200 m by 200 m arena
    - _Requirements: 11.8, 11.13_

  - [x] 3.3 Implement Layout types, zod structure schema, canonical printer and parser
    - Define `Layout`, `Placement`, `HidingArea`, `ZoneDef`, `PathDef`, `Kind`, `ZoneName` as in design.md, with `formatVersion` 1, a header `arenaSize` of variable `width` and `depth` in metres, and a header `config` of `{ id, hash }` (string fields only here, the hash logic comes from tasks 3.5 and 3.8)
    - Convert metres to `Mm` exactly on parse, with at most three fractional digits
    - Implement `LayoutPrinter` with fixed key order, Placements sorted ascending by id, no exponent, single trailing newline
    - Implement structural parse returning `Result<Layout, ValidationError>` with the full error list, field paths and no partial Layout
    - _Requirements: 1.3, 1.4, 1.6, 11.1, 11.2, 11.4, 11.5, 11.6_

  - [x] 3.4 Write property test for print and parse round trip
    - **Property 1: Layout print and parse round trip**
    - **Validates: Requirements 11.1, 11.6, 11.7**

  - [x] 3.5 Implement the ArenaConfig schema, resolver, canonical printer, hash and presets in `src/data/config`
    - Define `ArenaConfig`, `ThemeConfig`, `CountSpec`, `ConfigError`, `ConfigDeps` and the `Hasher` port in `src/ports`, with `configVersion` 1, as in design.md
    - Implement the zod structure schema and the semantic rules, collecting every error with a named code and a JSON path: size 30 to 200 m per side with non-square allowed, at most 3 fractional digits, tile size 5 to 20 m, boundary height 0.5 to 1.5 m and thickness 1 to 5 m, tint range 0 to 1, centre radius at least 8 m and at most 30 percent of the shorter side, corridor width 2 to 12 m, agent radius 0.25 to 1 m, `layout-too-tight`, count ranges and the Hard_Bounds minimums and scaled maximums, theme asset ids that exist in the Asset_Registry with a matching placement Kind, theme variety and the 2 times wall segment ratio, enabled wall shapes and zone layout id that exist in the injected id sets, budget and size limit ranges
    - Implement `resolve(config, hasher)` with integer-only arithmetic (centre radius, corridor width, cross-link rings and offsets, tiles, density-based counts, reachability cell, spatial index cell), the canonical printer (fixed key order, metres with at most 3 fractional digits) and `hash` (SHA-256 hex of the canonical text)
    - Add the `@noble/hashes` adapter for `Hasher` and the frozen presets `showdown-60`, `small-40` and `large-100` in `presets.ts`, and make `showdown-60` the value used when no config is passed
    - Return the typed config or the complete error list, never a partial config
    - _Requirements: 1.1, 1.3, 2.4, 3.2, 3.3, 8.1, 8.5, 10.1, 17.12, 18.1, 18.2, 18.3, 18.5, 18.6, 18.7, 18.8, 18.9, 18.10, 18.15_

  - [x] 3.6 Write property test for the ArenaConfig round trip
    - File `test/config.roundtrip.property.test.ts`
    - **Property 21: ArenaConfig print and parse round trip**
    - **Validates: Requirements 18.1, 18.3, 18.10**

  - [x] 3.7 Write unit tests for the config schema, presets and scaling
    - File `test/config.schema.test.ts`
    - Cover each error code, the size bounds (30 and 200 inclusive, 29.999 and 200.001 rejected, non-square accepted), each preset passing the schema with its hash pinned, the resolver table in design.md for 30 x 30, 40 x 40, 60 x 60, 100 x 100 and 200 x 200 m, density maxima, and the largest density product staying below `Number.MAX_SAFE_INTEGER`
    - _Requirements: 18.2, 18.3, 18.5, 18.6, 18.7, 18.8, 18.9_

  - [x] 3.8 Record the config in the Layout header
    - Implement `buildHeader(resolvedArena, zoneLayoutResult, boundary, ground)` in `src/data/layout/header.ts`, which writes arena width and depth in metres, config id, config hash, convention, format version, ground variation, boundary, zones, pathways and cross-links
    - Extend the canonical printer and the parser to print and read the `config` field in the fixed key order, and add `verifyHeader(layout, resolvedArena)` that returns `config-hash-mismatch`, size mismatch and missing-field errors for the header rule
    - _Requirements: 1.3, 1.6, 18.10, 18.12_

- [x] 4. Asset registry, assets and credits
  - [x] 4.1 Create the Asset_Registry, copy referenced assets and write the credits file
    - Add registry entries for every model in the design survey and for the primitive entries (`terrain/ground-tile`, `terrain/boundary`, `terrain/wall-seg-1`, `terrain/wall-seg-2`, `terrain/wall-seg-4`), with source pack, glTF or GLB source path, licence, dependencies, allowed Kinds, triangles, default scale, footprint hint and material settings (colour spaces, tint, dominant colour, alpha cutoff)
    - Reference `Kenney/Models/GLB format/Textures/colormap.png` instead of `variation-a.png`, and reference glTF or GLB files only
    - Write `scripts/copy-assets.ts` that copies only registry-referenced files into `packages/arena/assets`, and write `CREDITS.md` naming "Kenney Platformer Kit 4.1" and "Quaternius Stylized Nature MegaKit (free version)" with CC0 1.0
    - Write `scripts/measure-assets.ts` that reads the real files with `@gltf-transform/core` and fails if triangle counts or dominant colours differ from the registry
    - _Requirements: 15.1, 15.2, 15.3, 15.4, 9.2, 9.4, 9.8, 4.3, 5.4, 6.1, 6.2, 6.3, 7.1, 7.2_

  - [x] 4.2 Implement `validateRegistry` with an injected `FileProbe`
    - Report one error per missing file, per empty field and per duplicate id, naming the asset id and path or field, check every entry before returning, and fail the validation when any error exists
    - Check the credits file for both pack names and the CC0 1.0 statement
    - _Requirements: 15.1, 15.5, 15.6, 15.7_

  - [x] 4.3 Write property test for registry validation
    - **Property 20: Registry validation reports every defect**
    - **Validates: Requirements 15.1, 15.3, 15.5, 15.6**

  - [x] 4.4 Write unit tests for the registry and credits
    - Assert no snow, character, coin or trap asset exists, bush assets have a green dominant colour, there are at least three wall segment types with longest at least twice the shortest, and `CREDITS.md` check passes and fails correctly
    - _Requirements: 4.3, 5.4, 9.4, 9.8, 15.2, 15.7_

- [ ] 5. Rule chain and Layout_Schema
  - [x] 5.1 Implement the uniform-grid spatial index in `src/data/footprint`
    - Build a uniform grid over footprints with insert, region candidates and point candidates, used by the rule chain, the Footprint_Query and the Generator, where the cell size is a constructor argument derived from the arena size (2 m for every allowed size, at most 100 cells per axis) and the grid covers the half-extents passed in
    - _Requirements: 6.8, 11.8, 12.6_

  - [x] 5.2 Implement rules 1 to 5: header, placement fields, bounds, ground tiling, boundary
    - One file per rule under `src/data/schema/rules`, each a `LayoutRule` that reads its limits from `ctx.arena` (the resolved ArenaConfig) and the Hard_Bounds, returning a list of `ValidationError`
    - Header rule names the unsupported version or the missing field and checks size, config id and config hash through `verifyHeader`, bounds rule checks X within the half-width and Z within the half-depth and reports one error per offending Placement, ground rule checks that tile areas sum to width times depth with the configured tile size, no gap or overlap and tint range 0 to 1, boundary rule checks four sides, the configured height and thickness, outside the area and gap-free footprints
    - _Requirements: 1.1, 1.4, 1.5, 1.6, 1.7, 2.4, 2.5, 2.7, 3.1, 3.2, 3.3, 3.5, 11.2, 11.3, 11.5, 18.8, 18.12_

  - [x] 5.3 Implement rules 6 to 9: walls, bushes, nature, cover
    - Wall rule: formation count in the configured range (Hard_Bounds 3 to scaled 40), 2 to 30 segments, three distinct enabled shapes with one formation of each, footprint within 0.1 m of segment bounds, segment types from the theme
    - Bush rule: cluster count in the configured range, 5 to 15 bushes per cluster, cluster zone, within 4 m of a formation or junction, three quadrants, bush models from the theme, one non-blocking hiding footprint per cluster, errors name the cluster and the criterion
    - Nature rule: tree, rock and plant counts in the configured ranges and variety from the theme, footprints, 6 outer-ring trees, 4 trees between formations, none in `center`
    - Cover rule: barrel and crate counts in the configured ranges, every enabled crate model used, at least the configured number of groups, footprints, theme models only
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 4.8, 5.1, 5.2, 5.3, 5.4, 5.5, 5.9, 6.1, 6.2, 6.3, 6.4, 6.6, 7.1, 7.2, 7.3, 7.4, 7.6, 18.8, 18.9, 18.12_

  - [x] 5.4 Implement rules 10 to 14: overlap, center, network, reachability, budget
    - Overlap rule through the spatial index, naming both Placement ids and allowing same-formation contact
    - Center rule: radius equal to the configured radius and at least 8 m, at most 4 low cover items of at most 1.5 m
    - Network rule: at least 4 pathways reaching all sides, cross-links matching the configured rings (at least 2, and 4 per ring for the default zone layout), clearance sampling every 500 mm for at least 2 m width, one connected network
    - Reachability rule: occupancy grid with the configured cell (default 250 mm) and agent radius (default 500 mm) over `ceil(width / cell)` by `ceil(depth / cell)` cells in single typed arrays allocated once per validation, flood fill from `center`, report each unreachable region by bounding coordinates; inflate by `ceil(agentRadius / cell)` cells so a coarser cell stays conservative
    - Budget rule: registry triangle sum at most the configured Triangle_Budget
    - _Requirements: 6.8, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 10.1, 12.6, 18.8, 18.12, 18.14_

  - [x] 5.5 Wire the rule chain into `parse` and `validate`
    - Implement `createLayoutSchema(options)` that takes the registry, hasher, presets and the rule registry from task 5.7, and exposes `parse(json, config?)` and `validate(layout, config?)`
    - Run structural parse, then every rule in order (built-in rules, then injected rules, with replacements applied) without stopping at the first error, and return the full list or a typed Layout, never partial
    - Resolve the config from the argument or, when it is omitted, from the header hash among the presets, and apply only the Hard_Bounds when no preset matches
    - Keep no state between calls so a failed parse leaves any earlier Layout unchanged
    - _Requirements: 1.4, 11.4, 8.7, 18.12, 18.15_

  - [ ] 5.6 Write property test for invalid Layout rejection
    - **Property 2: Invalid Layouts are rejected with complete, named errors**
    - Use Layouts from the Generator (default preset and other sizes) and a fault-injection mutation generator that includes a size differing from the config and a wrong config hash
    - **Validates: Requirements 1.4, 1.5, 1.6, 1.7, 11.2, 11.3, 11.4, 11.5**

  - [x] 5.7 Implement the injectable rule registry
    - In `src/data/schema/rule-registry.ts` define `LayoutRule`, `RuleContext` and `createRuleRegistry({ extraRules, replaceRules })`, which returns an immutable ordered list: the built-in rules, replacements applied by id, then extra rules appended
    - Reject duplicate rule ids and any attempt to replace or remove a core rule (header, placement fields, bounds, overlap) with a named error
    - Add unit tests in `test/rule-registry.test.ts` that an extra rule runs and its errors appear in the full list, a replaced rule runs instead of the built-in one, and a second registry created in the same process does not see either
    - _Requirements: 13.5, 18.15_

  - [x] 5.8 Write range and bound tests for the rule code at the largest size
    - Files `test/integer-range.test.ts` and `test/reachability-bounds.test.ts`
    - With a checked-arithmetic wrapper, run geometry, overlap and reachability on synthetic Layouts at 200 m by 200 m and assert no intermediate value exceeds `Number.MAX_SAFE_INTEGER`
    - Run the reachability rule at 200 m by 200 m with a 250 mm cell (800 by 800 cells), record the time, assert it stays within 10 times the recorded baseline, and assert that a 1 m cell gives the same pass or fail result
    - _Requirements: 8.7, 18.14_

- [ ] 6. Checkpoint - Data foundations
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 7. Footprint_Query
  - [x] 7.1 Implement `createFootprintQuery`
    - Build records for blocking footprints and hiding areas, and implement `byKind`, `byZone`, `byRegion`, `atPoint` and `isHiddenAt` over the spatial index, reading the arena size from the Layout header so it works for every valid size
    - Sort results ascending by id, return an empty list when nothing matches, return errors for undefined Kind or Zone, min greater than max, or non-finite coordinates
    - Read only Layout data, keep hiding records out of blocking queries, and export no collision, damage, visibility or movement function
    - _Requirements: 5.5, 5.7, 5.8, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13, 16.2, 16.3_

  - [x] 7.2 Write property test for Footprint_Query against a brute-force model
    - **Property 7: Footprint_Query matches a brute-force model**
    - **Validates: Requirements 11.8, 11.10, 11.11, 11.12, 16.3**

  - [x] 7.3 Write property test for invalid query arguments
    - **Property 8: Footprint_Query rejects invalid arguments**
    - **Validates: Requirements 5.8, 11.9**

  - [ ] 7.4 Write property test for hiding areas
    - **Property 9: Hiding areas cover their bushes and never block**
    - **Validates: Requirements 5.5, 5.7**

- [ ] 8. Generator
  - [x] 8.1 Implement generator foundation and the zone, ground and boundary stages
    - Create `src/data/generator` with the `Generator` and `GeneratorOptions` types, Seed validation, config validation through the ArenaConfig schema (returning the complete error list and building nothing), a PRNG wrapper over `pure-rand` (xoroshiro128plus) that jumps per attempt, and the pipeline stage type that carries `ResolvedArena`
    - Implement the default zone layout strategy `center-arms-diamond` (centre circle with the configured radius, four pathway arms, one cross-link diamond per configured ring at the ring offset, keep-clear corridors of the configured width) and register it in the zone layout registry from task 8.10
    - Implement the ground stage (tiles of the configured size, last row and column trimmed, so 6 by 6 tiles of 10 m for the default) and the boundary stage (four boxes with the configured height and thickness), and write the header through `buildHeader` from task 3.8
    - _Requirements: 1.1, 1.2, 1.3, 2.4, 3.1, 3.5, 8.1, 8.3, 8.4, 12.2, 12.7, 18.4, 18.6, 18.7, 18.10, 18.15_

  - [x] 8.2 Implement wall formation strategies
    - One `WallShapeStrategy` per shape (straight, L, U, cross, ring with opening) using the theme wall segment sizes, registered in the wall shape registry from task 8.10, placed in free areas outside corridors and the centre via the spatial index
    - Choose the formation count in the configured range, use each enabled shape at least once first (at least three distinct shapes), and read only enabled shape ids from the registry
    - Emit a Blocking_Footprint per segment matching its mesh bounds
    - _Requirements: 4.1, 4.2, 4.3, 4.6, 12.6, 18.15_

  - [x] 8.3 Implement bush cluster and cover stages
    - Choose the configured number of cluster centres within 4 m of a formation or pathway junction, assigned round-robin across quadrants, with 5 to 15 bushes each, bush models taken from the theme, and one compound non-blocking hiding area per cluster
    - Place the configured barrels and crates in the configured number of groups of 2 to 4 within 2 m of each other, at most 4 low items in the centre, every enabled crate model used
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5, 5.6, 7.1, 7.2, 7.3, 7.4, 8.2, 12.6, 18.7_

  - [x] 8.4 Implement tree, rock and plant stages and `createGenerator`
    - Place the configured numbers of outer-ring trees, trees between formations, none in `center`, with theme models (at least three tree models, two rock models and four plant models), circle footprints for trunks and rocks and none for plants
    - Implement `createGenerator(options)` that takes the registry, hasher, layout schema, wall shape registry and zone layout registry as arguments, accepts an optional `ArenaConfig` (default `showdown-60`), runs the full rule chain at the end including injected rules, retries with a jumped PRNG up to `generation.maxAttempts`, and returns a `GenerationError` naming the cause when every attempt fails (including configs that would exceed the configured Triangle_Budget) or the complete config error list when the config is invalid
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.6, 6.8, 10.1, 12.1, 12.3, 12.6, 12.7, 18.4, 18.7, 18.11, 18.15_

  - [x] 8.5 Write property test for deterministic generation
    - **Property 3: Generation is a pure function of Seed and config**
    - **Validates: Requirements 12.1, 12.2, 12.7, 13.5**

  - [ ] 8.6 Write property test for generated Layout rules
    - **Property 4: Generated Layouts satisfy every count, zone and placement rule**
    - Run over at least 100 distinct Seeds
    - **Validates: Requirements 1.1, 1.2, 1.3, 2.1, 2.4, 3.1, 3.2, 3.3, 3.5, 4.1, 4.2, 4.6, 5.1, 5.2, 5.3, 6.1, 6.2, 6.3, 6.4, 6.6, 7.1, 7.2, 7.3, 7.4, 8.1, 8.2, 10.1, 12.3**

  - [ ] 8.7 Write property test for non-overlapping Blocking_Footprints
    - **Property 5: No two Blocking_Footprints overlap**
    - **Validates: Requirements 6.8, 12.6**

  - [ ] 8.8 Write property test for connectivity and corridor width
    - **Property 6: Open ground is connected and corridors are wide enough**
    - **Validates: Requirements 8.3, 8.4, 8.5, 8.6, 8.7, 8.8**

  - [x] 8.9 Generate the default Layout and add the regeneration check
    - Document the default Seed, write `scripts/generate-default.ts` that writes `data/default-layout.json` from the `showdown-60` preset through the canonical printer, and add a vitest check that regenerating from the Seed and the `showdown-60` preset gives bytes identical to the shipped file
    - Add a test that a hand-authored Layout is accepted by the schema without calling the Generator
    - _Requirements: 12.4, 12.5, 11.1, 18.16_

  - [x] 8.10 Implement the injectable wall shape and zone layout registries
    - In `src/data/generator/registries` define `WallShapeStrategy`, `WallShapeRegistry`, `ZoneLayoutStrategy`, `ZoneLayoutResult`, `ZoneLayoutRegistry` and `ResolvedArena`-shaped input types (plain numbers in millimetres), and factories `createWallShapeRegistry(strategies)` and `createZoneLayoutRegistry(strategies)` that copy their input into an immutable registry, reject duplicate ids with a named error, and use no module-level state
    - Expose `ids()` so the ArenaConfig schema can check enabled shape ids and the zone layout id against the registries that are actually injected
    - Add unit tests in `test/registries.test.ts` that a strategy registered in one registry is invisible to a second registry created in the same process
    - _Requirements: 13.5, 18.15_

  - [ ] 8.11 Write property test for invalid config rejection
    - File `test/config.invalid.property.test.ts`
    - **Property 22: Invalid configs are rejected with complete errors and nothing is generated**
    - **Validates: Requirements 18.2, 18.3, 18.4, 18.8, 18.9, 18.15**

  - [ ] 8.12 Write property test for generated Layouts at random sizes and seeds
    - File `test/generator.sizes.property.test.ts`
    - **Property 23: Generated Layouts satisfy the rules for random valid sizes and seeds**
    - Cover at least 100 combinations including non-square sizes and the extremes 30 x 30 and 200 x 200 m, and check the Footprint_Query against a brute-force scan and the Exporter bounds for each
    - **Validates: Requirements 12.3, 12.7, 18.2, 18.6, 18.7, 18.8, 18.12, 18.14**

  - [ ] 8.13 Write property test for determinism of config and Seed
    - File `test/generator.config-determinism.property.test.ts`
    - **Property 24: Determinism for config and Seed**
    - **Validates: Requirements 12.1, 18.10, 18.11**

  - [ ] 8.14 Write property test for count scaling
    - File `test/config.scaling.property.test.ts`
    - **Property 25: Counts scale with the arena and never fall below the minimum**
    - **Validates: Requirements 18.6, 18.7, 18.8**

- [x] 9. Planner
  - [x] 9.1 Implement `planScene` in `src/data/plan`
    - Map Kinds to the seven Scene_Group names, set group paths `['walls', formation]` and `['bushes', cluster]`, order nodes by group path then Placement id, and return errors for unknown assets
    - _Requirements: 4.5, 5.6, 6.5, 7.5, 17.5_

  - [x] 9.2 Write unit tests for the Planner
    - Cover the Kind to group mapping, unique group names, one group per Placement and stable ordering
    - _Requirements: 2.8, 3.6, 4.5, 5.6, 6.5, 7.5_

- [ ] 10. Checkpoint - Data modules complete
  - Ensure all tests pass, ask the user if questions arise.

- [ ] 11. Render modules: ports, adapters and Scene_Builder
  - [x] 11.1 Define ports and test doubles in `src/ports` and `src/render`
    - Define `AssetLoader`, `LoadedAsset`, `FileSink`, `FileProbe` and error types, a fake in-memory loader returning small meshes with registry triangle counts, and primitive geometry factories for `box` and `plane` entries with palette UVs
    - _Requirements: 13.3, 9.2, 9.3, 4.4_

  - [x] 11.2 Implement the browser GLTF adapter and the Node reader adapter
    - Browser adapter wraps Three.js `GLTFLoader` with an injected base URL. Node adapter wraps `@gltf-transform/core` `NodeIO` to read `.gltf`, `.bin` and `.glb`, builds `BufferGeometry` and materials, and keeps original PNG bytes without decoding pixels
    - Return one error with the asset id and the file name for a missing texture, and leave other loaded assets unchanged
    - _Requirements: 9.2, 9.6, 9.7, 13.7, 17.17_

  - [x] 11.3 Implement `createSceneBuilder`
    - Take `registry`, `arena` (the `ResolvedArena` of the producing config) and `layoutSchema` as factory arguments, and read the Triangle_Budget, tile size and boundary values from `arena`
    - Reject missing `layout` or `loader` before creating any object, validate the Layout first, and build the seven named groups with formation and cluster parents from the ScenePlan
    - Reuse one geometry and one material per asset id, build flat ground tiles at Y equal to 0 with optional tint vertex colours, fail the whole build on a ground fault or missing boundary side, skip bad formations and missing nature models with diagnostics, and report missing registry entries
    - Compute triangle, mesh and draw call stats and fail with the top three Kinds (ties by ascending name) when the budget is exceeded
    - _Requirements: 2.1, 2.2, 2.3, 2.5, 2.6, 2.7, 2.8, 3.1, 3.4, 3.6, 3.7, 4.4, 4.5, 4.7, 4.8, 5.6, 6.5, 6.7, 7.5, 9.1, 9.7, 10.1, 10.2, 10.3, 10.4, 10.5, 10.6, 10.7, 13.3, 13.4, 13.5_

  - [ ] 11.4 Write property test for scene groups, names and materials
    - **Property 10: Scene groups, names and materials follow the plan**
    - **Validates: Requirements 2.8, 3.6, 4.5, 4.7, 5.6, 6.5, 7.5, 9.1, 10.2**

  - [ ] 11.5 Write property test for flat ground tiling
    - **Property 11: Ground is flat and tiles the arena**
    - **Validates: Requirements 2.2, 2.3, 2.5, 2.7**

  - [ ] 11.6 Write property test for geometry and material reuse
    - **Property 12: Geometry and materials are reused per asset**
    - **Validates: Requirements 10.3**

  - [ ] 11.7 Write property test for scene stats and budget errors
    - **Property 13: Scene stats and budget errors are consistent**
    - **Validates: Requirements 10.4, 10.5, 10.6, 10.7**

  - [x] 11.8 Write unit and integration tests for loaders and the Scene_Builder
    - Load `kenney/barrel`, `nature/Bush_Common` and `nature/Rock_Medium_1` from real files and compare triangle counts with the registry (148, 900, 342)
    - Cover missing argument errors, missing texture and model errors, skipped formations and a missing boundary side
    - _Requirements: 3.7, 4.8, 6.7, 9.6, 9.7, 13.4_

- [ ] 12. Exporter
  - [x] 12.1 Implement `createExporter` following the route chosen in the spike
    - Validate the Layout before loading any asset, build through the Scene_Builder, export binary with Placement `extras` and no Footprint, normalise with `@gltf-transform/core`, embed original PNG bytes, and report triangles, meshes, nodes, materials and bytes
    - Fail with the budget error, the size-limit error (limit, actual size and three largest contributors, ties by ascending asset id), missing asset and missing texture errors, writing nothing in each case
    - Take `arena` (the `ResolvedArena`) as a factory argument, accept `maxBytes` with a default of the configured GLB size limit (41,943,040 for `showdown-60`) and write once through the injected `FileSink`
    - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.11, 17.12, 17.13, 17.16, 17.17, 17.19, 17.22, 17.24, 17.25_

  - [x] 12.2 Implement the Node atomic `FileSink`
    - Write `<target>.tmp` in the target directory, rename on success, and remove the temp file on any failure so an existing target is unchanged
    - _Requirements: 17.18_

  - [ ] 12.3 Write property test for isolation between arenas
    - **Property 16: Building one arena does not affect another**
    - **Validates: Requirements 13.5, 17.25**

  - [ ] 12.4 Write property test for deterministic export
    - **Property 17: Export is deterministic**
    - **Validates: Requirements 17.4**

  - [ ] 12.5 Write property test for GLB parity with the built scene
    - **Property 18: GLB round-trip parity with the built scene**
    - **Validates: Requirements 17.5, 17.6, 17.7, 17.8, 17.9, 17.10, 17.14, 17.15, 17.22**

  - [ ] 12.6 Write property test for failed exports
    - **Property 19: Failed exports leave no file and no change**
    - **Validates: Requirements 17.11, 17.13, 17.16, 17.17, 17.18, 17.19**

  - [x] 12.7 Export the shipped `arena.glb` and add the regeneration check
    - Write `scripts/export-glb.ts` that builds `data/arena.glb` from `data/default-layout.json` and the `showdown-60` preset with the Node adapter and sink, and add a vitest check that regenerating gives bytes identical to the shipped file
    - _Requirements: 17.23, 17.4, 17.7, 18.16_

  - [ ] 12.8 Write the default preset parity test
    - File `test/default-preset.parity.test.ts`
    - **Property 26: The default preset reproduces the shipped Layout**
    - Run it as an example on the documented default Seed, because the input is fixed, and check that generating with no config equals generating with `showdown-60`
    - **Validates: Requirements 12.5, 17.23, 18.5, 18.16**

- [ ] 13. Preview_Viewer
  - [x] 13.1 Implement `parseSeed` and the pure camera controller in `src/viewer`
    - `parseSeed` accepts a non-empty decimal string with value at most 4294967295 and returns an error otherwise
    - Camera controller state: orthographic top-down with tilt 0 to 25 degrees, taking the arena width, depth and boundary thickness as input, zoom clamped so the visible area is between 10 m and the larger of 80 m and the framing extent, pan clamped so the arena stays at least partly in view, initial framing of the configured arena plus boundary
    - _Requirements: 14.2, 14.4, 14.8_

  - [x] 13.2 Implement the Vite viewer app
    - Load the default Layout (from the `showdown-60` preset), build and render the first frame, add the Seed input, debug overlay (three outline colours from Footprint_Query and Zone data, removed when off), source toggle between the built scene and `arena.glb`, and the stats panel updated within 1 second
    - Use one shadow-casting directional light with soft shadows and a sky colour with HSL lightness of at least 70 percent
    - Show named errors for an invalid Seed, an asset failure and a GLB load failure, keep the current arena where required, and stay responsive
    - _Requirements: 9.5, 14.1, 14.2, 14.3, 14.4, 14.5, 14.6, 14.7, 14.8, 14.9, 17.20, 17.21_

  - [ ] 13.3 Write property test for Seed parsing
    - **Property 14: Seed parsing is total and strict**
    - **Validates: Requirements 14.3, 14.4**

  - [ ] 13.4 Write property test for camera limits
    - **Property 15: Camera limits hold under any input sequence**
    - **Validates: Requirements 14.8**

  - [ ] 13.5 Write viewer smoke tests
    - With a headless browser check the first frame within 5 seconds, a Seed change, overlay on and off, the GLB toggle, and the light and background settings
    - _Requirements: 9.5, 14.1, 14.3, 14.5, 14.6, 17.20_

  - [ ] 13.6 Add the preset picker and the config JSON paste to the viewer
    - Implement `parseConfigInput(text)` in `src/viewer/config-input.ts` (parse JSON, validate with the ArenaConfig schema, return the config or the complete error list with code, path and message) and the config panel in `src/viewer/config-panel.ts` with a preset picker and a text area
    - On a valid config, regenerate the Layout for the current Seed, rebuild the scene with a builder created for that config, re-frame the camera for the new size and refresh the statistics. On invalid text or an invalid config, show every error and keep the current arena. For a non-default config, the GLB toggle runs the Exporter with an in-memory sink
    - Wire the panel into the viewer entry from task 13.2
    - _Requirements: 14.2, 14.7, 14.8, 18.5, 18.13_

  - [ ] 13.7 Write tests for the config panel
    - File `test/viewer.config.test.ts`
    - Test `parseConfigInput` on valid JSON, malformed JSON and schema faults (the full error list is returned), and with a headless browser check that selecting `small-40` and `large-100` rebuilds and re-frames the arena, and that an invalid paste leaves the arena unchanged
    - _Requirements: 14.8, 18.13_

- [ ] 14. Public entry point and boundary checks
  - [x] 14.1 Create `src/index.ts`
    - Export the Layout types, Layout_Schema, Footprint_Query, Generator, Asset_Registry, Scene_Builder, the ArenaConfig type, the ArenaConfig schema and the presets, the extension types (`WallShapeStrategy`, `ZoneLayoutStrategy`, `LayoutRule`, the registry factories and `ThemeConfig`), plus the Exporter factory and port types that Requirement 17 needs, and nothing from `src/viewer`
    - Export no collision, damage, visibility or movement function
    - _Requirements: 13.1, 13.2, 16.1, 16.2, 16.4, 18.1, 18.5, 18.15_

  - [ ] 14.2 Write boundary and configuration tests
    - Scan the compiled output of `src/data` for `three` imports and `window` or `document` references, run the module-state lint, and check the entry point exports
    - _Requirements: 13.1, 13.2, 13.5, 13.6, 16.4, 17.24_

- [ ] 15. Final checkpoint - Ensure all tests pass
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster MVP.
- The Layout JSON stays the single source of truth. `arena.glb` is derived and rebuildable.
- If task 2.1 shows the exporter plus normaliser is not byte-stable, task 12.1 uses the documented fallback of building the glTF document directly with `@gltf-transform/core`. The Exporter interface and Properties 16 to 19 do not change.
- Each property test carries the tag `Feature: showdown-arena-environment, Property N: ...`. Properties 21 to 26 cover the ArenaConfig (round trip, invalid config rejection, random sizes and seeds, determinism, scaling, default preset parity). Property 26 runs as an example on one fixed input.
- The ArenaConfig task (3.5) is in wave 2, ahead of the rule chain tasks (5.2 to 5.5, 5.7) and the generator tasks (8.1 to 8.4) that read it. The registries task (8.10) is also in wave 2, because the generator stages and the config schema both need the injected registries.
- Wave check: every leaf task is in exactly one wave, and no two tasks in a wave edit the same file. Task 11.3 moved after 5.5 because the Scene_Builder validates through the Layout_Schema.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1"] },
    { "id": 1, "tasks": ["1.2", "2.1", "3.1", "4.1", "13.1"] },
    { "id": 2, "tasks": ["3.2", "3.3", "3.5", "4.2", "4.4", "5.1", "8.10"] },
    { "id": 3, "tasks": ["3.6", "3.7", "3.8", "4.3", "5.2", "5.3", "5.4", "5.7", "7.1", "9.1", "11.1"] },
    { "id": 4, "tasks": ["3.4", "5.5", "5.8", "7.2", "7.3", "8.1", "9.2", "11.2", "12.2"] },
    { "id": 5, "tasks": ["8.2", "11.3"] },
    { "id": 6, "tasks": ["8.3", "11.8", "12.1"] },
    { "id": 7, "tasks": ["8.4"] },
    { "id": 8, "tasks": ["5.6", "7.4", "8.5", "8.6", "8.7", "8.8", "8.9", "8.11", "8.12", "8.13", "8.14", "11.4", "11.5", "11.6", "11.7", "12.3", "12.4", "12.5", "12.6", "13.2", "13.3", "13.4", "14.1"] },
    { "id": 9, "tasks": ["12.7", "13.5", "13.6", "14.2"] },
    { "id": 10, "tasks": ["12.8", "13.7"] }
  ]
}
```
