# game2

First-person battle royale shooter. Separate from `game/`; the old `showdown-arena-environment` specs do not apply here.

First feature (`.kiro/specs/shooter-roam-terrain`): the shooter roams the terrain with W, A, S, D and Space and cannot pass through cliffs, buildings, rocks or tree trunks.

## Getting started

### What you need

- Node.js 20 or newer (24 works).
- pnpm 12 (`corepack enable` turns it on, the version is pinned in `package.json`).
- A browser with WebGL 2 and a graphics card (Chrome, Edge or Firefox). Without a graphics card the game runs at only a few frames per second.
- About 1 GB of free disk space for the packages and the prepared assets.

### First start (once after cloning)

Run these from the repository root (`Kiroween-2026`), then from `game2`:

```
pnpm install                  # the SyncEngine packages at the repository root
cd game2
pnpm install                  # the game packages
pnpm assets:prepare           # copies the terrain, weapon, soldier and rifle into the client and derives the collision file
pnpm assets:trees             # cuts the trees out of ../assets/greenary into the client (without it the model's own flat trees show)
```

`pnpm assets:prepare` and `pnpm assets:trees` write into `packages/client-web/public/assets/`, which is not in git. Run them again after changing anything in `../assets` or in `config/`.

### Start the game

```
cd game2
pnpm dev
```

This builds the SyncEngine and game libraries, then starts two things:

| Part | Address |
|---|---|
| Game (Vite) | http://localhost:5173 |
| Match server | ws://127.0.0.1:8787 |

Open http://localhost:5173 and **click the game once** to lock the mouse. The first load takes about 10 to 30 seconds while the terrain, trees and characters load. Esc releases the mouse.

- **Single player** (a soldier NPC to shoot at): open http://localhost:5173
- **Multiplayer** (the same room id means the same match; use one tab per player):
  - http://localhost:5173/?room=arena1&player=alice
  - http://localhost:5173/?room=arena1&player=bob

To stop everything, press Ctrl+C in the terminal that runs `pnpm dev`.

### If something goes wrong

| Problem | What to do |
|---|---|
| The page shows an error about missing collision data or a missing file under `/assets` | Run `pnpm assets:prepare` again. |
| The trees look flat and the browser console says "Tree models not used" | Run `pnpm assets:trees`. |
| `EADDRINUSE` on port 8787 or 5173 | Another copy is still running. Stop it (Ctrl+C, or end the leftover `node` processes) and start again. |
| The pointer does not lock | Click inside the game window, with the page in the foreground. |
| Very low frame rate | F8 turns off the glow, F7 turns off tree shadows and F6 hides the trees, so you can see which part is slow. F3 shows draw calls and triangles. |
| A build error after pulling new changes | Run `pnpm install` in both folders again, then start again. |

Other scripts: `pnpm lint`, `pnpm test` (no tests yet), `pnpm spike` (headless physics checks on the real terrain, see `SPIKE-RAPIER.md`), `pnpm match-smoke` (a quick multiplayer check against the match server).

## Controls

| Input | Action |
|---|---|
| W, A, S, D | Move relative to where you look |
| Shift | Sprint (forward only, weapon lowered, cannot fire) |
| Right mouse button | Hold to aim down the iron sights (zoom to 50°, walk at 2.75 m/s, no sprint, not while reloading) |
| Left mouse button | Fire (hold for automatic fire, 10 rounds per second) |
| R | Reload (30-round magazine, 90 in reserve, 3.75 s) |
| Space | Jump (one jump per press, no double jump). As the eagle on the ground: take off |
| T | Change into the next form (soldier to eagle and back, offline mode only), see Transformation |
| Mouse | Look around (click the game first to lock the pointer, Esc releases it) |
| M | Mute or unmute all sound |
| F3 | Show or hide the debug panel |
| F4 | Show or hide the collision wireframe |
| F6 | Show or hide the trees (to find slow parts) |
| F7 | Switch the trees' shadows on or off |
| F8 | Glow and colour grading: high, low, off |

## Assets

- Terrain: `../assets/terrain/scene.gltf`, used as it is (no rescaling, no recentring). Its units are read as metres, so the map is 400 m by 400 m.
- First-person weapon: `../assets/Fpp_Fbx/source/HandWithGloves.fbx` with its textures in `../assets/Fpp_Fbx/textures` (arms and M16 with the clips Take, Shoot, Reload, Watch, Hide, Idle). The magazine and trigger meshes are children of the rifle body in the file, so the client rebinds them with the body's transform. The FBX links only base colours, so the client adds the normal, metalness and roughness maps. Placement, hidden helper nodes and texture names are in `client-web/src/view/viewmodel-placement.ts`; clip choices are in `client-web/src/view/viewmodel-animations.ts`. The FBX pack has no license file, so its credit is kept in `config/fpp-license.txt`.
- Sounds: `../assets/audio` (needs a `license.txt`), copied by `pnpm assets:prepare`. Which part of which file plays for each action, and how loud, is in `client-web/src/audio/sound-cues.ts`. Only files directly in that folder are copied, so move files the game does not use into a subfolder. Sound starts after the first click or key press. `masterVolume` is in `client-options.ts`.
- Collision: derived from the terrain by `pnpm assets:prepare` using `config/collision-set.json` (ground, cliffs, buildings, roads, base slab and the two tree-trunk meshes `Object_17` and `Object_19`). The foliage and the unplaced source models do not block. Change the list and rerun the command to change what blocks.
- Spawn point: `config/spawn.json`.

