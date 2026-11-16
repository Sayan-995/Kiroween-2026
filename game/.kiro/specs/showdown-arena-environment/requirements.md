# Requirements Document

## Introduction

This feature delivers a reusable 3D top-down battle royale arena environment. It is the terrain map only. A Brawl Stars Showdown-like game on SyncEngine will use it later. SyncEngine integration, game functions, networking, characters, UI, weapons, animations and gameplay logic are out of scope.

The deliverable is a small TypeScript (strict) package in the pnpm workspace under `game/`. It has three parts:

- A data-driven layout description of every placement (a versioned JSON document with a typed schema).
- A deterministic scene builder that turns the layout into 3D objects.
- A simple preview viewer with a top-down camera.

The layout also exposes footprints so the later game can query collision and hiding areas without reading the 3D scene.

The arena size and the map contents are not hard-coded. A typed, versioned `ArenaConfig` is the single place that defines them: arena width and depth, boundary, ground tiling, centre zone, corridors, counts per category, enabled wall shapes, the asset theme, the triangle budget and the GLB size limit. The default is the `showdown-60` preset, a 60 m by 60 m arena. The presets `small-40` and `large-100` ship with it, and anyone can supply their own config (see Requirement 18).

The package also exports a derived `arena.glb`, a single self-contained binary glTF file built from the Layout, so that the game, Blender and other engines can load the terrain without the Scene_Builder. The Layout JSON stays the single source of truth. The `arena.glb` file is derived from it, can be rebuilt at any time, and is never read back to produce a Layout.

Available assets, inspected in `c:\Users\Sayan\OneDrive\Desktop\Kiroween-2026\assets`:

- Kenney Platformer Kit 4.1 (CC0): GLB, FBX and OBJ formats, one shared texture `Textures/variation-a.png`. Relevant models:
  - Ground and edges: `block-grass`, `block-grass-large`, `block-grass-low`, `block-grass-long`, `block-grass-narrow`, `block-grass-corner`, `block-grass-edge`, `block-grass-overhang-*`, `platform`, `platform-fortified`, `platform-ramp`.
  - Obstacles and cover: `barrel`, `crate`, `crate-strong`, `brick`, `rocks`, `stones`, `fence-*`, `hedge`, `hedge-corner`, `poles`, `sign`.
  - Plants: `tree`, `tree-pine`, `tree-pine-small`, `plant`, `grass`, `flowers`, `flowers-tall`, `mushrooms`.
  - Not relevant: snow variants, characters, traps, coins and other gameplay items.
- Quaternius Stylized Nature MegaKit, free version (CC0): glTF, FBX, FBX (Unity) and OBJ formats, textures in `Textures/`. Relevant models:
  - Bushes and trees: `Bush_Common`, `Bush_Common_Flowers`, `CommonTree_1..5`, `TwistedTree_1..5`, `Pine_1..5`, `DeadTree_1..5`.
  - Small plants and ground cover: `Fern_1`, `Plant_1`, `Plant_7`, `Clover_1..2`, `Flower_3_*`, `Flower_4_*`, `Grass_Common_*`, `Grass_Wispy_*`, `Mushroom_Common`.
  - Rocks and stones: `Rock_Medium_1..3`, `Pebble_Round_1..5`, `Pebble_Square_1..6`, `RockPath_*`.
- Neither pack contains a ready-made stone wall. Stone wall formations are composed from stone-textured modular segments built from the available `brick`, `stones`, `rocks`, `Rock_Medium_*` and `RockPath_*` models, or from simple box meshes that use an available stone-like texture.

Both packs are CC0, so redistribution and commercial use need no attribution. Credit to Kenney and Quaternius is recorded in the package anyway.

## Glossary

- **Arena**: The complete rectangular battle royale environment produced by this feature, with the size given by the ArenaConfig (default 60 metres by 60 metres, a square).
- **ArenaConfig**: The typed, versioned, JSON-serialisable and zod-validated document that defines the arena size, boundary, ground, centre zone, corridors, agent radius, counts or densities per category, enabled wall shapes, Theme, Triangle_Budget and GLB size limit. It is the single place to change the map.
- **Preset**: A named, valid ArenaConfig that ships with the Arena_Package. The presets are `showdown-60` (the default), `small-40` and `large-100`.
- **Theme**: The part of an ArenaConfig that lists the enabled asset ids for each category (ground, boundary, wall segments, bush, tree, rock, plant, barrel, crate). Every id must exist in the Asset_Registry.
- **Half_Extents**: Half of the configured arena width (the X extent) and half of the configured arena depth (the Z extent). The playable area spans X from minus half-width to plus half-width and Z from minus half-depth to plus half-depth.
- **Hard_Bounds**: The fixed lower and upper limits that apply to every ArenaConfig and every Layout, whatever the config says. They keep the map playable (see Requirement 18 criterion 8).
- **Arena_Package**: The TypeScript workspace package under `game/` that contains the layout, schema, builder, asset registry and preview viewer.
- **Layout**: The versioned JSON document that lists every placement in the Arena.
- **Layout_Schema**: The typed definition and validator for the Layout.
- **Placement**: One Layout entry with a kind, an asset id, a position, a yaw rotation, a scale and an optional footprint.
- **Kind**: The category of a Placement. One of `ground`, `boundary`, `wall`, `obstacle`, `bush`, `tree`, `rock`, `plant`, `barrel`, `crate`, `decoration`.
- **Footprint**: A 2D shape on the ground plane (axis-aligned or rotated rectangle, or circle) in metres that describes the area a Placement occupies.
- **Footprint_Query**: The read-only API that returns Footprints from a Layout, filtered by Kind, by region, or by point.
- **Blocking_Footprint**: A Footprint of a Placement that physically blocks movement (wall, obstacle, tree, rock, barrel, crate, boundary).
- **Hiding_Footprint**: A Footprint of a bush Placement that a player can later hide in. A Hiding_Footprint is not blocking.
- **Asset_Registry**: The mapping from asset ids to model files, formats, licenses and material settings.
- **Asset_Loader**: The port that loads a model by asset id. The default adapter uses a maintained Three.js GLTF loader.
- **Scene_Builder**: The component that turns a Layout and an Asset_Loader into a 3D scene graph.
- **Scene_Group**: A named logical group in the scene graph (for example `ground`, `boundary`, `walls`, `bushes`, `trees`, `cover`, `plants`).
- **Preview_Viewer**: The browser page that renders the Arena with a top-down camera.
- **Top_Down_Camera**: A camera looking down at the Arena from above, with a configurable tilt between 0 and 25 degrees from vertical.
- **Seed**: An integer that makes procedural choices (variant selection, small rotation and scale jitter) reproducible.
- **Generator**: The component that produces a Layout from a Seed and an ArenaConfig.
- **Zone**: A named region of the Arena: `center`, `pathway`, `bush_cluster`, `wall_formation`, `spawn_edge`.
- **Triangle_Budget**: The maximum total triangle count allowed for the built Arena scene, taken from the ArenaConfig (default 250,000).
- **Arena_GLB**: The single binary glTF file (`arena.glb`) exported from a Layout, with all textures embedded.
- **Exporter**: The build step that produces the Arena_GLB from a Layout and an Asset_Loader.
- **Metre**: The world unit. One scene unit equals one metre. The ground plane is X and Z, and Y is up.

