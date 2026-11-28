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
| Game (Vite) | http://localhost:5173 (and a "Network" address for other PCs) |
| Match server | ws://<this PC>:8787 |

Open http://localhost:5173. The start screen asks for your name and offers three buttons:

- **Create room**: you get a 6 character room code and a 3 minute lobby. Tell your friends the code.
- **Join** (type the code first): you join a friend's lobby. When the countdown ends, everyone appears on the island at once.
- **Practice offline**: the single-player mode with the NPC soldier (also `http://localhost:5173/?mode=offline`).

**Click the game once** to lock the mouse. The first load takes about 10 to 30 seconds while the terrain, trees and characters load. It starts as soon as the page opens, behind the start screen and then the lobby, so in a room the match starts at once when the countdown ends; the lobby shows how far the island has loaded. The full-screen loader only appears when you wait with no lobby on screen (Practice offline pressed early, or rejoining a match that is already running). Esc releases the mouse.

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

New players learn them in **How to Play** on the Home screen, which opens by itself on a first visit (remembered in the browser as `game2.guideSeen`; `?guide=1` in the address always opens it). It teaches the keys in six stages of up to three actions each: look around, move, fight, transform, animal powers, and a match. Each action lights its keys on the keyboard picture (`public/guide/keyboard.jpg`, a copy of `assets/images/keyboard.jpg`) or its mouse button, and plays an animated moment of it; the stage steps through its actions by itself, and Next, Back or the arrow keys change the stage. The code is `packages/client-web/src/start/guide*.ts`; the text of every stage is in `guide-content.ts`, and the key boxes measured on the picture are in `guide-keys.ts`.

| Input | Action |
|---|---|
| W, A, S, D | Move relative to where you look |
| Shift | Sprint (forward only, weapon lowered, cannot fire) |
| Right mouse button | Hold to aim down the iron sights (zoom to 50°, walk at 2.75 m/s, no sprint, not while reloading) |
| Left mouse button | Fire (hold for automatic fire, 10 rounds per second) |
| R | Reload (3.75 s). A soldier starts with 50 rounds: a 30-round magazine and 20 in reserve, and the reserve runs out. Walk over an **ammo pack** (olive can with a yellow band, yellow dot on the mini map) as the soldier for +20 rounds; it comes back after 20 s. A respawn gives the 50 rounds back. In a match the packs are your own, like the health kits (see Health kits): none while you hold 50 rounds or more, up to 3 the fewer you have left, and closer the fewer you have left (`ammoPackCount`, `ammoPackRounds`, `ammoPackRespawnMs` in `config/match.json`); practice offline has 3 packs near the start. The NPC never runs out |
| Space | Jump (one jump per press, no double jump). As the eagle on the ground: take off. The snake and Kong do not jump |
| T | As the soldier: opens the animal ring (the omnitrix), which stays open until you pick. Move the mouse to light an animal and click to change into it, or press **1** (eagle), **2** (snake) or **3** (Kong). T again or Esc closes it without a change. As an animal: back to the soldier. In a match the animal lasts 30 s |
| R | Reload (3.75 s). A soldier starts with 50 rounds: a 30-round magazine and 20 in reserve, and the reserve runs out (practice offline has infinite ammo). Walk over an **ammo pack** (olive can with a yellow band, yellow dot on the mini map) as the soldier for +20 rounds; it comes back after 20 s. A respawn gives the 50 rounds back. In a match the packs are your own, like the health kits (see Health kits): none while you hold 50 rounds or more, up to 3 the fewer you have left, and closer the fewer you have left (`ammoPackCount`, `ammoPackRounds`, `ammoPackRespawnMs` in `config/match.json`); practice has no packs. The NPC never runs out |
| Space | Jump (one jump per press, no double jump). As the eagle on the ground: take off. The snake and Kong do not jump |
| T | As the soldier: opens the animal ring (the omnitrix) while held. Move the mouse to light an animal and let go of T to change into it, or press **1** (eagle), **2** (snake) or **3** (Kong) while the ring is open. Esc closes it without a change. As an animal: back to the soldier. In a match the animal lasts 30 s |
| Arrow keys | Look around, as the mouse does (left and right turn, up and down tilt), with or without the pointer locked |

