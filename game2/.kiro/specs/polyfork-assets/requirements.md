# Requirements Document

## Introduction

This spec brings the expedition's models into `game2` from the Polyfork catalogue (https://polyfork.dev) and places them on the existing island. It covers characters, animals, ruins, camp props, trap parts and items. Game rules refer to assets by logical names (for example `animal.boar`), never by Polyfork ids, so an asset can be swapped without touching the rules.

It builds on `shooter-roam-terrain` (prepare tool, Collision_File, Rapier adapter, credits panel) and on `expedition-core` (Zones and Points_Of_Interest). The game design is in #[[file:game2/docs/game-design.md]].

Facts from the Polyfork MCP server (November 2026):

- Every low-poly model is free. Its GLB is at `https://polyfork.dev/cdn/<id>.glb` and needs no key. The mesh files are CC BY 4.0 with the credit line Polyfork gives, or the Polyfork licence with no credit and no redistribution. The `.mjs` sources and Polyfork's helper modules (`walk.mjs`, `clips.mjs`, `kit.mjs`) are under the Polyfork licence only, with no redistribution.
- Sizes are real metres, Y is up, the front faces +Z and the origin is on the ground (except wall fixtures and ground tiles, which carry `origin_y`). Polyfork says never rescale an asset to fake a fit.
- The models use flat vertex colours with one shared material. Polyfork warns that ACES tone mapping at exposure 1 makes them about a third darker. The client uses `ACESFilmicToneMapping` today.
- Characters on the Characters v2 engine ship `Idle`, `Walk` and `Run` clips inside the GLB and use a Mixamo bone naming. Many props have rigged parts (named groups with a hinge), and many come with convex collider hulls (`<id>-colliders.json`).
- Not in the catalogue: monkey, snake, astrolabe, archaeologist, anything tagged jungle, and a correctly sized firefly.

Out of scope: game rules for any of these objects (each feature spec owns its rules), the water surface (`weather-tide`) and HD editions (Pro only).

## Glossary