## Requirements

### Requirement 1: Arena dimensions and coordinate system

**User Story:** As a game developer, I want an arena of known size and a fixed coordinate system, so that I can place players and query positions without guessing units.

#### Acceptance Criteria

1. THE Layout SHALL define the playable ground area as a rectangle of the configured arena width by the configured arena depth (default 60 metres by 60 metres) centred at the origin, with X from minus half-width to plus half-width and Z from minus half-depth to plus half-depth inclusive.
2. THE Layout SHALL use the Metre as its world unit, with the ground plane at Y equal to 0.
3. THE Layout SHALL record its arena width, arena depth, coordinate convention, format version, config id and config hash in a header.
4. IF a Layout header has a format version that the Layout_Schema does not support, THEN THE Layout_Schema SHALL reject the Layout, report a validation error that names the unsupported version, and leave any previously loaded Layout unchanged.
5. IF a Placement has a Footprint that extends beyond the outer edge of the boundary (any Footprint point with X less than minus half-width or greater than plus half-width, or Z less than minus half-depth or greater than plus half-depth), THEN THE Layout_Schema SHALL reject the Layout and report a validation error that names the Placement id.
6. IF a Layout header is missing the arena width, arena depth, coordinate convention, format version, config id or config hash, or the arena width or depth differs from the ArenaConfig used to validate the Layout, THEN THE Layout_Schema SHALL reject the Layout and report a validation error that names the missing or invalid header field.
7. IF a Layout contains more than one Placement that extends beyond the boundary, THEN THE Layout_Schema SHALL report one validation error for each such Placement, each naming its Placement id.

### Requirement 2: Grass terrain

**User Story:** As a player, I want bright green stylized grass ground that is flat, so that the arena looks cheerful and movement later feels predictable.

#### Acceptance Criteria

1. THE Scene_Builder SHALL build a ground surface covering the full configured playable area (default 60 by 60 metres), with every point of the area covered by ground geometry and no ground geometry extending more than 0 metres beyond the area boundary.
2. THE Scene_Builder SHALL build the ground surface as real mesh geometry with at least 2 triangles per ground tile, using a stylized bright green grass material and texture.
3. THE Scene_Builder SHALL place every vertex of the ground surface at Y equal to 0 across the playable area, with a tolerance of 0 metres.
4. WHEN the Layout lists ground tiles, THE Scene_Builder SHALL tile them so that the sum of tile areas equals the arena area (configured width times configured depth, 3600 square metres by default), with no gaps and no overlaps across the playable area, where the tile size comes from the ArenaConfig (default 10 metres) and tiles in the last row and last column may be smaller when the size is not a multiple of the tile size.
5. IF the Layout lists ground tiles that leave a gap, overlap, or extend outside the playable area, THEN THE Scene_Builder SHALL reject the Layout with an error identifying the offending tile and SHALL leave the scene without a partially built ground surface.
6. WHERE the Layout enables ground variation, THE Scene_Builder SHALL vary the grass colour in patches by at most the configured tint range, with the tint range between 0 and 1 inclusive, while keeping every ground vertex at Y equal to 0.
7. IF the Layout enables ground variation with a tint range outside 0 to 1 inclusive, THEN THE Scene_Builder SHALL reject the Layout with an error indicating the invalid tint range.
8. THE Scene_Builder SHALL put all ground meshes in the `ground` Scene_Group and SHALL put no non-ground meshes in that group.

### Requirement 3: Elevated outer boundary

**User Story:** As a player, I want a clearly defined raised border around the arena, so that I can see where the map ends.

#### Acceptance Criteria

1. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL build a continuous boundary ring consisting of exactly four sides (north, south, east, west) that together enclose the configured playable area with no gap, including at the four corners.
2. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL build every boundary mesh with a top surface height equal to the configured boundary height above the ground plane, where the configured height is between 0.5 and 1.5 metres inclusive (default 1 metre).
3. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL build every boundary side with a thickness equal to the configured boundary thickness, which is at least 1 metre (default 2 metres), positioned entirely outside the playable area so that no boundary mesh overlaps the playable area.
4. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL assign the boundary a material whose base colour differs from the grass ground material base colour (for example stone or dirt).
5. WHEN the Layout is built, THE Layout SHALL expose the boundary as exactly four Blocking_Footprints, one per side, such that the union of the footprints covers the full length of each side of the playable area with no gap and no uncovered corner.
6. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL add every boundary mesh to the `boundary` Scene_Group and SHALL add no other mesh to that group.
7. IF the Scene_Builder cannot build any one of the four boundary sides, THEN THE Scene_Builder SHALL fail the scene build with an error identifying the missing side and SHALL NOT return a scene with a partial boundary ring.