| Mouse | Look around (click the game first to lock the pointer, Esc releases it) |
| Tab (hold) | Leaderboard (in a match). The mini map in the top right corner shows the whole island from above (north up) with you as a yellow arrow that turns with your view; other players are not on it |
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
- Water: the model's water is blue paint on the flat ground, so the collision ground under it is lowered into a bed (the `water` part of `config/collision-set.json`): it deepens from the shore to `maxDepth` (1 m, waist deep) over `shoreWidth` metres, and players wade into the sea and the rivers instead of walking on top. Blue paint higher than `maxHeight` (the patches on the hills, which the client draws as ground) gets no bed. The client draws that bed as sandy ground (`client-web/src/view/environment/water-bed.ts`, built from the collision data) and the painted water as a see-through light blue surface over it, so legs, bodies and the bed show through; the water casts no sun shadow. Without collision data the water stays opaque paint.
- Sea: the water pack `../assets/terrain/water/small_flat_cube_of_water` (unzip `small_flat_cube_of_water.zip` there; CC-BY-4.0, credit in the Credits panel). Its model, a flat slab of water, is the sea: the client stretches it over the map with its top at 4.0 m, the height of the model's flat painted sea, so it ends at the edge of the map with its sides as the walls of the sea (`client-web/src/view/environment/sea.ts`). It is drawn with the pack's water picture and noise picture, see-through on top over the bed. Painted water up to 0.35 m above sea level is left to the slab, so the shore shows the sand of the bed; the rivers and pools higher up keep the ground's own see-through water. `pnpm assets:prepare` writes the slab without its textures to `assets/water/water.glb` (and a meshopt copy, 0.5 MB) with the two pictures. Without the pack the ground draws its painted sea as before.
- Spawn point: `config/spawn.json`.

## Multiplayer

Several players in one room, on SyncEngine. Spec: `.kiro/specs/multiplayer-match/`. Results of the SyncEngine spike: `SPIKE-SYNCENGINE.md`.

**Start:** `pnpm dev` (builds the SyncEngine packages the game uses, then the game2 libraries, then starts the match server on port 8787 and the client on `http://localhost:5173`).

### Rooms and the lobby

Spec: `.kiro/specs/lobby-countdown/`.

1. One player presses **Create room** and gets a code such as `K7QM4P` (no `0`, `O`, `1`, `I` or `L`, so it is easy to read out). The 3 minute countdown starts at that moment. The host has no extra buttons: every match starts when the countdown ends.
2. Friends type the code and press **Join**. The lobby shows the code, a copy button, who is in (the host is marked), the count out of 16, the seconds left, and how far the island has loaded on this page.
3. When the countdown ends, every player appears at the same moment on a different spawn point, at least 20 m from everyone else. From then on shooting, damage and respawn work as below.

A join is refused with a message when the code does not exist ("No room with this code."), when the match has started ("The match has already started."), or when 16 players are in. Refreshing the page puts you back in the same room (the address keeps `?room=CODE`), in the lobby or in the match.

Address parameters, all optional: `room` (a room code, joins directly when a name is remembered), `player` (a fixed player id for tests; otherwise each tab gets its own), `server` (for example `ws://192.168.1.20:8787`; default: the PC the page came from, port 8787), `mode=offline`.

Play with two tabs on one PC: create a room in one tab, then open a second tab (a private window works too) and join with the code.

### Play on your network

1. Start `pnpm dev` on one PC. Vite prints a **Network** address such as `http://192.168.1.20:5173/`, and the match server prints `on your network: ws://192.168.1.20:8787`.
2. Friends on the same Wi-Fi open the Network address in their browser. Their page connects to the match server on the same PC by itself.
3. The first time, Windows asks whether Node.js may use the network: allow it on **private networks**. If friends cannot connect, open "Windows Defender Firewall > Allow an app through the firewall" and tick Node.js for private networks (ports 5173 and 8787).