## Multiplayer

Several players in one room, on SyncEngine. Spec: `.kiro/specs/multiplayer-match/`. Results of the SyncEngine spike: `SPIKE-SYNCENGINE.md`.

**Start:** `pnpm dev` (builds the SyncEngine packages the game uses, then the game2 libraries, then starts the match server on `ws://127.0.0.1:8787` and the client on `http://localhost:5173`).

**Play with two tabs:**

```
http://localhost:5173/?room=arena1&player=alice
http://localhost:5173/?room=arena1&player=bob
```

- `room` is the match. Anyone with the same room id is in the same match. Without `room` you get the single-player NPC mode below.
- `player` is optional. Without it each tab gets its own random id (kept when you refresh the tab). Use it when you want fixed names.
- `server` is optional: `&server=ws://127.0.0.1:8787` (the default).

**What it does:** every player has 100 health. A body hit takes 20, a head hit 40. At 0 the player is eliminated, sees who did it, and respawns 3 seconds later at a random spawn point with 1.5 seconds of protection. Other players look like the NPC soldier. Their health bar is not shown. The top left shows your gun and your own health.

**What goes where:** the log of the room (SyncEngine) holds who is in the room, health, hits, deaths, kills and the spawn point of each respawn. Positions, aim and bullet streaks go over SyncEngine's unlogged channel, about 20 times per second.

**Config** (`config/`; edit, then restart the server and reload every tab):

| File | Content |
|---|---|
| `match.json` | `rules` (health, damage, respawn delay, spawn protection, max players, player height), `net` (pose rate, interpolation delay, pose timeout), `server` (port, max rooms), `ui` (`enemyHealthBars`) |
| `spawn-points.json` | The spawn points in centimetres. Regenerate with `pnpm spawn-points` (needs `pnpm assets:prepare`) |
| `weapons.json` | The weapon list for the top-left picture. One entry today (`m16`); the picture is rendered from the rifle model |

A page whose `rules` or spawn points differ from the server's is refused at join, with a message. The `net` and `ui` sections are not part of that check.

**Trust model (localhost phase):** each client decides where it is and whether its shots hit. The rules only check the state: the shooter and the target are alive, no self hits, no hits on a protected player. A modified client can cheat. The server sets the player id on every action and on every ephemeral message, so a player cannot act as someone else. Stronger checking (the server running the physics and the hit test) is a later step; `hit` is the only way health changes, so it can replace the client's claim without changing the rest.

**Checks:**

- `pnpm match-smoke` starts a server in-process and drives it with real clients: joins, a rules mismatch, a full room, pose rate, forged ids, hits, death, respawn rules, leave on close, refresh, room isolation (19 checks).
- Manual list with two tabs: 1. both players see each other as soldiers and the chip says 2 players. 2. Moving in one tab moves the soldier smoothly in the other. 3. Firing shows the flash and streak on the other screen. 4. A hit shows the hit marker for the shooter and lowers the victim's health and flashes red. 5. No health bar floats over either player. 6. Five body hits (or three with headshots) eliminate the player. The other tab sees the death, the victim sees the overlay and the countdown, then it reappears at another place with 100 health. 7. Refresh a tab: it rejoins and the other tab sees one player, not two. 8. Close a tab: the other tab drops to 1 player. 9. A third tab with another room id sees nobody. 10. Stop the server: the tabs show "reconnecting"; after restarting it they say "the server was restarted, reload". 11. Open `/` without a room: the NPC mode works as before.

## NPC enemy

An NPC soldier follows the player, holds 9 to 22 m away while strafing, and fires bursts when it has line of sight (the player has infinite health, hits are only counted in the panel at the top). It has 100 health: 20 per body hit, 40 per head hit. At 0 it plays the death clip. **Respawn NPC (N)** in the top panel (or the N key) puts it back at full health.