### Requirement 4: Stone wall formations and modular obstacles

**User Story:** As a level designer, I want multiple stone wall formations built from modular pieces, so that I can create cover and lanes.

#### Acceptance Criteria

1. THE Layout SHALL contain a number of distinct wall formations that lies within the configured wall formation range (default 10 to 14, never below the Hard_Bounds minimum of 3 and never above the Hard_Bounds maximum of 40 scaled by arena area as defined in Requirement 18 criterion 8), each made of 2 to 30 wall segments.
2. THE Layout SHALL contain wall formations of at least three distinct shapes from the wall shapes enabled in the ArenaConfig (default set: straight line, L-shape, U-shape, cross, and ring with an opening), with at least one formation of each of those three shapes.
3. THE Asset_Registry SHALL define at least three modular wall segment types, and the longest segment type SHALL be at least 2 times the length of the shortest segment type.
4. WHEN the Scene_Builder builds a wall segment, THE Scene_Builder SHALL create it from mesh geometry with at least 8 vertices and assign it a stone material with a texture map.
5. WHEN the Scene_Builder builds a wall formation, THE Scene_Builder SHALL group all segments of that formation under exactly one named parent object inside the `walls` Scene_Group, and the parent name SHALL be unique within the `walls` Scene_Group.
6. THE Layout SHALL give every wall segment a Blocking_Footprint whose width and depth each differ from the segment's mesh bounds by no more than 0.1 metres.
7. WHERE the Layout lists modular obstacles other than walls (for example rock clusters or broken wall pieces), THE Scene_Builder SHALL build each obstacle as a separate object that is not a child of any wall formation parent and has its own Footprint.
8. IF a wall formation in the Layout has fewer than 2 segments or references a segment type not defined in the Asset_Registry, THEN THE Scene_Builder SHALL skip that formation, SHALL report an error identifying the formation and the cause, and SHALL continue building the remaining formations.

### Requirement 5: Bush hiding areas

**User Story:** As a level designer, I want dense green bushes arranged in strategic hiding areas, so that the later game can offer concealment.

#### Acceptance Criteria

1. THE Layout SHALL contain a number of bush clusters that lies within the configured bush cluster range (default exactly 8, never below the Hard_Bounds minimum of 3 and never above the Hard_Bounds maximum of 12 scaled by arena area), each made of at least 5 and at most 15 bush Placements.
2. THE Layout SHALL place each bush cluster in a `bush_cluster` Zone.
3. THE Layout SHALL place the center of each bush cluster within 4 meters of a wall formation or a pathway junction, and SHALL distribute bush clusters so that at least 3 different quadrants of the Arena each contain at least 1 bush cluster.
4. THE Scene_Builder SHALL build every bush Placement from one of the bush models enabled in the Theme (default: the `Bush_Common` model and the `Bush_Common_Flowers` model), and SHALL assign each bush a leaf material whose color is predominantly green (green channel greater than both red and blue channels).
5. THE Layout SHALL give each bush cluster exactly one Hiding_Footprint that covers the union of the ground areas of its bushes, and SHALL mark each Hiding_Footprint as non-blocking so that it adds no collision obstacle to the Footprint_Query or to movement.
6. THE Scene_Builder SHALL group each bush cluster under exactly one named parent object, with a unique name per cluster, inside the `bushes` Scene_Group.
7. WHEN the Footprint_Query receives a ground point, THE Footprint_Query SHALL return true if the point lies inside or on the boundary of at least one Hiding_Footprint, and false otherwise.
8. IF the Footprint_Query receives a ground point with a non-finite coordinate, THEN THE Footprint_Query SHALL reject the query with an error indicating an invalid point and SHALL leave all Hiding_Footprints unchanged.
9. IF a bush cluster fails any of criteria 1 to 3 or 5 during Layout validation, THEN THE Layout SHALL report a validation error that names the failing cluster and the violated criterion, and SHALL NOT be accepted as valid.

### Requirement 6: Trees, rocks and small plants

**User Story:** As a player, I want low-poly trees, rocks and small plants, so that the arena feels like a lively outdoor place.

#### Acceptance Criteria

1. THE Layout SHALL contain a number of tree Placements within the configured tree range (default exactly 24, Hard_Bounds minimum 10, Hard_Bounds maximum 200 scaled by arena area) that use at least three different tree models enabled in the Theme (default models from `CommonTree_*`, `TwistedTree_*`, `Pine_*` and Kenney `tree*`).
2. THE Layout SHALL contain a number of rock Placements within the configured rock range (default exactly 14, Hard_Bounds minimum 2, Hard_Bounds maximum 150 scaled by arena area) that use at least two different rock models enabled in the Theme.
3. THE Layout SHALL contain a number of small plant Placements (flowers, clover, ferns, grass tufts, mushrooms) within the configured plant range (default exactly 80, Hard_Bounds minimum 4, Hard_Bounds maximum 500 scaled by arena area) that use at least four different models enabled in the Theme.
4. THE Layout SHALL give each tree trunk and each rock exactly one Blocking_Footprint, and SHALL give each small plant no Footprint.
5. WHEN the Scene_Builder builds the scene, THE Scene_Builder SHALL put every tree Placement in the `trees` Scene_Group, every rock Placement in the `cover` Scene_Group, and every small plant Placement in the `plants` Scene_Group, with no Placement in more than one of these Scene_Groups.
6. WHEN the Scene_Builder places trees, THE Scene_Builder SHALL place at least 6 trees in the outer ring and at least 4 trees between wall formations, and SHALL place 0 trees inside the `center` Zone.
7. IF a tree, rock or small plant Placement references a model that is missing from the asset set, THEN THE Scene_Builder SHALL skip that Placement, SHALL report an error identifying the missing model, and SHALL continue building the remaining Placements.
8. IF a tree or rock Blocking_Footprint overlaps another Blocking_Footprint in the Layout, THEN THE Layout SHALL be rejected as invalid, with an error identifying both overlapping Placements.