A page opened over plain http from another PC cannot use the clipboard, so "Copy code" selects the code instead (press Ctrl+C). Stopping the server ends every room. To keep the server to this PC only, set `server.host` to `127.0.0.1` in `config/match.json`.

### The match

**What it does:** every player has 100 health. Up close a head hit takes 30 (headDamage), a chest or trunk hit 20 (odyDamage), an arm hit 12 (rmDamage) and a leg hit 10 (legDamage). The zone comes from where the ray strikes the target: the head sphere, the legs (lower half of the body), the arms (the sides of the upper body as the shooter sees it) or the chest. Damage falls off with distance: full up to 15 m, then less in a straight line down to half at 60 m and beyond (a body hit from 37.5 m takes 15, from 100 m 10). No single hit takes more than 50 (`maxHitDamage`), and every hit takes at least 1. The shooter's game sends the distance with the hit and the room works out the damage (`hitDamage` in `match-app/src/damage.ts`, whole numbers only); offline the NPC takes the same damage. At 0 the player is eliminated, sees who did it and the current leaderboard, and respawns 10 seconds later (`respawnDelayMs`) at a random spawn point with 1.5 seconds of protection.

**Health kits:** white cases with a red cross float above the ground (red dots on the mini map). Every player has kits of their own: nobody else sees or takes them, and two players never race for one. At full health you have none. The more health you miss, the more are out (up to `healthKitCount`, 3: one from 99 to 67 health, two from 66 to 34, three below) and the closer they lie: a new kit goes about `pickupNearCm` (6 m) from you when you have almost no health left, and up to `pickupFarCm` (50 m) when you are nearly full, on open land your own game finds around where you stand. Walk into one to pick it up: it gives `healthKitPercent` of the maximum health (25 percent, so +25 health), never above the maximum, and cures venom. That kit is back `healthKitRespawnMs` (20 s) later, in a new place picked the same way. Ammo packs work the same way with your rounds. Kits and packs together are at most 6 per player (`healthKitCount + ammoPackCount`). The room keeps only when each of your kits and packs is back, and refuses a kit that is not back yet or one taken at full health; your own game decides where they lie and that you reached one, like a hit. Kits are a match feature: offline the player cannot be hurt.

**Sounds of other players:** every other character (other players, and the NPC offline) is heard from where it is. On every step the game works out its **stance** from what it already gets for drawing it (its poses): where it stands, its form and motion, and whether it is still, walking, sprinting, in the air or dead (`audio/stance.ts`). From the stance it plays that character's own steps or sprint, jumps and landings, reloads and shots as the soldier, the eagle's wings, glide and cry, and the snake's slither and hiss (`audio/others-sounds.ts`). Each sound is at full loudness close by, then half as loud at twice the distance, fading to silence at its range: footsteps up to 35 m (sprint 50 m), a reload 20 m, an eagle's cry 200 m, a shot 400 m (`REACH` in `others-sounds.ts`). It comes from the side the character is on, as the view faces. Every character has its own voices, so two players walking are two sets of steps. A character that dies, leaves, stops sending poses or goes out of range falls silent; a respawn drop is not heard as a landing.

**Timer and leaderboard:** a match lasts 10 minutes (`matchDurationMs`). The time left is at the left of the room chip at the top. Hold **Tab** for the leaderboard: every player with kills and deaths, most kills first (fewer deaths first on equal kills), your line in green. When the time is up nobody can shoot, respawn or transform any more (the rules refuse it), everyone stands still, and a final screen shows the winner (or a draw) with the final leaderboard and a button back to the start screen. Other players look like the NPC soldier. Their health bar is not shown. The top left shows your gun and your own health.

**Bodies are solid:** you cannot walk or fly through another player or the NPC, and they cannot walk through you; you slide round them. Each living character blocks with the movement capsule of its current form (soldier, eagle or snake), scaled to its height. Bullets are not stopped by these capsules, they still hit the body's hit volumes. The capsules are given to the physics before every step (`world.setObstacles`, built in `client-web/src/forms/character-obstacles.ts`).