- **Tuning: `config/npc.json`.** Height, health, speed, fighting distances, range, spread, fire rate and burst/pause lengths. Edit it and reload the page (no asset step). Height is the only size setting: hit volumes, eye height, movement capsule, animation pace, health bar and drawing size all follow it (`deriveNpcSetup` in `packages/sim/src/npc-config.ts`). The height is also part of every `ActorSnapshot`, so a remote player's size will come from the room state the same way.
- **Stand and shoot.** The NPC plants its feet for the length of a burst and moves (closes in, backs off, strafes) in the pauses.
- Character: `config/tpp-assets.json` names the asset folder (`sourceFolder`, now `../assets/Npc2`), the model, the 11 clips, `selfLight` (brightness) and `rifleGrip` (where the rifle sits in the right hand for that rig). `pnpm assets:prepare` copies them to `public/assets/tpp`. Any Mixamo-rigged character works: change those fields and rerun the command.
- Rifle: `../assets/M16` (`m16a3.fbx` plus four maps, copied to `public/assets/m16`; the 40 MB ambient occlusion map is not used). The file is plain meshes with the barrel along -Z, so `view/character/rifle-asset.ts` turns it round, scales it to a 0.99 m rifle, puts the pistol grip at the origin and finds the muzzle at the barrel tip. The 4096 px maps are shrunk to 1024 on load. If the file cannot be loaded, `rifle-prop.ts` draws a box rifle. Where the rifle sits in the hand is `RIFLE_PLACEMENT` in `rifle-prop.ts`.
- Animation: legs follow the movement (stand, walk, run, back up, strafe, jump) and the upper body holds the rifle or fires. After the clips are applied, `aim-solver.ts` turns the spine until the rifle's barrel points along the actor's look direction (yaw and pitch from the snapshot), so the muzzle flash, the bullet streak and the shot agree. Looping clips have their root motion removed and play at the pace that matches the movement and the actor's height. The death clip keeps its root motion.
- Bullet streaks (`view/shot-tracers.ts`) are 4 m segments that fly from the muzzle to where the bullet stopped at 450 m/s.

### Where SyncEngine plugs in

The client draws and hit-tests anything that implements the `ActorFeed` port (`packages/contracts/src/actor.ts`). The NPC is one implementation (`createNpcActor` in `packages/sim`: the same `PlayerSim` and `WeaponSim` as the player, driven by an `InputFrame` from the brain). A remote player becomes a second implementation:

| Today (NPC) | With SyncEngine |
|---|---|
| `feed.step()` runs the local simulation | `feed.step()` returns the newest snapshot built from the room's log (interpolation buffer) and the events since the last step |
| `feed.reportHit(hit)` lowers health directly | `feed.reportHit(hit)` submits a hit action; the room validates it, and the health change arrives through the log |
| `ActorSnapshot` and `ActorEvent` | unchanged: the view, nameplate, tracers and hit markers read only these |

Register it with `actors.add(feed)` in `game.ts`; nothing in the views changes. The NPC's brain output is an `InputFrame`, which is also what a player submits, so an NPC can later be run by the server the same way.

## Transformation

Press **T** and the soldier becomes an eagle; press **T** again to change back. Offline mode only for now (spec: `.kiro/specs/transformation/`). Health is one value for both forms. The eagle is drawn from behind (third person) and uses the animations of `creatures/`.

| Eagle control | Action |
|---|---|
| W, A, S, D | Move relative to the camera, on the ground and in the air. The eagle flaps by itself whenever it flies; with no key held it hovers |
| Mouse | Look. W moves along the look direction, so looking up and pressing W climbs |
| Space (on the ground) | Take off |
| Shift (in the air) | Glide: spread wings, forward momentum, a slow sink. W adds speed and S brakes. (On the ground Shift sprints) |
| Left mouse button (in the air) | Dive attack along the aim: 50 damage to the first character hit, once every 10 s. Needs 4 m of height |
| Fly down to the ground | Lands by itself |

All numbers are in `config/forms.json` (reload the page to apply, no asset step); the eagle model is copied by `pnpm assets:prepare`. A form is one entry in that file, a movement (`walker` or `flier`), and a body in `packages/client-web/src/forms/form-bodies.ts`. The simulation is in `packages/sim/src/forms/`.

## Layout

```
packages/contracts       types and ports only (including the MatchSession port)
packages/sim             pure movement simulation (no DOM, no Three.js, no physics library)
packages/match-app       the shared match rules (join, leave, hit, respawn) as a SyncEngine app, and the config parsing
packages/net-client      the MatchSession adapter on SyncEngine's client (browser and Node)
packages/match-server    the Node server: SyncEngine rooms and gateway on a WebSocket port
packages/match-smoke     the server smoke script (not shipped)
packages/terrain-assets  collision file reader (browser safe) and build tool (`/build`)
packages/physics-rapier  the only package that imports Rapier
packages/client-web      Vite + Three.js client
```

## Credit

This work is based on "Tabletop Terrain" (https://sketchfab.com/3d-models/tabletop-terrain-895fa26a095c4e3896305e13e0abb5a1) by fangzhangmnm (https://sketchfab.com/fangzhangmnm) licensed under CC-BY-4.0 (http://creativecommons.org/licenses/by/4.0/)

See `CREDITS.md`.
