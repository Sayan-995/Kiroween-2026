# Design Document: Polyfork Assets

## Overview

A build-time tool pins Polyfork models by hash, downloads them once, places them on the existing terrain from a data file, and bakes their static collision. At run time the client loads everything from its own folder, draws repeated models with instancing, and animates characters and animals. Rules modules refer to Logical_Assets and Binding_Keys only.

```
config/polyfork-assets.json ──┐
config/expedition/placements.json ──┐
config/expedition/zones.json ───────┤
terrain.collision.{json,bin} ───────┤
                                    ▼
                    pnpm assets:polyfork (packages/polyfork-assets/scripts/prepare.ts)
                      download → .cache/polyfork  (hash check)
                      copy     → client-web/public/assets/polyfork/<id>.glb
                      resolve  → placements.resolved.json   (ground Y baked in)
                      bake     → props.collision.{json,bin} (Collision_File v1)
                      credits  → CREDITS.polyfork.md, public/assets/polyfork/credits.txt
                                    ▼
                    client-web: Asset_View (GLTFLoader, InstancedMesh, AnimationMixer, gait)
                                PhysicsWorld: terrain mesh + props mesh + Movable_Colliders
```

## Architecture

### Packages

```
packages/polyfork-assets/          NEW, depends on contracts, zod, @noble/hashes, @gltf-transform/core, pure-rand
  src/asset-lock.ts        zod schema for the Asset_Lock, lookup by Logical_Asset
  src/placements.ts        zod schema for the Placement_File and Resolved_Placements, scatter expansion
  src/hulls.ts             reads <id>-colliders.json, transforms hulls, box fallback
  src/index.ts             browser-safe exports (schemas, types, lookups)
  scripts/prepare.ts       the Asset_Tool (Node only)
packages/contracts/src/
  assets.ts                LogicalAssetName, ResolvedPlacement, ColliderKind, ProxyShape
  physics.ts               + addStaticMesh(mesh), createMovableCollider(hulls) and MovableCollider
packages/physics-rapier/src/
  rapier-world.ts          + extra trimesh colliders, kinematic bodies with convex hull colliders
packages/client-web/src/assets/
  asset-view.ts            loads GLBs, builds instances, hands out handles per Binding_Key
  proxies.ts               Proxy shapes (capsule, rings, box) with label colours
  character-animator.ts    AnimationMixer, Idle/Walk/Run by speed, cross-fade
  gait-animator.ts         rotates rigged parts of animals by speed (own code)
  movable-sync.ts          copies rule-state poses to Movable_Colliders before each Player_Sim step
```

The terrain `prepare.ts` in `terrain-assets` stays as is. The root `assets:prepare` script runs it first and then `assets:polyfork`.

### Design patterns

Registry (Logical_Asset to asset), Builder (Resolved_Placements from Placement_File and scatter), Adapter (Rapier kinematic bodies behind MovableCollider), Repository (Asset_Cache), Strategy (character clips versus rigged-part gait versus Proxy drawing), Factory (`createAssetView`).

## Components and Interfaces

### Asset_Lock entry

```json
{
  "logical": "animal.crocodile",
  "source": { "kind": "polyfork", "id": "crocodile-base",
              "glb": { "sha256": "…", "bytes": 123456 },
              "colliders": { "sha256": "…", "bytes": 2345 } },
  "size_m": [0.95, 0.62, 3.46], "origin_y": 0, "triangles": 3670,
  "clips": [], "rig": ["Jaw", "Tail1", "…"], "license": "CC-BY-4.0",
  "credit": "Crocodile by Polyfork (https://polyfork.dev/asset/crocodile-base), CC BY 4.0"
}
```

Proxy entry: `"source": { "kind": "proxy", "shape": "capsule", "size_m": [0.4, 0.6, 0.4], "colour": "#7a5230", "reason": "not-in-catalogue", "searched": ["monkey"] }`.

The first lock is written from the asset survey below. The tool fills in hashes and byte lengths on the first `--relock` run, and that run needs the developer to confirm.

### Asset selection

All ids come from the Polyfork MCP server, November 2026. Triangle counts and sizes are as listed by the catalogue.