**What goes where:** the log of the room (SyncEngine) holds who is in the room, health, hits, deaths, kills and the spawn point of each respawn. Positions, aim and bullet streaks go over SyncEngine's unlogged channel, about 20 times per second.

**Config** (`config/`; edit, then restart the server and reload every tab):

| File | Content |
|---|---|
| `match.json` | `rules` (health, damage, `falloffStartCm`, `falloffEndCm`, `falloffMinPercent`, `maxHitDamage`, respawn delay, spawn protection, max players, player height, `lobbyDurationMs`, `matchDurationMs`, `minSpawnDistanceCm`, `healthKitCount`, `healthKitPercent`, `healthKitRespawnMs`, `ammoPackCount`, `ammoPackRounds`, `ammoPackRespawnMs`, `pickupNearCm`, `pickupFarCm`), `net` (pose rate, interpolation delay, pose timeout), `server` (`host`, port, max rooms), `ui` (`enemyHealthBars`) |
| `spawn-points.json` | The spawn points in centimetres. Regenerate with `pnpm spawn-points` (needs `pnpm assets:prepare`) |
| `weapons.json` | The weapon list for the top-left picture. One entry today (`m16`); the picture is rendered from the rifle model |

A page whose `rules` or spawn points differ from the server's is refused at join, with a message. The `net` and `ui` sections are not part of that check.

**Trust model (localhost phase):** each client decides where it is and whether its shots hit. The rules only check the state: the shooter and the target are alive, no self hits, no hits on a protected player. A modified client can cheat. The server sets the player id on every action and on every ephemeral message, so a player cannot act as someone else. Stronger checking (the server running the physics and the hit test) is a later step; `hit` is the only way health changes, so it can replace the client's claim without changing the rest.

**Checks:**

- `pnpm match-smoke` starts a server in-process and drives it with real clients: create and join, code in use, unknown code, a rules mismatch, a full room, distinct spawn points, hits and respawns refused in the lobby, a late join refused after the start, pose rate, forged ids, hits, death, respawn rules, refresh during the match, leave on close, room isolation, pose delay, and the transformation rules (40 checks).
- Lobby list with two tabs: A. Tab 1 creates a room; tab 2 joins with the code; both lists show both names and the host mark. B. Both countdowns show the same number. C. At 0 both tabs leave the lobby at the same moment and the players stand at different places, each with the other's name over the head. D. A third tab with the code is refused with "The match has already started.". E. Refreshing a tab during the match brings it back without the lobby.
- Manual list with two tabs: 1. both players see each other as soldiers and the chip says 2 players. 2. Moving in one tab moves the soldier smoothly in the other. 3. Firing shows the flash and streak on the other screen. 4. A hit shows the hit marker for the shooter and lowers the victim's health and flashes red. 5. No health bar floats over either player. 6. Five chest hits (or four headshots) eliminate the player. The other tab sees the death, the victim sees the overlay and the countdown, then it reappears at another place with 100 health. 7. Refresh a tab: it rejoins and the other tab sees one player, not two. 8. Close a tab: the other tab drops to 1 player. 9. A third tab in another room sees nobody. 10. Stop the server: the tabs show "reconnecting"; after restarting it they say "the server was restarted, reload". 11. Press Practice offline: the NPC mode and the transformation (T) work as before.

## NPC enemy

An NPC soldier follows the player, holds 9 to 22 m away while strafing, and fires bursts when it has line of sight (the player has infinite health, hits are only counted in the panel at the top). It has 100 health: the same per-zone damage and distance fall-off as in a match. At 0 it plays the death clip. **Respawn NPC (N)** in the top panel (or the N key) puts it back at full health.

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

Press **T** and the soldier becomes the animal you picked; press **T** again to change back (spec: `.kiro/specs/transformation/`). Health is one value for both forms. An animal is drawn from behind (third person).

