# game2

First-person battle royale shooter. Separate from `game/`; the old `showdown-arena-environment` specs do not apply here.

First feature (`.kiro/specs/shooter-roam-terrain`): the shooter roams the terrain with W, A, S, D and Space and cannot pass through cliffs, buildings, rocks or tree trunks.

## Run

```
pnpm install
pnpm assets:prepare      # copies assets from ../assets and derives the collision file
pnpm build
pnpm dev                 # builds the libraries, then starts Vite on http://localhost:5173
```

Other scripts: `pnpm lint`, `pnpm test` (no tests yet), `pnpm spike` (headless physics checks on the real terrain, see `SPIKE-RAPIER.md`).

## Controls

| Input | Action |
|---|---|
| W, A, S, D | Move relative to where you look |
| Shift | Sprint (forward only, weapon lowered, cannot fire) |
| Left mouse button | Fire (hold for automatic fire, 10 rounds per second) |
| R | Reload (30-round magazine, 90 in reserve, 3.75 s) |
| Space | Jump (one jump per press, no double jump) |
| Mouse | Look around (click the game first to lock the pointer, Esc releases it) |
| M | Mute or unmute all sound |
| F3 | Show or hide the debug panel |
| F4 | Show or hide the collision wireframe |

## Assets

- Terrain: `../assets/terrain/scene.gltf`, used as it is (no rescaling, no recentring). Its units are read as metres, so the map is 400 m by 400 m.
- First-person weapon: `../assets/Fpp_Fbx/source/HandWithGloves.fbx` with its textures in `../assets/Fpp_Fbx/textures` (arms and M16 with the clips Take, Shoot, Reload, Watch, Hide, Idle). The magazine and trigger meshes are children of the rifle body in the file, so the client rebinds them with the body's transform. The FBX links only base colours, so the client adds the normal, metalness and roughness maps. Placement, hidden helper nodes and texture names are in `client-web/src/view/viewmodel-placement.ts`; clip choices are in `client-web/src/view/viewmodel-animations.ts`. The FBX pack has no license file, so its credit is kept in `config/fpp-license.txt`.
- Sounds: `../assets/audio` (needs a `license.txt`), copied by `pnpm assets:prepare`. Which part of which file plays for each action, and how loud, is in `client-web/src/audio/sound-cues.ts`. Only files directly in that folder are copied, so move files the game does not use into a subfolder. Sound starts after the first click or key press. `masterVolume` is in `client-options.ts`.
- Collision: derived from the terrain by `pnpm assets:prepare` using `config/collision-set.json` (ground, cliffs, buildings, roads, base slab and the two tree-trunk meshes `Object_17` and `Object_19`). The foliage and the unplaced source models do not block. Change the list and rerun the command to change what blocks.
- Spawn point: `config/spawn.json`.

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