### Requirement 7: Barrels and crates

**User Story:** As a level designer, I want wooden barrels and crates as cover, so that players have breakable-looking low cover in open spaces.

#### Acceptance Criteria

1. THE Layout SHALL contain a number of barrel Placements within the configured barrel range (default exactly 12, Hard_Bounds minimum 2) that use the barrel models enabled in the Theme (default: the Kenney `barrel` model).
2. THE Layout SHALL contain a number of crate Placements within the configured crate range (default exactly 12, Hard_Bounds minimum 2) that use the crate models enabled in the Theme (default: the Kenney `crate` and `crate-strong` models), with at least 1 Placement of each enabled crate model.
3. THE Layout SHALL contain at least the configured number of groups of barrels or crates (default 4, Hard_Bounds minimum 2), where a group is 2 or more barrel or crate Placements whose centers are within 2 metres of at least one other Placement in the same group.
4. THE Layout SHALL give every barrel and crate Placement a Blocking_Footprint.
5. THE Scene_Builder SHALL put every barrel and crate Placement in the `cover` Scene_Group.
6. IF a barrel or crate Placement references a model other than the barrel and crate models enabled in the Theme (default `barrel`, `crate` or `crate-strong`), or a model that is missing from the asset set, THEN THE Layout SHALL be rejected as invalid, with an error identifying the offending Placement, and no Scene_Group SHALL be built from it.

### Requirement 8: Open centre and interconnected pathways

**User Story:** As a level designer, I want an open central combat area and pathways that connect the map, so that fights and movement flow well.

#### Acceptance Criteria

1. THE Layout SHALL define a `center` Zone as a circle centred on the origin with the configured centre radius, which is at least 8 metres (default: 15 percent of the shorter arena side, rounded down to a whole millimetre and raised to 8 metres if smaller, which gives 9 metres for 60 by 60 metres).
2. THE Layout SHALL contain no Blocking_Footprint that overlaps the `center` Zone, other than at most 4 low cover items (barrels or crates), each with a Blocking_Footprint of at most 1.5 metres in any horizontal dimension.
3. THE Layout SHALL define at least 4 pathways, and each pathway SHALL connect the `center` Zone to a different side of the Arena (north, south, east and west), so that every side is reached by at least one pathway.
4. THE Layout SHALL define at least 2 cross-links, and at least 4 cross-links for each configured cross-link ring when the default zone layout is used, where each cross-link joins two different pathways outside the `center` Zone, so that the pathways form a single connected network.
5. THE Layout SHALL keep every pathway and every cross-link at least 2 metres wide at every point, measured as the shortest distance between the Blocking_Footprints that bound it, and the Generator SHALL reserve the configured corridor width (default 4 metres, at least 2 metres) for each of them.
6. FOR ALL pairs of ground points that lie outside every Blocking_Footprint and are on pathways, on cross-links or in the `center` Zone, THE Layout SHALL provide a route between the two points that avoids every Blocking_Footprint (connectivity property).
7. IF a Layout change leaves any open ground region unreachable from the `center` Zone, THEN THE Layout_Schema validator SHALL reject the Layout change, retain the previous valid Layout, and report an error that lists each unreachable region by its bounding coordinates.
8. IF a Layout has fewer than 4 pathways, fewer than 2 cross-links, a `center` Zone radius that differs from the configured radius or is under 8 metres, more than 4 cover items in the `center` Zone, or any pathway or cross-link narrower than 2 metres at any point, THEN THE Layout_Schema validator SHALL reject the Layout and report an error that names the violated rule and the offending element.

### Requirement 9: Aesthetic and materials

**User Story:** As a player, I want a colourful, polished cartoon-like low-poly look, so that the arena looks appealing from above.

#### Acceptance Criteria

1. WHEN the Scene_Builder builds a mesh, THE Scene_Builder SHALL assign exactly one material to that mesh, so that 100% of meshes in the built scene have a non-null material.
2. WHERE a model has a texture file in the Kenney or Quaternius packs, THE Scene_Builder SHALL apply that shipped texture to the model's material.
3. THE Scene_Builder SHALL use only flat or soft stylized shading, and SHALL NOT use any map other than the base colour texture and the shipped normal maps (no roughness, metalness, displacement, ambient occlusion or environment maps).
4. THE Asset_Registry SHALL map each asset id to its material settings, including the colour space of each texture (sRGB for colour textures, linear for normal maps).
5. WHEN the Preview_Viewer renders the arena, THE Preview_Viewer SHALL use a sky or background colour with HSL lightness of at least 70%, and exactly one directional light that casts shadows with a shadow-map softness (blur radius) greater than 0.
6. IF a model's required texture file is missing, THEN THE Asset_Loader SHALL fail loading that asset, report one error that contains both the asset id and the missing file name, and leave all other already-loaded assets unchanged.
7. IF an asset id has no entry in the Asset_Registry, THEN THE Scene_Builder SHALL report an error that contains the asset id and SHALL NOT add that asset to the scene.
8. THE Arena_Package SHALL contain 0 assets from the Kenney snow variants, characters, coins, traps or other gameplay items.

### Requirement 10: Geometry and performance budget

**User Story:** As a developer, I want the arena to stay light, so that it runs smoothly on modest devices.

#### Acceptance Criteria