**Pick the animal on the start screen** under "Transform into": one button per animal in `config/forms.json` that has a model (today the **eagle**, the **snake** and **Kong**). The pick holds for Create room, Join and Practice offline, and the page remembers it (also for a refresh into a room and for `?mode=offline`). In a match the pick must also be in `animalForms` of `config/match.json`; otherwise the first allowed animal is used and the HUD says so.

- **Eagle**: flies, uses the animations of `creatures/`.
- **Snake** (`assets/animals/Snake/exported-model.glb`, skin pictures in `assets/animals/Snake/textures`): moves on the ground. Its look comes from two pictures named in `asset.files` of its `forms.json` entry: the python scale pattern is laid round the body like a sleeve (a second UV set made at load from the straight bind pose, the back in the middle of the picture), with a cream belly blended in under it and a slight relief from the same picture; an eye disc with the eye picture sits on each side of the head and moves with it. The inside of the mouth keeps the model's colours, toned down. Without the pictures the snake keeps the model's flat colours and the HUD console says why (`view/character/snake-skin.ts`).
- The snake rears up with its head raised while it stands (the model's `Idle` clip) and slithers while it moves (`Side_winding`, played faster with the speed). The model is about 4 units long; the game scales it so the raised head is at `heightMeters` (0.8 m, so the snake is about 2.5 m long), puts its head over the movement capsule and its belly on the ground, and turns it to face where it goes. Its numbers (speed 3 m/s, Shift 5 m/s, the bite, a movement capsule 0.5 m tall and 0.4 m wide, the hit volumes and the camera) are the `snake` entry in `config/forms.json`. The body is `packages/client-web/src/view/character/snake-body.ts`.
- **Staying on the ground:** the clips are made for flat ground and the simulation only knows where the head is. So the body is tilted, about the head, to the slope between the head and a centre bone in the middle of the body (`tail10`), and then every bone of the chain from the head to the tail tip is lifted wherever the pose would put the belly under the terrain (short rays down on the collision mesh). Bones are only ever raised, so no part of the snake goes under the ground, on slopes or in the fast slither.
- **Venomous bite (left click):** holding the left button shows a ring on the ground (or on water) ahead of the snake. Moving the mouse left and right still turns the view, and the ring with it; up and down no longer tilt the camera but move the ring farther and closer (2.3 m to 6.55 m ahead). It turns red when a character is in reach. The snake keeps moving with W, A, S and D meanwhile, and the ring moves with it. Letting go gives up and down back to the camera and turns the snake toward the ring, it slithers there at 5 m/s and strikes: the model's `Bite` clip plays at its own speed, its draw-back on the move and its dart where the body stops, so the snout lands on the ring. Only the dart can reach anyone (the bite's `strike` timings in `forms.json`), not through rock or trees, and a hit freezes the strike for a moment with a small camera jolt. A quick click bites at the plain distance; letting go in the air bites nothing. The first character in front of the head takes **10 damage**, and then the **venom takes 5 health every second until the player touches a health kit** (a kit always cures, even at full health), respawns or dies. The bite is then not ready for **5 seconds** (the "Bite" bar at the bottom of the screen). A kill by venom counts for the snake that bit last. Outside a match the NPC takes the same bite and venom (it has no kit, so the venom kills it). The numbers are `bite` in the snake's `forms.json` entry and, in a match, `biteDamage`, `venomDamagePerSecond` and `biteCooldownMs` (5 s, the same as the client) in `config/match.json`.
- **Sounds:** `assets/audio/Snake_walk.ogg` loops while the snake slithers (faster with the speed), the bite has no sound of its own, and seconds 2 to 6 of `snake_transform.ogg` play when a player turns into the snake; you also hear other players' snakes slither and transform (see Sounds of other players). The cues are in `packages/client-web/src/audio/sound-cues.ts` and `form-sounds.ts`.
- **Kong** (`assets/animals/Kong/source/Kong.fbx` at the repository root, copied to `public/assets/kong` by `pnpm assets:prepare`, which also turns `assets/animals/Kong/kong-head.svg` into the wheel icon `public/assets/ui/kong.svg`): the Mixamo clips in `assets/animals/Kong/animations` play on his own skeleton: `Orc Idle` while he stands, `Mutant Walking` and `Running` by speed (played faster or slower with it), `Unarmed Turn Right 90` while he turns on the spot (the left turn is the right one mirrored in code): asked to walk more than `turnInPlaceAboveDeg` (45°) away from where he faces, he first turns in place at `turnRateDegPerSec` (90°/s), then walks. Space does nothing as Kong (`canJump` false); he steps up anything up to `maxStepHeight` (0.65 m) as he walks, so kerbs, roots and small rocks need no jump. Holding the left mouse button aims a leap (`jumpCharge`), which plays `Mutant Jump Attack`: the landing marker appears where the nearest leap lands, the mouse turns the view and the marker with it, and up and down move the marker farther and closer (from about 14 m up to about 38 m) instead of tilting the camera; he keeps walking with W, A, S and D meanwhile. Letting go crouches him on the spot for `jumpCharge.windupSeconds` (0.45 s, the clip's own crouch) while he turns to the aim, then he leaps; the nearest leap takes off at 8 m/s and rises 7 m (`jumpCharge.minForwardSpeed`, `minJumpHeight`), the farthest at 16 m/s and 11 m, so distance grows faster than height. The leap clip's air part is spread over the time left until he lands, from the predicted arc (`predictLanding`), so jumping off a hill plays it a little slower instead of reaching the landing pose in mid-air. While aiming and in the air a small red-orange ring (1.6 m) shows his player where he will land; while aiming the camera rises a little to look over him (`predictLanding` in the sim follows the arc against the terrain; the marker is `view/landing-marker.ts`). The clip's own height is taken out (the simulation lifts him). After a leap he stays put for `jumpCharge.landSeconds` (1.1 s), the keys ignored, while the clip's ground smash and stand-up play. The next leap can be aimed only `jumpCharge.cooldownSeconds` (10 s) after the last one was let go; the round badge in the top-left HUD panel empties at the leap and fills again with the cooldown, as for the eagle's dive and the snake's bite. Only the leap's landing is a slam (`slam` in his entry): 50 damage to every living character within 5 m of his feet, once per leap (not after the plain jump or when walking off a ledge), where animals may attack, as for the dive; where they may not, he still leaps and the slam hurts no one. A wall of dust spreads out to that radius as it rises and settles, soft dust puffs billow out (in the sea or a lake: a higher crown of water, white spray, a big splash of drops and rings spreading out), and his player's camera shakes slightly; every client plays these from the `leapLand` motion in his pose (`slam-shockwave.ts`, damage in `forms/slam-attack.ts`). The FBX wires its materials wrongly, so the body builds them from the pictures in `source/` (skin, fur cards with alpha, eyes), brightened a little because the pictures are dark. He is scaled so the idle pose is `heightMeters` tall (2.2 m) with his feet on the ground. His numbers are the `kong` entry in `config/forms.json`; the body is `packages/client-web/src/view/character/kong-body.ts` and `kong-clips.ts`.
- **Kong's sounds** (from `Kong-audio/`, copied into `assets/audio`): `Kong_transformation.mp3` from its first sound (0.76 s, after the file's opening silence) to 2 s, kept quiet and faded out, when a player turns into Kong; the first heavy step of `kong-walking.mp3` each time a drawn foot of his touches the ground in the walk or run clip (`FOOTFALLS` in `kong-body.ts`), so the steps keep time with his feet at any speed; landing from a jump plays the first second of `kong-landing.mp3` on the ground, or all of `kong-water-landing.mp3` when his feet are under a water surface. Other players' Kongs are heard the same way, from where they are. The cues are in `packages/client-web/src/audio/sound-cues.ts` and `form-sounds.ts`.

