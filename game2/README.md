# Astrolabe Island

Astrolabe Island is a cooperative first-person expedition game. It builds on the existing island terrain, movement, first-person camera, M16 viewmodel, weapon behavior, HUD, debug tools and terrain asset pipeline.

The completed `shooter-roam-terrain` spec remains the base for the expedition work. Read the [game design](docs/game-design.md) and [expedition roadmap](docs/expedition-roadmap.md) for the cooperative game direction and its feature sequence.

## Run

```
pnpm install
pnpm assets:prepare      # copies assets from ../assets and derives the collision file
pnpm build
pnpm dev                 # builds the libraries, then starts Vite on http://localhost:5173
```

Other scripts: `pnpm lint`, `pnpm test`, `pnpm spike` (headless physics checks on the real terrain, see `SPIKE-RAPIER.md`).

## Browser smoke status

The local Vite page returned the `Astrolabe Island` title. Browser automation is unavailable in this environment, so these checks remain unverified: browser console errors, Shipwreck Cove spawn, zone-name transition, F6 zone/POI overlay, F3 expedition diagnostics, and fire/reload together with F4, camera, movement, viewmodel, and credits.

## Controls

| Input | Action |
|---|---|
| W, A, S, D | Move relative to where you look |
| Shift | Sprint (forward only, weapon lowered, cannot fire) |
| Left mouse button | Fire (hold for automatic fire, 10 rounds per second) |
| R | Reload (30-round magazine, 90 in reserve, 3.75 s) |
| Space | Jump (one jump per press, no double jump) |
| Mouse | Look around (click the game first to lock the pointer, Esc releases it) |
| F3 | Show or hide the debug panel |
| F4 | Show or hide the collision wireframe |
| F6 | Show or hide zone and point-of-interest outlines |

## Assets

- Terrain: `../assets/terrain/scene.gltf`, used as it is (no rescaling, no recentring). Its units are read as metres, so the map is 400 m by 400 m.
- First-person weapon: `../assets/Fpp_Fbx/source/HandWithGloves.fbx` with its textures in `../assets/Fpp_Fbx/textures` (arms and M16 with the clips Take, Shoot, Reload, Watch, Hide, Idle). The magazine and trigger meshes are children of the rifle body in the file, so the client rebinds them with the body's transform. The FBX links only base colours, so the client adds the normal, metalness and roughness maps. Placement, hidden helper nodes and texture names are in `client-web/src/view/viewmodel-placement.ts`; clip choices are in `client-web/src/view/viewmodel-animations.ts`. The FBX pack has no license file, so its credit is kept in `config/fpp-license.txt`.
- Collision: derived from the terrain by `pnpm assets:prepare` using `config/collision-set.json` (ground, cliffs, buildings, roads, base slab and the two tree-trunk meshes `Object_17` and `Object_19`). The foliage and the unplaced source models do not block. Change the list and rerun the command to change what blocks.
- Expedition spawn: Shipwreck Cove's `spawn` point in `config/expedition/zones.json`. The prepare tool publishes the approved zone configuration at `/assets/expedition/zones.json`.

## Layout

```
packages/contracts       types and ports only
packages/sim             pure movement simulation (no DOM, no Three.js, no physics library)
packages/terrain-assets  collision file reader (browser safe) and build tool (`/build`)
packages/physics-rapier  the only package that imports Rapier
packages/client-web      Vite + Three.js client
```

## Credit

This work is based on "Tabletop Terrain" (https://sketchfab.com/3d-models/tabletop-terrain-895fa26a095c4e3896305e13e0abb5a1) by fangzhangmnm (https://sketchfab.com/fangzhangmnm) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

See `CREDITS.md`.