1. WHEN the Scene_Builder builds a scene, THE Scene_Builder SHALL produce a scene whose total triangle count, summed over every mesh instance (each instance counted separately), is at most the configured Triangle_Budget (default 250,000).
2. WHEN the Scene_Builder builds a scene, THE Scene_Builder SHALL represent each wall, bush, tree, rock, barrel, crate and boundary element as a mesh with at least 1 triangle of 3D geometry, and SHALL NOT represent any of them as a flat sprite, billboard or 2D plane substitute.
3. WHERE a model appears more than once in a scene, THE Scene_Builder SHALL reuse one geometry object and one material object for all instances of that model, so that the number of distinct geometry objects and distinct material objects created for that model is exactly 1.
4. WHEN the Scene_Builder finishes building a scene, THE Scene_Builder SHALL expose the triangle count, the mesh count and the draw call estimate of the built scene as non-negative integers.
5. IF the total triangle count exceeds the Triangle_Budget, THEN THE Scene_Builder SHALL report an error that lists the three Kinds with the highest triangle counts, each with its triangle count, ordered from highest to lowest, and SHALL NOT return a built scene.
6. IF fewer than three Kinds are present in a scene whose triangle count exceeds the Triangle_Budget, THEN THE Scene_Builder SHALL list every Kind present in the error, ordered from highest to lowest triangle count.
7. IF two Kinds have equal triangle counts at the ranking cut-off, THEN THE Scene_Builder SHALL break the tie by ascending Kind name so that the reported list is identical across runs.

### Requirement 11: Data-driven layout and footprint queries

**User Story:** As a game developer, I want the layout as data with footprint queries, so that the game can do collision and hiding later without scanning 3D meshes.

#### Acceptance Criteria

1. THE Arena_Package SHALL provide the Layout as a JSON document that conforms to the Layout_Schema.
2. THE Layout_Schema SHALL define each Placement with a unique id (1 to 64 characters), a Kind, an asset id (1 to 128 characters), a position (x, y, z as finite decimal numbers), a yaw rotation (a finite number of degrees in the range 0 inclusive to 360 exclusive), a scale (a finite number greater than 0 and at most 100), an optional group name (1 to 64 characters) and an optional Footprint.
3. IF a Placement asset id does not exist in the Asset_Registry, THEN THE Layout_Schema SHALL reject the Layout and report a validation error that names the Placement id and the field path of the asset id.
4. WHEN a Layout is parsed, THE Layout_Schema SHALL return a typed Layout if every Placement is valid, and otherwise SHALL return the full list of validation errors, each with the Placement id and the field path, and SHALL return no partial Layout.
5. IF two Placements in a Layout share the same id, THEN THE Layout_Schema SHALL reject the Layout and report a validation error that names the duplicated id and the field path of each duplicate.
6. WHEN the Layout printer is given a valid Layout, THE Layout printer SHALL write JSON with object keys in a fixed order and Placements sorted ascending by id, so that two equivalent Layouts print to byte-identical output.
7. FOR ALL valid Layouts, parsing then printing then parsing SHALL produce a Layout deeply equal to the first parsed Layout (round-trip property).
8. WHEN a Footprint_Query is called with a Kind, a Zone, an axis-aligned region (min and max corners, min not greater than max on each axis) or a point, THE Footprint_Query SHALL return exactly the Footprints of Placements that match that filter, where a region matches a Footprint that overlaps or touches it and a point matches a Footprint that contains it or has it on its boundary.
9. IF a Footprint_Query receives a Kind or Zone that is not defined, or a region whose min exceeds its max on any axis, THEN THE Footprint_Query SHALL return an error identifying the invalid argument and SHALL return no Footprints.
10. WHEN a Footprint_Query matches no Footprints, THE Footprint_Query SHALL return an empty list.
11. THE Footprint_Query SHALL return Footprints ordered ascending by Placement id, and SHALL return the same order for the same Layout on every call.
12. THE Footprint_Query SHALL compute its results from the Layout data alone, without reading the Scene_Builder output or any Three.js object.
13. THE Footprint_Query SHALL use no wall-clock time, unseeded randomness, floating-point-dependent ordering, network access or file access.

### Requirement 12: Deterministic generation

**User Story:** As a developer, I want the layout to be reproducible from a seed, so that the same map can be rebuilt and reviewed.

#### Acceptance Criteria

1. WHEN the Generator receives the same Seed and the same ArenaConfig in two separate runs, THE Generator SHALL produce canonical Layout JSON whose bytes are identical across both runs, including across separate processes and across supported operating systems.
2. THE Generator SHALL derive every random choice from a seeded pseudo-random generator supplied by a maintained library with an exact pinned version, and SHALL use no wall-clock time, unseeded randomness or floating-point-dependent ordering.
3. WHEN a Seed other than the default is supplied, THE Generator SHALL produce a Layout that satisfies every count, Zone and connectivity requirement in Requirements 4 through 8 for the ArenaConfig used, verified across at least 100 distinct Seeds for the default preset and across at least 100 distinct combinations of valid arena size (including non-square sizes) and Seed.
4. WHERE a hand-authored Layout is supplied, THE Scene_Builder SHALL build it without calling the Generator.
5. THE Arena_Package SHALL ship exactly one default hand-checked Layout, generated from a documented default Seed and the `showdown-60` Preset, and a check that regenerating from that Seed and that Preset yields bytes identical to the shipped Layout.
6. THE Generator SHALL produce a Layout in which no two Blocking_Footprints overlap, other than intended contact between segments of the same wall formation or stack.
7. IF the supplied Seed or ArenaConfig is invalid, or the Generator cannot satisfy Requirements 4 through 8 for it, THEN THE Generator SHALL return an error identifying the cause, SHALL produce no Layout output, and SHALL leave any previously produced Layout unchanged.

### Requirement 13: Reusable module and dependency injection