- **Polyfork_Asset**: A model in the Polyfork catalogue, identified by its asset id (for example `crocodile-base`).
- **Logical_Asset**: The name the game uses for a model role, for example `role.archaeologist`, `animal.boar`, `ruin.petroglyph`. Each maps to one Polyfork_Asset or to a Proxy.
- **Proxy**: A stand-in drawn by the client (a simple shape with a label colour) for a Logical_Asset that has no Polyfork_Asset yet. It has the real-world size the missing model should have.
- **Asset_Lock**: The versioned file `config/polyfork-assets.json`. It maps each Logical_Asset to a Polyfork_Asset (or a Proxy) and records the GLB's SHA-256, byte length, size in metres, triangle count, clip names, rigged parts, collider file hash and credit line.
- **Asset_Tool**: The build-time script `pnpm assets:polyfork` that downloads, verifies and copies the locked files.
- **Asset_Cache**: The folder `.cache/polyfork/` (git-ignored) where the Asset_Tool keeps downloaded files.
- **Placement_File**: The versioned file `config/expedition/placements.json` that lists what is placed where on the island.
- **Placement**: One entry of the Placement_File: Logical_Asset, Zone, position, rotation, collider kind and an optional binding key.
- **Resolved_Placements**: The Asset_Tool's output with the ground height of every Placement baked in.
- **Collider_Kind**: `none` (visual only), `static` (baked into the prop collision mesh) or `movable` (a kinematic collider whose pose the rules can change, for example a door).
- **Prop_Collision_File**: A second Collision_File (format version 1, same layout as the terrain's) built from the hulls of every `static` Placement.
- **Movable_Collider**: A kinematic collider in the PhysicsWorld, created from an asset's hulls, that can be moved, turned, enabled and disabled.
- **Binding_Key**: The name that links a Placement to a rules entity (for example `tidal-shrine.door`), so a feature module can find its object.
- **Asset_View**: The client component that loads GLBs, builds the scene objects and plays clips.

## Requirements

### Requirement 1: Asset lock

**User Story:** As a developer, I want every model pinned by hash, so that a model that changes on Polyfork cannot silently change the game.

#### Acceptance Criteria

1. THE Asset_Lock SHALL contain `formatVersion` (1) and one entry per Logical_Asset with: the Polyfork asset id or a Proxy description, GLB SHA-256 and byte length, `size_m`, `origin_y`, triangle count, clip names, rigged part names, the collider file SHA-256 (when the asset has one), the licence choice and the credit line.
2. THE Asset_Lock SHALL use the licence choice CC BY 4.0 for every GLB that is shipped, so that the credit lines are shown and the files may be redistributed with the game.
3. THE Asset_Lock SHALL be validated with `zod`. Every Logical_Asset named in a Placement_File or in a module's config SHALL exist in it. Errors SHALL name the Logical_Asset.
4. THE Asset_Lock SHALL record, for each Proxy, the reason (`not-in-catalogue`) and the search terms used, so that the gap can be filled later.
5. WHEN the layout of the Asset_Lock changes, THE change SHALL increase `formatVersion`.

### Requirement 2: Download and verification

**User Story:** As a developer, I want one command that fetches every model and checks it, so that a fresh checkout builds the same game.

#### Acceptance Criteria

1. WHEN `pnpm assets:polyfork` runs, THE Asset_Tool SHALL download every locked GLB and collider file that is not in the Asset_Cache, check each SHA-256 and byte length against the Asset_Lock, and copy the files to `packages/client-web/public/assets/polyfork/`.
2. IF a downloaded file's hash or length differs from the Asset_Lock, THEN THE Asset_Tool SHALL stop with an error that names the Logical_Asset, the expected hash and the received hash, and SHALL NOT copy any file.
3. WHEN `pnpm assets:polyfork --relock <logical name>` runs, THE Asset_Tool SHALL download the current file for that entry, print the old and the new hash and size, and SHALL write the new values only after the developer confirms.
4. THE Asset_Tool SHALL use HTTPS only, a request timeout of 30 seconds, and at most 4 downloads at a time. It SHALL retry a failed download at most twice.
5. WHEN every file is already in the Asset_Cache with the right hash, THE Asset_Tool SHALL work offline.
6. THE Asset_Tool SHALL send an `Authorization: Bearer` header only when the environment variable `POLYFORK_API_KEY` is set. THE key SHALL NOT be written to any file, log or error message. `.env` files SHALL be git-ignored.
7. THE client SHALL load models only from its own `assets/polyfork/` folder and SHALL NOT request any file from `polyfork.dev` at run time.
8. THE `.cache/` folder and `packages/client-web/public/assets/polyfork/` SHALL be git-ignored.

### Requirement 3: Asset selection

**User Story:** As the project owner, I want the island to look like a tropical expedition site, so that it matches the game design.

#### Acceptance Criteria

1. THE Asset_Lock SHALL contain at least the Logical_Assets listed in the design's asset table: four role characters, the companion, the rival explorer, boar, crocodile, parrot, palms and tropical plants, the shipwreck and camp props, ruins and glyph stones for the three clue sites, vault interior pieces, trap parts, the treasure pedestal and the carriable items.
2. EACH role character, the companion and the rival SHALL be a Polyfork character whose GLB includes clips named `Idle`, `Walk` and `Run`. THE Asset_Tool SHALL check the clip names inside the downloaded GLB with `@gltf-transform/core` and SHALL fail when one is missing.
3. THE monkey, the snake and the Astrolabe SHALL be Proxies until a Polyfork_Asset exists. The Astrolabe Proxy SHALL be three nested rings 0.3 m across on a 0.1 m base. The monkey Proxy SHALL be 0.6 m tall and the snake Proxy 1.5 m long.
4. NO asset SHALL be scaled to fit a role it was not built for. WHEN a Logical_Asset needs a different size, THE Asset_Lock SHALL point to a different asset or to a Polyfork variant with a size knob.
5. THE Asset_Lock SHALL record the triangle count of each asset, and THE design's triangle budget SHALL be checked by the Asset_Tool (it prints the total of all Placements and fails above the configured limit).

### Requirement 4: Placement on the island

**User Story:** As a level designer, I want to place models in a data file, so that I can move things without changing code.

#### Acceptance Criteria

1. THE Placement_File SHALL contain `formatVersion` (1) and a list of Placements. Each Placement SHALL give the Logical_Asset, the Zone id, the position (X and Z in centimetres, and Y as `ground` or a number in centimetres), the rotation about Y in whole degrees, the Collider_Kind and an optional Binding_Key.
2. WHEN Y is `ground`, THE Asset_Tool SHALL find the ground height with a downward raycast on the terrain Collision_File and SHALL subtract the asset's `origin_y`. IF the ray hits nothing, THEN THE tool SHALL fail and name the Placement.
3. THE Asset_Tool SHALL write Resolved_Placements with the final Centimetre_Position of every Placement, so that the client and the rules use the same numbers and the client does no raycast for placement.
4. EVERY Placement SHALL lie inside its Zone's polygon, except Placements whose Zone is `island` (scatter such as palms between Zones).
5. Binding_Keys SHALL be unique. A feature module SHALL find its objects only through Binding_Keys.
6. THE Placement_File SHALL support a scatter entry: a Logical_Asset, a polygon, a count and a minimum spacing. THE Asset_Tool SHALL expand it into Placements with the `pure-rand` library and a seed stored in the entry, so that the result is the same on every run.

### Requirement 5: Prop collision

**User Story:** As a player, I want to bump into ruins, wrecks and rocks, so that the placed models feel solid.

#### Acceptance Criteria

1. THE Asset_Tool SHALL build the Prop_Collision_File from the collider hulls of every `static` Placement, transformed by its position and rotation, in Placement order, so that the output is byte-identical on every run.
2. IF a `static` or `movable` Placement's asset has no collider file, THEN THE Asset_Tool SHALL use the asset's bounding box as a single box hull and SHALL print a warning that names it.
3. THE PhysicsWorld SHALL accept the Prop_Collision_File as an extra static mesh in addition to the terrain mesh. THE existing terrain collision SHALL behave exactly as before.
4. THE F4 overlay SHALL draw the prop collision in a second colour.
5. THE Prop_Collision_File SHALL be verified by the existing reader (format version, length and hashes).

### Requirement 6: Movable colliders

**User Story:** As a feature developer, I want doors, ceilings and boulders that move and still block players, so that traps and mechanisms are physical.

#### Acceptance Criteria

1. THE PhysicsWorld port SHALL gain an operation to create a Movable_Collider from a list of convex hulls, and the Movable_Collider SHALL offer `setPose(position, yaw)`, `setEnabled(flag)` and `dispose()`.
2. THE Rapier_Adapter SHALL implement Movable_Colliders as kinematic position-based bodies. Only `physics-rapier` SHALL import Rapier.
3. THE client SHALL update each Movable_Collider's pose from the Match_State before the next Player_Sim step, so that movement uses the same door state as the rules.
4. WHEN a Movable_Collider moves into the player's capsule, THE player SHALL be pushed out or blocked and SHALL NOT end up inside it (Requirement 8.1 of `shooter-roam-terrain` applies to Movable_Colliders too).

### Requirement 7: Drawing the models

**User Story:** As a player, I want the island full of objects without the frame rate dropping, so that the game stays smooth.

#### Acceptance Criteria

1. THE Asset_View SHALL load GLBs with the Three.js GLTF loader and SHALL keep the vertex colours and the one shared material.
2. WHEN a Logical_Asset is placed more than 4 times, THE Asset_View SHALL draw it with instancing.
3. THE client SHALL change its tone mapping so that Polyfork models are not darkened (not ACES at exposure 1). THE task SHALL compare before and after screenshots of the terrain and of a model, and the owner SHALL approve the look.
4. THE F3 panel SHALL show the number of placed objects, the number of draw calls and the drawn triangle count.
5. IF a GLB fails to load, THEN THE Asset_View SHALL draw the asset's Proxy (or a grey box of its `size_m`), SHALL show a HUD warning that names it, and the game SHALL keep running.

### Requirement 8: Character and animal animation

**User Story:** As a player, I want characters and animals to walk and idle, so that the island feels alive.

#### Acceptance Criteria

1. THE Asset_View SHALL play `Idle`, `Walk` and `Run` on characters with the Three.js AnimationMixer, chosen from the character's speed in the Match_State: below 0.2 m/s `Idle`, below 3 m/s `Walk`, otherwise `Run`, with a 0.2 s cross-fade.
2. FOR animals without clips, THE Asset_View SHALL animate their rigged parts (named groups with hinges) with the project's own gait code, driven by speed. THE game SHALL NOT ship Polyfork's `.mjs` helpers, because their licence forbids redistribution.
3. ANIMATION SHALL advance with the render time and SHALL NOT change the Match_State.
4. THE Asset_View SHALL turn a model so that its front (+Z) faces the entity's heading in the Match_State.

### Requirement 9: Credits

**User Story:** As the project owner, I want every model credited, so that the game meets CC BY 4.0.

#### Acceptance Criteria

1. THE Asset_Tool SHALL generate `CREDITS.polyfork.md` and a text file for the credits panel from the Asset_Lock credit lines of every Polyfork_Asset that is placed or used.
2. THE credits panel SHALL show those lines next to the existing terrain and weapon credits.
3. `CREDITS.md` SHALL link the generated file.

### Requirement 10: Verification

**User Story:** As a developer, I want the asset pipeline checked automatically, so that a broken model or a bad placement is caught before play.

#### Acceptance Criteria

1. Tests SHALL show that a changed byte in a cached file makes the Asset_Tool fail with the Logical_Asset's name, and that nothing is copied.
2. Tests SHALL show that two runs give byte-identical Resolved_Placements and Prop_Collision_Files.
3. A test SHALL check that every Placement lies inside its Zone and that every Binding_Key is unique.
4. A headless test on the real files SHALL show that the player cannot walk through a `static` prop (for example the wrecked hull at Shipwreck Cove) and is blocked by a closed Movable_Collider door.
5. A browser check SHALL take one screenshot per Zone and confirm that the models stand on the ground (no floating, no sinking deeper than 0.1 m).