**In a match** (spec: `.kiro/specs/match-transformation/`) the room decides, so the rules hold for everyone:

- An animal **cannot shoot**: no rifle, no dive. A hit claimed by a transformed player is refused. The snake's **bite** is the one animal attack, and it is its own action (`bite`): the room checks that the biter is the snake and its bite is ready, takes `biteDamage` and starts the venom. The venom needs no timer on the server: the health at any moment is worked out from when it started, every page shows it dropping, and the bitten player's page (or the biter's) sends `succumb` when it reaches 0 so the death and the kill are recorded.
- It lasts at most **30 seconds**, then you are the soldier again by yourself (also in the air). T changes back early.
- After the animal form ends there is a wait before the next change: **15 seconds** when it ran out, less when you changed back early (the share of the form you used, so after half of it 7.5 s). The animal bar refills from where it was; pressing T before it is full does nothing, with no message. The timer under the room chip shows the seconds left in the form, or until T works again.
- Not in the lobby and not while dead. Dying makes you the soldier again.
- Other players see your animal (each player picks their own) and can shoot it with that animal's hit volumes and the same damage.

The numbers are `maxFormMs`, `formCooldownMs` and `animalForms` in `config/match.json` (restart the server and reload the pages after a change).

| Eagle control | Action |
|---|---|
| W, A, S, D | Move relative to the camera, on the ground and in the air. The eagle flaps by itself whenever it flies; with no key held it hovers |
| Mouse | Look. W moves along the look direction, so looking up and pressing W climbs |
| Space (on the ground) | Take off |
| Shift (in the air) | Glide: spread wings, forward momentum, a slow sink. W adds speed and S brakes. (On the ground Shift sprints) |
| Left mouse button (in the air) | Hold to aim a dive: a marker appears on the ground (or on water) 15 m ahead; the mouse turns the view and the marker with it, and up and down tilt the dive line instead of the camera (from 15° below the horizontal, far, to 80°, close). The marker sits where that line first meets the ground or a water surface, at most 60 m along it (`dive.maxMeters`), so a slope or ridge in the way catches it, and it lies along the slope; a line that ends in the air (a shallow aim from high up) puts the marker on the ground under its end, and the dive goes there a little steeper. A dive gives up after `dive.maxSeconds` (3.5 s). The eagle keeps flying meanwhile at the pitch it had. Letting go dives straight at the marker and pulls up there: 50 damage to every living character within 2.5 m of where it ends (`dive.radius`), and a splash on water. A quick click dives at the first spot. Once every 10 s (the wait starts with the dive); needs 4 m of height, and dropping lower or landing while aiming dives nothing. The numbers are `dive` in the eagle's `forms.json` entry |
| Fly down to the ground | Lands by itself |

| Snake control | Action |
|---|---|
| W, A, S, D | Slither relative to the camera; the snake turns to face where it goes |
| Shift | Faster |
| Left click | Bite at the plain distance |
| Hold left click | Aim the venomous bite: the mouse turns the view left and right with the ring, and up and down moves the ring farther and closer instead of tilting the camera (1.75 m to 6 m of travel), still moving with W, A, S and D; letting go strikes there: 10 damage, then 5 health per second until the target touches a health kit. Ready again after 5 s; while it is not ready a press does nothing. `bite.charge.maxLungeMeters` in the snake's `forms.json` entry |
| Kong control | Action |
|---|---|
| W, A, S, D | Walk relative to the camera; he turns to face where he goes |
| Shift | Run |
| Space | Nothing (`canJump` false). He steps up anything up to 0.65 m as he walks |
| Hold left click | Aim the leap: the mouse turns the view with the landing marker, and up and down move it farther and closer instead of tilting the camera (about 14 m to 38 m); he keeps walking with W, A, S and D, and Space does nothing. Letting go crouches, turns to the aim and leaps; the landing slams the ground |

All numbers are in `config/forms.json` (reload the page to apply, no asset step); the animal models (`.gltf` or `.glb`, with a `license.txt` in the folder) are copied by `pnpm assets:prepare`. A new animal is a folder under `assets/animals`, one entry in that file, a movement (`walker` or `flier`), and a body in `packages/client-web/src/forms/form-bodies.ts`; it then shows on the start screen. Add it to `animalForms` in `config/match.json` to allow it in matches. The simulation is in `packages/sim/src/forms/`.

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