**User Story:** As a developer, I want the arena as a clean module with injected dependencies, so that the game can reuse it in any environment.

#### Acceptance Criteria

1. THE Arena_Package SHALL export the Layout types, Layout_Schema, Footprint_Query, Generator, Asset_Registry, Scene_Builder, the ArenaConfig type, the ArenaConfig schema and the Presets from a single public entry point, together with the extension types that Requirement 18 criterion 15 needs, and SHALL export no other symbol from that entry point.
2. THE Arena_Package SHALL separate the data modules (Layout, Footprint_Query, Generator) from the rendering modules (Scene_Builder, Preview_Viewer), so that the compiled output of the data modules contains 0 imports of Three.js and 0 references to DOM globals (`window`, `document`).
3. THE Scene_Builder SHALL receive the Layout and the Asset_Loader as constructor or function arguments, and SHALL read no Layout or Asset_Loader from module scope, global scope or the file system.
4. IF the Layout or the Asset_Loader argument is missing or null, THEN THE Scene_Builder SHALL reject the call with an error indicating which argument is missing, and SHALL create 0 scene objects.
5. THE Arena_Package SHALL hold no module-level mutable state, so that building two Arenas from different Layouts in the same process yields 2 scenes whose contents match the results of building each Layout alone.
6. THE Arena_Package SHALL use TypeScript in strict mode and a pnpm workspace layout under `game/`, and SHALL compile with 0 type errors.
7. THE Arena_Package SHALL use audited libraries with exact pinned versions (no range operators such as `^` or `~`) for GLTF loading, GLB export, 3D rendering and pseudo-random numbers, and SHALL contain no hand-written model loader, glTF or GLB writer, image decoder or random number algorithm.
8. THE Arena_Package SHALL declare 0 dependencies on any SyncEngine package, and SHALL contain no game logic (no scoring, turn, health, input or networking rules).

### Requirement 14: Preview viewer

**User Story:** As a developer, I want a simple top-down viewer, so that I can check the arena visually.

#### Acceptance Criteria

1. WHEN the Preview_Viewer starts, THE Preview_Viewer SHALL load the default Layout, build the Arena with the Scene_Builder and render the first frame with the Top_Down_Camera within 5 seconds.
2. THE Preview_Viewer SHALL frame the whole configured Arena (default 60 by 60 metres), including the boundary, in the initial view, with no part of the Arena or boundary outside the viewport.
3. WHEN the user supplies a Seed through the viewer controls, THE Preview_Viewer SHALL generate the Layout for that Seed, replace the rendered Arena with the Arena built from it, and show the same result every time the same Seed is supplied.
4. IF the user supplies a Seed that is empty or is not a valid Seed value, THEN THE Preview_Viewer SHALL show an error message indicating the Seed is invalid and keep the currently rendered Arena unchanged.
5. WHERE the debug overlay is enabled, THE Preview_Viewer SHALL draw Blocking_Footprints, Hiding_Footprints and Zones as outlines, using one distinct colour for each of the three kinds.
6. WHEN the debug overlay is disabled, THE Preview_Viewer SHALL remove all footprint and Zone outlines from the view.
7. THE Preview_Viewer SHALL display the triangle count, mesh count and draw call estimate of the rendered Arena as whole numbers and update them within 1 second after the Arena is rebuilt.
8. WHILE the user drags or scrolls in the viewer, THE Preview_Viewer SHALL pan and zoom the Top_Down_Camera, limiting zoom so the visible area is between 10 metres across and the larger of 80 metres and the initial framing size of the configured Arena, and limiting pan so that the Arena always remains at least partly in view.
9. IF an asset fails to load, THEN THE Preview_Viewer SHALL show an error message that names the asset id, continue to render the remaining assets, and keep the viewer responsive to pan, zoom and Seed input.

### Requirement 15: Asset licensing and organisation

**User Story:** As a maintainer, I want asset sources and licences recorded, so that the project stays compliant and the assets are easy to find.

#### Acceptance Criteria

1. THE Asset_Registry SHALL record, for each asset id, exactly one entry containing a non-empty source pack name, a non-empty source file path, a file format (one of glTF, GLB, FBX, OBJ, PNG) and a licence identifier, and SHALL contain no two entries with the same asset id.
2. THE Arena_Package SHALL include a credits file that names "Kenney Platformer Kit 4.1" and "Quaternius Stylized Nature MegaKit (free version)" and states the CC0 1.0 licence for each.
3. WHERE a source pack provides the same model in more than one format, THE Asset_Registry SHALL reference the glTF or GLB file and SHALL NOT reference the FBX or OBJ file for that model.
4. WHERE a runtime asset is copied into the Arena_Package, THE Arena_Package SHALL copy only the files that the Asset_Registry references, and SHALL copy zero unreferenced files.
5. IF the Asset_Registry references a file that does not exist, THEN THE Arena_Package validation SHALL report one error per missing file that names the asset id and the missing path, SHALL finish checking all entries before returning, and SHALL report the validation as failed.
6. IF an Asset_Registry entry has a missing or empty source pack, source file path, file format or licence, THEN THE Arena_Package validation SHALL report an error that names the asset id and the missing field, and SHALL report the validation as failed.
7. IF the credits file is missing, or does not name both source packs or does not state the CC0 1.0 licence for each, THEN THE Arena_Package validation SHALL report an error that names the missing credit, and SHALL report the validation as failed.

### Requirement 16: Scope exclusions

**User Story:** As a project owner, I want a clear scope boundary, so that this feature stays small and does not pull in game concerns.

#### Acceptance Criteria