| Logical_Asset | Polyfork id | Notes |
|---|---|---|
| `role.archaeologist` | `hiker-visitor-d10aa5` | Wide-brim hat, field clothes. Clips Idle, Walk, Run confirmed. 4,563 tris |
| `role.professor` | `professor-14dc4d` | 1.68 m. Clips checked by the tool |
| `role.pathfinder` | `cove-trader-0f94a6` | 1.80 m, explorer hat |
| `role.vanguard` | `naval-officer-93027f` | 1.75 m |
| `npc.companion` | `hanga-roa-fisherman-e56812` | Local guide, 1.70 m |
| `npc.rival` | `pirate-captain-91f545` | 2.05 m with hat |
| `animal.boar` | `thorn-boar-base` | 1.7 m long, legs IK data, rigged |
| `animal.crocodile` | `crocodile-base` | 3.46 m long, rigged, no IK |
| `animal.parrot` | `cove-parrot-17850c` | Post-MVP (parrots), kept in lock |
| `animal.monkey` | Proxy capsule 0.6 m | Not in catalogue |
| `animal.snake` | Proxy 1.5 m | Not in catalogue, post-MVP |
| `item.astrolabe` | Proxy rings 0.3 m | Not in catalogue |
| `plant.palm` | `palm-tree-a307da` | 5.97 m |
| `plant.palm-young` | `palm-sapling-ef7ae4` | |
| `plant.fern` | `tropical-fern-bush-c70147`, `fern-plant-1559b8` | Two entries: `plant.fern-a`, `plant.fern-b` |
| `plant.broadleaf` | `broadleaf-oak-997c22` | Jungle canopy filler |
| `plant.ti` | `ti-plant-a7ad06` | |
| `plant.sugar-cane` | `sugar-cane-clump-b53666` | |
| `plant.reeds` | `totora-reed-bed-36d78f` | Tidal Shrine shore |
| `plant.bush` | `round-bush-cd2ac0` | Hiding cover |
| `rock.boulder` | `large-boulder-a29b99`, `basalt-boulder-a1929c` | Rockfall and cover |
| `rock.sea-stack` | `sea-stack-369791` | Cove |
| `wreck.hull` | `wrecked-hull-section-ca6755` | Shipwreck Cove landmark |
| `wreck.longboat` | `ship-s-longboat-f159fd` | |
| `wreck.driftwood` | `driftwood-log-90340b` | |
| `camp.fire` | `stone-fire-pit-4136b0` | Has night light |
| `camp.tripod` | `campfire-cook-tripod-d95a1e` | |
| `camp.firewood` | `firewood-stack-8a2899` | |
| `camp.shack` | `fisherman-shack-ea9b2b` | Equipment choice point |
| `camp.torch` | `torch-stake-d82a2c` | |
| `ruin.moai-standing` | `standing-moai-caa54f` | Landmarks, later the guardian |
| `ruin.moai-fallen` | `fallen-moai-800fbb` | |
| `ruin.ahu` | `single-ahu-262107` | Shrine platform |
| `ruin.petroglyph` | `petroglyph-boulder-7203c3` | Glyph clue |
| `ruin.tablet` | `rongorongo-tablet-c90348` | Text clue for the Archaeologist |
| `ruin.basin` | `taheta-stone-basin-336021` | Water basin clue |
| `ruin.tower` | `tupa-stone-tower-801c13` | Jungle Observatory |
| `ruin.navel-stone` | `te-pito-kura-navel-eadfb2` | Vault key stone |
| `ruin.wall` | `basalt-field-wall-run-d0917e` | |
| `ruin.paving` | `poro-paving-tile-2b46ac` | |
| `cave.mouth` | `smuggler-cave-mouth-69a07e` | Tidal cave entrance |
| `vault.wall` | `dungeon-wall-module-a537b3` | 2 m modules |
| `vault.stair` | `stone-stair-flight-d621e2` | |
| `vault.door` | `iron-bound-door-e0e953` | Movable |
| `vault.altar` | `stone-altar-8f3a0a` | Astrolabe pedestal |
| `vault.sarcophagus` | `stone-sarcophagus-cc96a4` | Decoy vault |
| `vault.drain` | `drain-grate-tile-5568d9` | Tidal cave drainage |
| `trap.pit` | `trapdoor-pit-8d9a78` | Pressure-plate corridor |
| `trap.weight` | `fallen-ashlar-block-87824e` | Counterweight replacement |
| `trap.skulls` | `ossuary-skull-shelf-a8fdf0` | Warning sign |
| `trap.roots` | `root-intrusion-9f1eaa` | Unstable cliff dressing |
| `mech.lever` | `point-lever-5b61ca` | Rigged lever |
| `mech.rope-bridge` | `rope-bridge-span-159f8c` | Traversal |
| `item.journal` | `campaign-journal-18037d` | |
| `item.lantern` | `miner-lantern-c13511` | Night light |
| `item.rope` | `rope-coil-776dcc` | |
| `item.climbing-kit` | `rope-coil-and-harness-5b51d5` | Pathfinder |
| `item.chest` | `treasure-chest-c2ac4f` | Decoy chest |
| `item.dais` | `chest-dais-d2bc39` | |
| `item.gem-lens` | `loose-faceted-gem-d88a5b` | The lens a monkey steals |
| `marker.signpost` | `signpost-ed3d77` | Rival's false markers |

Triangle budget: 1,500,000 drawn triangles, including the terrain (about 102,683 collision triangles; the visual terrain is larger). The tool prints the total of all Placements and fails above `maxPlacedTriangles` in the Placement_File.

### Placement_File