1. THE Arena_Package SHALL contain no source files, exports or declared dependencies for SyncEngine integration, networking, characters, UI beyond the Preview_Viewer, weapons, animations or gameplay logic.
2. THE Footprint_Query SHALL return geometry data only, and SHALL perform none of collision resolution, damage calculation, visibility determination or movement computation.
3. WHEN Footprint_Query is called twice with identical arguments against an unchanged Arena_Package, THE Footprint_Query SHALL return deeply equal results and SHALL leave all Arena_Package data unmodified.
4. IF a caller requests collision resolution, damage, visibility or movement from the Arena_Package, THEN THE Arena_Package SHALL expose no function or export that fulfils the request, so that the caller receives a compile-time error in TypeScript strict mode.

### Requirement 17: GLB export of the arena

**User Story:** As a game developer, I want the arena exported as one GLB file, so that the game, Blender and other engines can load the terrain without our scene builder.

#### Acceptance Criteria

1. THE Exporter SHALL build the Arena_GLB from a Layout and an Asset_Loader that are both passed as arguments, and SHALL read no Layout or Asset_Loader from module scope, global scope or the file system.
2. THE Exporter SHALL write the Arena_GLB using an audited glTF export library with an exact pinned version (no range operators such as `^` or `~`), and SHALL contain no hand-written glTF or GLB writer.
3. THE Exporter SHALL treat the Layout as the only input that defines Placements, and SHALL read no GLB file to produce a Layout.
4. WHEN the Exporter runs twice with the same Layout, the same Asset_Loader assets and the same exporter config, THE Exporter SHALL produce Arena_GLB files whose bytes are identical, using no wall-clock time, timestamps or unseeded randomness.
5. THE Exporter SHALL create the Arena_GLB node hierarchy with the root nodes `ground`, `boundary`, `walls`, `bushes`, `trees`, `cover` and `plants`, with one child node per wall formation under `walls/<formation>` and one child node per bush cluster under `bushes/<cluster>`, matching the names of the Scene_Groups built by the Scene_Builder.
6. THE Exporter SHALL write the Placement id and the Kind of every Placement-derived node into the glTF extras of that node.
7. THE Exporter SHALL embed every texture inside the Arena_GLB, so that the Arena_GLB is one self-contained file with no external file reference.
8. THE Exporter SHALL assign materials that use only a base colour and an optional normal map, consistent with Requirement 9.
9. WHERE the Exporter merges or instances static meshes that share one material, THE Exporter SHALL keep the mapping from every Placement id to its geometry recoverable through glTF extras.
10. WHEN the Exporter finishes, THE Exporter SHALL report the triangle count, mesh count, node count, material count and file size in bytes as non-negative integers, and the reported triangle count SHALL equal the triangle count of the scene built by the Scene_Builder from the same Layout.
11. IF the triangle count of the Arena_GLB exceeds the Triangle_Budget, THEN THE Exporter SHALL fail with the error defined in Requirement 10 criteria 5 to 7 and SHALL write no file.
12. THE Exporter SHALL accept a file size limit in bytes as a config value that defaults to the ArenaConfig GLB size limit, which is 40 megabytes (41,943,040 bytes) by default.
13. IF the Arena_GLB size exceeds the file size limit, THEN THE Exporter SHALL fail with an error that names the limit, the actual size and the three largest contributors by asset id and byte size, ordered from highest to lowest with ties broken by ascending asset id, and SHALL write no file.
14. WHEN the Arena_GLB is loaded with the GLTF adapter of the Asset_Loader, THE loaded scene SHALL have the same triangle count, the same set of Placement ids and the same Scene_Group names as the scene built by the Scene_Builder from the same Layout.
15. WHEN the Arena_GLB is loaded, THE loaded ground surface SHALL have every vertex at Y equal to 0, and every vertex of the loaded scene SHALL have X and Z within the playable area plus the boundary thickness.
16. IF an asset is missing from the Asset_Loader, THEN THE Exporter SHALL fail with an error that names the asset id and SHALL write no file.
17. IF a texture file is missing, THEN THE Exporter SHALL fail with an error that names the asset id and the missing file name, and SHALL write no file.
18. WHEN the Exporter writes the Arena_GLB, THE Exporter SHALL write to a temporary file in the target directory and rename it to the target path only after the write succeeds, so that a failed export leaves no partial file and leaves any existing Arena_GLB unchanged.
19. IF the Layout is invalid according to the Layout_Schema, THEN THE Exporter SHALL reject the Layout with the Layout_Schema errors before any asset is loaded and SHALL write no file.
20. WHERE the Preview_Viewer export source toggle is set to the Arena_GLB, THE Preview_Viewer SHALL load and render the Arena_GLB instead of the scene built by the Scene_Builder, and SHALL display the triangle count, mesh count and draw call estimate as defined in Requirement 14 criterion 7.
21. IF the Preview_Viewer cannot load the Arena_GLB, THEN THE Preview_Viewer SHALL show an error message that names the file and keep the currently rendered Arena unchanged.
22. THE Exporter SHALL write no Footprint into the Arena_GLB, and THE Arena_Package SHALL keep all Footprints in the Layout JSON only.
23. THE Arena_Package SHALL ship `arena.glb` in the same directory as the default Layout JSON, and a check SHALL confirm that regenerating the Arena_GLB from the default Layout yields bytes identical to the shipped file.
24. THE Exporter SHALL belong to the rendering modules, so that the compiled output of the data modules (Layout, Footprint_Query, Generator) contains 0 imports of Three.js and 0 references to DOM globals.
25. THE Exporter SHALL hold no module-level mutable state, so that exporting two Layouts in the same process yields 2 Arena_GLB files whose bytes match the results of exporting each Layout alone.

### Requirement 18: Configurable arena size and map configuration

**User Story:** As a level designer, I want to change the arena size and the map contents through one config, so that I can build smaller, larger or differently themed arenas without changing code.

#### Acceptance Criteria

1. THE Arena_Package SHALL define the ArenaConfig as a typed, versioned (`configVersion`), JSON-serialisable document validated by a zod schema, and SHALL take the arena size, boundary height and thickness, ground tile size and tint range, centre zone radius, corridor width, cross-link layout, agent radius used for reachability, the count or density of each category (wall formations, bush clusters, trees, rocks, plants, barrels, crates), the enabled wall shapes, the Theme, the Triangle_Budget and the GLB size limit from the ArenaConfig and from no other source.
2. THE ArenaConfig schema SHALL accept an arena width and an arena depth that are each between 30 metres and 200 metres inclusive, given as decimals with at most 3 fractional digits, and SHALL accept different values for width and depth (non-square arenas).
3. WHEN an ArenaConfig is validated, THE ArenaConfig schema SHALL return either the typed ArenaConfig or the complete list of errors, each error with a named code, the JSON field path and a message, and SHALL NOT stop at the first error.
4. IF an ArenaConfig is invalid, THEN THE Generator, THE Scene_Builder and THE Exporter SHALL reject it with the complete error list, SHALL generate, build or write nothing, and SHALL leave any previously produced Layout, scene or file unchanged.
5. THE Arena_Package SHALL ship the Presets `showdown-60` (60 metres by 60 metres, the default and the same behaviour as before this requirement), `small-40` (40 metres by 40 metres) and `large-100` (100 metres by 100 metres), each of which passes the ArenaConfig schema, and SHALL use `showdown-60` when the caller supplies no ArenaConfig.
6. WHERE the ArenaConfig sets the centre radius, the corridor width or the cross-link rings to `auto`, THE Arena_Package SHALL derive the centre radius as 15 percent of the shorter arena side rounded down to a whole millimetre and raised to 8 metres if smaller, SHALL derive the corridor width as 4 metres, and SHALL derive the number of cross-link rings as the shorter arena side divided by 60 metres rounded to the nearest integer with a minimum of 1, so that the number of corridors equals 4 pathways plus 4 cross-links per ring.
7. THE ArenaConfig SHALL define the ground tile count as the arena width divided by the tile size rounded up, times the arena depth divided by the tile size rounded up, with a tile size between 5 and 20 metres (default 10 metres), and WHERE a category count is given as a density per 100 square metres, THE Arena_Package SHALL resolve it to the count equal to the density times the arena area divided by 100, rounded down, then raised to the Hard_Bounds minimum and lowered to the Hard_Bounds maximum for that category, so that item counts grow with the arena area.
8. THE ArenaConfig schema and the Layout_Schema SHALL both enforce these Hard_Bounds: at least 3 wall formations, 3 bush clusters, 10 trees, 2 rocks, 4 plants, 2 barrels, 2 crates, 2 barrel and crate groups and 3 enabled wall shapes; a centre radius of at least 8 metres and at most 30 percent of the shorter arena side; a corridor width of at least 2 metres; an agent radius between 0.25 and 1 metre; at least 4 pathways; and, for each category that has an upper limit in Requirements 4 through 6, that limit multiplied by the arena area divided by 3600 square metres and rounded up.
9. THE ArenaConfig schema SHALL accept in the Theme only asset ids that exist in the Asset_Registry and whose allowed Kinds include the category they are listed under, SHALL require at least 3 wall segment types with the longest at least 2 times the length of the shortest, at least 3 tree models, 2 rock models, 4 plant models, 1 bush model, 1 barrel model and 1 crate model, and SHALL report each unknown or misplaced asset id with its JSON field path.
10. WHEN the Generator produces a Layout, THE Generator SHALL write the arena width, the arena depth, the ArenaConfig id and the ArenaConfig hash into the Layout header, where the hash is the SHA-256 digest, as lowercase hexadecimal text, of the canonical ArenaConfig JSON (fixed key order, metres as decimals with at most 3 fractional digits).
11. WHEN the Generator receives the same ArenaConfig and the same Seed in two separate runs, THE Generator SHALL produce Layouts whose canonical JSON bytes are identical, including across separate processes and across supported operating systems.
12. WHEN the Layout_Schema validates a Layout together with the ArenaConfig that produced it, THE Layout_Schema SHALL check the header size, config id and config hash, every count against the configured range, the centre radius, the corridor width, the tile size, the Theme assets, the Triangle_Budget and the Hard_Bounds, and SHALL report a named error for each violated rule, including a `config-hash-mismatch` error when the hash differs; WHERE no ArenaConfig is supplied, THE Layout_Schema SHALL look the header config hash up among the injected Presets and, if none matches, SHALL check the Hard_Bounds only.
13. THE Preview_Viewer SHALL let the user pick a Preset or paste ArenaConfig JSON, WHEN the user applies a valid ArenaConfig THE Preview_Viewer SHALL generate the Layout for the current Seed, re-frame the camera for the new size and update the statistics, and IF the pasted text is not valid JSON or fails the ArenaConfig schema THEN THE Preview_Viewer SHALL show the complete error list and keep the currently rendered Arena unchanged.
14. THE Exporter and THE Footprint_Query SHALL work for every valid ArenaConfig, so that the GLB node bounds, the triangle count and the size limit follow the configured size, Footprint_Query results equal a brute-force scan of the Layout footprints for every arena size from 30 metres to 200 metres, and rule code uses integer millimetres whose intermediate values stay at or below the largest safe integer for arenas up to 200 metres by 200 metres.
15. THE Generator factory SHALL accept injected wall shape strategies, an injected zone layout strategy and additional or replacement Layout rules as arguments (no global registration), SHALL accept in the ArenaConfig only wall shape ids and a zone layout id that exist in the injected registries, and SHALL report each unknown id as a config error with its JSON field path.
16. WHEN the Generator runs with the `showdown-60` Preset and the documented default Seed, THE Generator SHALL produce a Layout whose bytes are identical to the shipped default Layout, and the Arena_GLB exported from it SHALL be byte-identical to the shipped `arena.glb`.