```json
{
  "formatVersion": 1,
  "maxPlacedTriangles": 1200000,
  "placements": [
    { "asset": "wreck.hull", "zone": "shipwreck-cove", "at": [6120, "ground", 2950], "ry": 35, "collider": "static" },
    { "asset": "vault.door", "zone": "true-vault", "at": [0, 1200, 0], "ry": 90, "collider": "movable", "bind": "true-vault.door" }
  ],
  "scatter": [
    { "asset": "plant.palm", "zone": "island", "polygon": [[...]], "count": 120, "minSpacingCm": 600, "seed": 1021 }
  ]
}
```

Scatter expansion draws candidate points with `pure-rand` from the entry seed and keeps those at least `minSpacingCm` from every earlier one. It tries up to 30 times per point, and the tool prints how many were placed.

### PhysicsWorld additions

```ts
interface ConvexHull { readonly points: Float32Array }   // model-space metres, 3 per point
interface MovableCollider {
  setPose(position: Vec3, yaw: number): void;   // metres, radians (physics side stays float)
  setEnabled(enabled: boolean): void;
  dispose(): void;
}
interface PhysicsWorld {
  // existing operations unchanged
  addStaticMesh(mesh: CollisionMesh): void;
  createMovableCollider(hulls: readonly ConvexHull[]): MovableCollider;
}
```

Rapier: `addStaticMesh` adds another fixed trimesh collider. `createMovableCollider` builds a `kinematicPositionBased` rigid body with one `convexHull` collider per hull. `setPose` calls `setNextKinematicTranslation` and `setNextKinematicRotation`, and then the next `world.step()` applies them. The adapter steps the world once per Fixed_Step before the character moves.

### Asset_View

- One `GLTFLoader` per view. Every GLB is loaded once and cached by Logical_Asset.
- A Logical_Asset with more than 4 static Placements becomes one `InstancedMesh` per mesh primitive. The shared material is used as delivered.
- Entities owned by modules (animals, NPCs, doors) get a `ViewHandle` with `setPose`, `setSpeed`, `play(clip)` and `setVisible`, found by Binding_Key or created by the module's Presentation_Observer.
- Tone mapping: switch from `ACESFilmicToneMapping` to `NeutralToneMapping` at exposure 1, then compare. If the owner prefers the old terrain look, use `AgXToneMapping` instead. Either way the choice is one client option, `toneMapping`.

### Animation

- Characters: `AnimationMixer` per character. The clip follows speed (below 0.2 m/s `Idle`, below 3 m/s `Walk`, otherwise `Run`), with a 0.2 s cross-fade and a time scale proportional to speed within each band.
- Animals: `gait-animator.ts` swings the named leg and tail groups with a sine of a phase that advances at `speed / stepLength`. The step length and the phase order are copied into the Asset_Lock from the `gait` block that `get_asset` returns for IK animals. The crocodile has no IK data, so it gets a tail sway and a body bob only.
- No Polyfork `.mjs` file is downloaded or shipped.

## Error Handling

| Case | Result |
|---|---|
| Hash or length mismatch | Tool stops, names the asset and both hashes, copies nothing |
| Missing clip on a character | Tool stops and names the clip |
| No ground under a Placement | Tool stops and names the Placement |
| Placement outside its Zone, duplicate Binding_Key, unknown Logical_Asset | Tool stops and names it |
| No collider file for a `static` or `movable` asset | Box hull from `size_m`, with a warning |
| GLB fails to load in the browser | Proxy or grey box, HUD warning, game keeps running |
| `POLYFORK_API_KEY` set | Sent as a header and never printed (errors print the URL without headers) |

## Correctness Properties

1. Lock integrity: the tool never copies a file whose hash differs from the lock.
2. Deterministic outputs: two runs give byte-identical Resolved_Placements, Prop_Collision_File and credits.
3. Containment: every resolved Placement except `island` scatter lies in its Zone, and Binding_Keys are unique.
4. Grounding: every `ground` Placement's resolved Y equals the raycast hit minus `origin_y`, within 1 cm.
5. Solid props: a capsule never ends a step overlapping a `static` prop or an enabled Movable_Collider.

## Testing Strategy

- Unit and property tests for the schemas, scatter expansion (spacing and determinism) and hull transforms.
- A tool test with a local fake HTTP server (Node `http`, no external network) for download, retry, mismatch and offline cache.
- A headless physics test on the real files: walk into the wrecked hull; close and open a Movable_Collider door.
- Browser check: one screenshot per Zone, F3 counts, F4 prop collision colour, before and after tone-mapping screenshots for the owner.

## Open Points

- The monkey, snake and Astrolabe are Proxies. The owner decides whether to file `report_need` requests with Polyfork. If a model arrives later, only its Asset_Lock entry changes.
- Clip names on `professor-14dc4d`, `cove-trader-0f94a6`, `naval-officer-93027f`, `pirate-captain-91f545` and `hanga-roa-fisherman-e56812` are checked by the tool on the first run. Any that lack `Idle`, `Walk` or `Run` are replaced with another Characters v2 model, and the owner is told which.
- The tone-mapping change needs the owner's approval of the screenshots.
