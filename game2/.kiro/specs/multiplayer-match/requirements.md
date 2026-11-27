# Requirements Document

## Introduction

This feature turns `game2` into a multiplayer match on SyncEngine. Several players open the game with the same room id in the URL and fight each other. From one player's point of view, every other player looks and behaves like the NPC does today: the same soldier model, the same rifle, the same animations, the same muzzle flash and bullet streaks. The NPC code path already draws and hit-tests anything that implements the `ActorFeed` port, so a remote player is a second `ActorFeed` implementation.

What the player gets:

- Open `http://localhost:5173/?room=arena1` in two tabs (use a private window for the second one if needed) and both players are in the same match.
- Every player has 100 health. Shooting another player takes health away (20 per body hit, 40 per head hit). At 0 health the player dies, and a few seconds later respawns at a random place.
- The health bar of the other player is **not** shown. The top left of the screen shows an image of the current gun and the player's own health.

The work is split along one rule: **what must be agreed on goes in the SyncEngine log, what only needs to be seen goes over the ephemeral channel.**

- Logged, deterministic, integers only (the `Match_App`): who is in the room, health, hits, deaths, kills, respawns and the spawn point chosen for each respawn.
- Not logged, high rate (`Pose_Channel`): where each player is, which way it looks, whether it is firing, and the bullet streaks.

SyncEngine facts this feature relies on, checked in the source (see design.md for file paths):

- A room is an ordered, hash-chained log of actions. `validate` and `apply` are pure and synchronous, use integers only, and receive a logical `time` and a seeded random source in their context.
- Actions of one room are processed one at a time. Rejected actions are returned to the sender and never logged.
- The gateway overwrites the actor of every action with the authenticated identity.
- The ephemeral channel relays JSON payloads to the other members of a room, is never logged and is rate limited. It names the sender by connection id, not by player id.
- There is no server tick, no join or leave hook, and no private state. Every member sees the whole state.
- The whiteboard app ships no runnable server or HTML page. `game2` needs its own server entry point.

Out of scope for this feature: server-authoritative movement or hit checking (cheat protection), lobbies, accounts, matchmaking, a scoreboard or kill feed screen, teams, chat, sound, more than one weapon (the HUD and config are prepared for more), deployment beyond `localhost`, and persistence to disk (the log is kept in memory).

## Glossary

- **Game2_Workspace**: The pnpm workspace under `game2/`. It stays separate from the root SyncEngine workspace.
- **SyncEngine_Packages**: The packages under the repository root `packages/*` (`@syncengine/contracts`, `client`, `rooms`, `gateway`, `transport`, `canonical`, `engine`, `ephemeral`, ...), consumed through their built `dist`.
- **Match_Room**: One SyncEngine room. One match. Its id is the `Room_Id`.
- **Room_Id**: The room name from the URL, 1 to 32 characters of letters, digits, `_` and `-`, starting with a letter or digit.
- **Player_Id**: The actor id of a player in the room. Random per browser tab by default (kept in `sessionStorage`), or given in the URL for testing.
- **Session_Id**: A random id created on every page load. It tells a refreshed tab from the previous one that has the same Player_Id.
- **Match_App**: The shared `AppDefinition` (package `@game2/match-app`) with the state and the actions `join`, `leave`, `hit` and `respawn`.
- **Match_State**: The state of the Match_App: the players of the room with health, alive flag, kills, deaths, spawn point index and times.
- **Match_Rules**: The numbers that the rules use: max health, damage, respawn delay, spawn protection, max players, player height and the spawn point list. They are part of `config/match.json` and `config/spawn-points.json`.
- **Rules_Fingerprint**: A SHA-256 hex digest of the canonical form of the Match_Rules. A player can only join when its fingerprint equals the server's.
- **Match_Server**: The Node program (package `@game2/match-server`) that runs the SyncEngine rooms and a WebSocket gateway on `localhost`.
- **Match_Session**: The port in `@game2/contracts` that the game uses to talk to the match: connection status, the Match_State view, pose and shot messages, hit reports and respawn requests.
- **Net_Client**: The adapter (package `@game2/net-client`) that implements Match_Session on top of SyncEngine's client.
- **Pose**: A sample of one player's body: position, velocity, yaw, pitch, grounded, firing, reloading and respawn count. Sent about 20 times per second over the ephemeral channel.
- **Pose_Channel**: The use of the ephemeral channel for Poses and Shot_Notices.
- **Shot_Notice**: A small ephemeral message that says "this player fired from here to there", used to draw bullet streaks, muzzle flashes and bullet marks on other screens.
- **Remote_Actor**: The `ActorFeed` implementation for another player. It builds `ActorSnapshot`s from interpolated Poses and the Match_State.
- **Actor_Registry**: The existing component that steps and draws every `ActorFeed`.
- **Hit_Claim**: The `hit` action a shooter submits when its own aim ray meets another player's drawn body.
- **Respawn_Delay**: The time between death and the earliest allowed respawn.
- **Spawn_Protection**: The time after a respawn during which a player cannot be hit.
- **Spawn_Point_List**: The list of valid ground positions (integer centimetres) in `config/spawn-points.json`.
- **Player_Panel**: The HUD block at the top left with the weapon image and the player's health.
- **Weapon_Registry**: `config/weapons.json`, the list of weapons with name and image source. Today it has one entry.
- **Offline_Mode**: The existing mode without a room in the URL: one local player and the NPC.
- **Match_Mode**: The new mode with a room in the URL.

### Match_Rules defaults

| Key | Default | Meaning |
|---|---|---|
| `maxHealth` | 100 | Health at join and at respawn |
| `bodyDamage` | 20 | Health taken by a body hit |
| `headMultiplier` | 2 | A head hit does `bodyDamage * headMultiplier` |
| `respawnDelayMs` | 3000 | Earliest respawn after death |
| `spawnProtectionMs` | 1500 | Time after a respawn during which hits are refused |
| `maxPlayers` | 8 | Most players in one room |
| `playerHeightMm` | 1800 | Height of every player, in millimetres |

### Network and client defaults (not part of the rules)

| Key | Default | Meaning |
|---|---|---|
| `poseHz` | 30 | Poses sent per second |
| `interpolationDelayMs` | 100 | Remote players are drawn this far in the past |
| `poseTimeoutMs` | 5000 | A remote player with no Pose for this long is hidden |
| `serverPort` | 8787 | WebSocket port of the Match_Server |
| `enemyHealthBars` | false | Whether the health bar over other players is drawn |

## Requirements

### Requirement 1: Workspace, SyncEngine dependency and package rules

**User Story:** As a developer, I want game2 to use SyncEngine as it is, with clear package boundaries, so that the multiplayer code stays small, swappable and does not copy engine code.

#### Acceptance Criteria

1. THE Game2_Workspace SHALL stay a separate pnpm workspace. THE new packages SHALL be `@game2/match-app`, `@game2/net-client` and `@game2/match-server`.
2. THE game2 packages SHALL depend on SyncEngine_Packages through `link:` paths to the repository root (for example `link:../../../packages/rooms`), SHALL NOT copy their source, and SHALL NOT add them to the game2 workspace file.
3. THE browser bundle SHALL import only browser-safe SyncEngine_Packages. THE Node-only packages (`@syncengine/rooms`, `@syncengine/gateway`, `@syncengine/engine`, `ws`) SHALL be imported only by `@game2/match-server`.
4. THE `@game2/match-app` package SHALL import only `@game2/contracts` (types and the tiny `Result` helpers), `@syncengine/contracts` (types), `@syncengine/canonical` (the canonical form and SHA-256, which are browser-safe) and the pinned schema library, and no DOM, Three.js, Rapier or Node module.
5. THE game code in `client-web` SHALL depend on the Match_Session port in `@game2/contracts`, not on `@syncengine/*`. ONLY the composition root (`main.ts`) MAY construct the Net_Client.
6. THE new third-party dependencies SHALL have exact pinned versions with no `^` or `~`. Looking them up with `pnpm view` and matching the versions the root workspace already pins (`ws` 8.22.1) SHALL be done in the scaffold task.
7. THE feature SHALL NOT hand-write general-purpose primitives. Ids SHALL come from `crypto.randomUUID()`, hashing from `@syncengine/canonical`, and WebSocket framing from the platform `WebSocket` and the `ws` library.
8. THE root `pnpm build` and `pnpm lint` of game2 SHALL pass, and `pnpm dev` SHALL build the SyncEngine_Packages when their `dist` is missing or stale, build the game2 libraries, start the Match_Server and start the Vite client.
9. THE first task SHALL be a spike that proves linking, building, bundling and type checking work (see design.md). The known obstacle is that `@syncengine/transport` exports its Node server adapter from the same entry point as its browser client adapter, and that adapter imports `node:crypto`. THE spike SHALL show that the Vite client still loads, using a Vite alias for `node:crypto` if needed, and SHALL NOT change any SyncEngine package.
10. IF the spike fails, THEN the work SHALL stop and the project owner SHALL be asked before any other task starts.

### Requirement 2: Rooms and joining by URL

**User Story:** As a player, I want to join a match by opening a URL with a room id, so that I can test with two browser tabs on my machine.

#### Acceptance Criteria

1. WHEN the page URL has a `room` parameter, THE Client SHALL start Match_Mode for that room. WHEN it has none, THE Client SHALL start Offline_Mode exactly as it works today.
2. THE Client SHALL accept the optional parameters `player` (a Player_Id) and `server` (a `ws://` or `wss://` URL). THE default server SHALL be `ws://<page host>:8787`.
3. THE Client SHALL check the `room` and `player` values against the allowed pattern (letters, digits, `_`, `-`; start with a letter or digit; at most 32 and 64 characters). IF a value is invalid, THEN THE Client SHALL show the reason on screen and SHALL NOT connect.
4. WHEN no `player` parameter is given, THE Client SHALL create a random Player_Id with `crypto.randomUUID()`, keep it in `sessionStorage`, and reuse it after a page refresh. A new tab SHALL get a new Player_Id.
5. THE Client SHALL create a new Session_Id on every page load.
6. WHEN two tabs open the same room, THE two players SHALL be in the same Match_Room and SHALL see each other. Tabs with different rooms SHALL NOT see each other.
7. THE Match_Server SHALL create a room when the first player joins it. No registration step SHALL be needed.
8. THE Client SHALL show the room id, the number of players and the connection status in a small chip at the top centre.

### Requirement 3: Shared match rules (Match_App)

**User Story:** As a developer, I want the facts that all players must agree on (who is in the room, health, deaths, respawns) in one deterministic rule set, so that every client and the server compute the same state from the log.

#### Acceptance Criteria

1. THE Match_App SHALL be an `AppDefinition` with `id` `game2-match`, an integer `version`, the actions `join`, `leave`, `hit` and `respawn`, and the initial state `{ players: {} }`.
2. THE `validate` and `apply` functions SHALL be pure and synchronous. THEY SHALL NOT read the wall clock, use unseeded randomness, use floating-point arithmetic, or do any I/O. THEY SHALL use `ctx.time` as the only time and `ctx.rng` as the only random source.
3. THE Match_State SHALL hold, for every player id: `health`, `alive`, `heightMm`, `kills`, `deaths`, `session`, `spawnIndex`, `spawnedAt`, `diedAt`, `killer` and `respawns`. All numbers SHALL be safe integers.
4. Player ids SHALL match `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`, so a key such as `__proto__` can never enter the state.
5. THE `join` action SHALL carry `session` and `fingerprint`. THE Match_App SHALL refuse a join whose fingerprint is not the Rules_Fingerprint, with a message that tells the player to restart the server and reload.
6. WHEN a player who is not in the state joins, THE Match_App SHALL refuse the join if the room already has `maxPlayers` players. OTHERWISE it SHALL add the player with full health, `alive` true, `heightMm` from the rules, 0 kills and deaths, `spawnedAt` set to `ctx.time` and a `spawnIndex` drawn with `ctx.rng` from the Spawn_Point_List.
7. WHEN a player who is already in the state joins again (for example after a refresh), THE Match_App SHALL keep its health, kills and deaths and replace its `session`.
8. THE `leave` action SHALL carry `session`. THE Match_App SHALL remove the player only when the session equals the stored one, so the late goodbye of an old page never removes a player who has already rejoined.
9. THE `hit` action SHALL carry `target` (a player id) and `part` (`head` or `body`). THE Match_App SHALL compute the damage from the rules and SHALL NOT take a damage value from the payload.
10. THE `respawn` action SHALL carry no data.
11. THE Match_App SHALL declare no conflict `paths`, so concurrent actions of different players never conflict.
12. IF an action is invalid, THEN THE Match_App SHALL return a rejection with a short reason, and the action SHALL NOT enter the log.
13. THE Match_App SHALL export `createMatchApp({ rules, hash })` and `rulesFingerprint(rules, hash)`, so the server and the clients build the same rules from the same config. THE fingerprint SHALL be computed once when the app is created, never inside `validate`.

### Requirement 4: Health, damage and hits

**User Story:** As a player, I want both players to start with 100 health and to lose health when shot, so that a fight has a winner.

#### Acceptance Criteria

1. WHEN a player joins or respawns, THE player's health SHALL be `maxHealth` (100).
2. WHEN a `hit` is accepted, THE target's health SHALL decrease by `bodyDamage` for a body hit and by `bodyDamage * headMultiplier` for a head hit, and SHALL NOT go below 0.
3. THE Match_App SHALL refuse a `hit` when the shooter is not in the room or is dead, when the target is not in the room or is dead, when the target is the shooter, or when `part` is not `head` or `body`.
4. THE Match_App SHALL refuse a `hit` on a target whose `spawnedAt + spawnProtectionMs` is later than `ctx.time`.
5. WHEN a hit takes the target's health to 0, THE Match_App SHALL set the target's `alive` to false, `diedAt` to `ctx.time` and `killer` to the shooter, add 1 to the target's `deaths` and add 1 to the shooter's `kills`, in that one action.
6. THE health of a player SHALL always be between 0 and `maxHealth`. A dead player SHALL have health 0, and an alive player SHALL have health above 0.
7. THE health bar floating over another player SHALL NOT be drawn in Match_Mode (the `enemyHealthBars` option is false). THE Client SHALL still read other players' health from the Match_State for rules and animation, never for display.

### Requirement 5: Death and respawn at a random place

**User Story:** As a player, I want a dead player to come back after a short wait at a random place, so that the fight goes on.

#### Acceptance Criteria

1. WHEN the local player's `alive` becomes false, THE Client SHALL stop reading the player's movement and fire input, hold the weapon, and show an overlay with the killer and a countdown to the respawn.
2. WHEN another player's `alive` becomes false, THE Remote_Actor SHALL play the death animation and the health bar SHALL stay hidden.
3. WHEN the Respawn_Delay has passed since `diedAt`, THE Client SHALL submit a `respawn` action for the local player. THE Match_App SHALL refuse a `respawn` for a player who is alive, or earlier than `diedAt + respawnDelayMs`.
4. WHEN a `respawn` is accepted, THE Match_App SHALL set health to `maxHealth`, `alive` to true, `diedAt` and `killer` to null, `spawnedAt` to `ctx.time`, add 1 to `respawns`, and draw a new `spawnIndex` with `ctx.rng` that differs from the previous one.
5. THE spawn point of a respawn SHALL be a pure function of the log (the entry's sequence number and the room id seed `ctx.rng`), so every client and a later replay agree on it.
6. WHEN the local player's `respawns` or `spawnIndex` changes, THE Client SHALL put the local simulation at the new spawn point (ground height from a downward ray, as the first spawn does), reset the weapon to a full magazine, turn the player toward the map centre, and hand the controls back.
7. THE Remote_Actor of a respawned player SHALL appear at the new place without sliding across the map (the Pose `respawns` counter changes).
8. WHEN the local player falls out of the map, THE local simulation SHALL put the player back at its current spawn point and SHALL NOT change health. (Health changes only through `hit` actions.)
9. THE Spawn_Point_List SHALL hold at least 16 points on open, walkable ground, generated by a repeatable tool from the terrain and the physics world, and SHALL be part of the Rules_Fingerprint.

### Requirement 6: Match_Server

**User Story:** As a developer, I want a small server I can start on localhost that hosts rooms, so that two browser tabs can play together.

#### Acceptance Criteria

1. THE Match_Server SHALL be a Node program that listens for WebSocket connections on `serverPort` (default 8787) on `localhost` and runs the Match_App in SyncEngine rooms through the SyncEngine gateway.
2. THE Match_Server SHALL receive everything it needs by injection (log store, clock, hash algorithm, transport, authenticator, ephemeral limits) from one composition function. It SHALL hold no module-level mutable state.
3. THE Match_Server SHALL use the in-memory log store, a clock that returns epoch milliseconds, and SHA-256 from `@syncengine/canonical`.
4. THE Match_Server SHALL authenticate a join from its credentials (the Player_Id and the Session_Id), SHALL refuse invalid ids and a missing credential, and SHALL give the role `member`.
5. THE Match_Server SHALL stamp the Player_Id into every ephemeral message it relays, replacing any value the sender wrote, so a player cannot send Poses or Shot_Notices in another player's name.
6. WHEN a connection closes, THE Match_Server SHALL submit a `leave` action for that player's Player_Id and Session_Id, so a closed tab removes the player from the room without any message from the page.
7. THE Match_Server SHALL set the ephemeral rate limit so that 30 Pose messages and 10 Shot_Notices per second per player pass, and the action rate limit so that 15 actions per second per player pass.
8. THE Match_Server SHALL keep the rooms isolated: the state, the ephemeral channel and the rate limit buckets of one room SHALL NOT be visible in another.
9. THE Match_Server SHALL log (to the console) when it starts, when a room opens, when a player joins or leaves, and when it refuses a join, with the room id and the Player_Id.
10. THE Match_Server SHALL stop cleanly on `SIGINT`: stop the gateway, close the rooms and the WebSocket server.

### Requirement 7: Pose streaming and presence

**User Story:** As a player, I want to see where the other players are and what they are doing, smoothly, without lag spikes.

#### Acceptance Criteria

1. WHILE the local player is alive and connected, THE Client SHALL send a Pose over the ephemeral channel `poseHz` times per second (default 30). WHILE the local player is dead, THE Client SHALL stop sending Poses.
2. A Pose SHALL contain the Player_Id (set again by the server), a per-sender sequence number, the sender's time in milliseconds, the position of the feet, the velocity, yaw, pitch, `grounded`, `firing`, `reloading` and the `respawns` counter.
3. THE Client SHALL treat every received message as untrusted. IF a message is not valid JSON of a known kind, has a missing or non-finite number, a position outside the map bounds plus a margin, or is larger than 512 bytes, THEN THE Client SHALL ignore it.
4. THE Client SHALL keep a per-player buffer of the most recent Poses, ordered by sequence number, and SHALL drop a Pose that is older than the newest one it holds.
5. THE Client SHALL draw a remote player at the interpolated state at least `interpolationDelayMs` (default 100 ms) in the past, between the two Poses around that time, on a curve that uses both Poses' velocities. The delay SHALL grow with the measured Pose interval and arrival jitter (at most 250 ms) and SHALL change slowly. Poses SHALL be placed on the receiver's clock by a smoothed offset, and the drawn state SHALL be sampled at every drawn frame. WHEN no newer Pose exists, THE Client SHALL extrapolate with the velocity for at most 100 ms, easing to a stop, and SHALL close the gap to the next real Pose over about 90 ms instead of in one frame.
6. WHEN a remote player's `respawns` counter changes between two Poses, THE Client SHALL NOT interpolate between them.
7. WHEN a player is in the Match_State and no Pose has arrived yet, THE Client SHALL NOT draw it. WHEN no Pose has arrived for `poseTimeoutMs`, THE Client SHALL hide it again.
8. WHEN a player leaves the Match_State, THE Client SHALL remove its Remote_Actor and free its buffers.
9. THE time of a received Pose SHALL be measured with the receiver's own clock for display. THE sender's clock SHALL only be used to order and space Poses, never to compare with the receiver's time.

### Requirement 8: Remote players on screen

**User Story:** As a player, I want other players to look like the NPC soldier, so that the game feels the same whether I fight the NPC or a person.

#### Acceptance Criteria

1. THE Remote_Actor SHALL implement `ActorFeed`. THE Actor_Registry, the character view, the rifle, the aim solver, the animations, the muzzle flash and the shot streaks SHALL work for it without any change to their interfaces.
2. THE Remote_Actor SHALL produce an `ActorSnapshot` from the interpolated Pose (position, velocity, yaw, pitch, grounded, firing, reloading, respawns) and from the Match_State (health, alive, height from `heightMm`).
3. WHEN a remote player fires, THE Client SHALL receive a Shot_Notice and SHALL draw the muzzle flash on that player's rifle, a bullet streak from the rifle's muzzle to the end point of the shot, and a bullet mark when the shot hit the terrain.
4. THE `firing` flag of the Pose SHALL drive the firing pose of the upper body. THE aim solver SHALL turn the rifle along the remote player's yaw and pitch.
5. WHEN a Match_State change shows a remote player's health going down, dying or respawning, THE Remote_Actor SHALL emit the `damaged`, `died` and `respawned` events, so the same code paths run as for the NPC.
6. THE local player SHALL NOT have a Remote_Actor. THE local player SHALL stay first person.
7. THE view of a remote player SHALL scale with the `height` in its snapshot (`heightMm / 1000`), so a different height in the rules changes every player's size without a code change.

### Requirement 9: Shooting and hit claims

**User Story:** As a player, I want my shots to hurt the player I hit, and to see a hit marker, so that fighting works the way it does against the NPC.

#### Acceptance Criteria

1. WHEN the local player fires, THE Client SHALL cast the shot ray against the terrain and against the drawn bodies of the remote players (the existing hit test, scaled to each player's height) and take the nearest hit.
2. WHEN the nearest hit is a remote player, THE Client SHALL submit a `hit` action through the Remote_Actor's `reportHit` (target, part) and SHALL flash the hit marker when the server accepts it.
3. WHEN the nearest hit is the terrain, THE Client SHALL draw the bullet mark locally.
4. WHEN the local player fires, THE Client SHALL send a Shot_Notice with the origin, the end point and, for a terrain hit, the surface normal. The local first-person effects (recoil, flash) SHALL stay as they are.
5. THE shooter's client SHALL decide whether a shot hit (it sees what it hits). THE Match_Server and the rules SHALL check only the state-based conditions of Requirement 4, not the geometry.
6. WHEN the server refuses a `hit` (for example the target is already dead or protected), THE Client SHALL show no hit marker and SHALL NOT retry.
7. THE health change of the local player caused by another player's `hit` SHALL arrive only through the Match_State.

### Requirement 10: HUD

**User Story:** As a player, I want to see my gun and my health at the top left, and nothing about the other player's health.

#### Acceptance Criteria

1. THE Player_Panel SHALL sit at the top left of the screen and show an image of the current weapon above or beside the player's own health (a number and a bar).
2. THE weapon image SHALL come from the Weapon_Registry. FOR the M16 the image SHALL be rendered once at start from the M16 model that the NPC already uses, from the side with a transparent background, so no new image file is needed. A registry entry MAY name an image file instead.
3. THE Weapon_Registry SHALL hold the weapon id, name and image source, and the Client SHALL read the current weapon from it. Adding a weapon later SHALL need a registry entry and a model, not a change to the Player_Panel code.
4. THE health display SHALL follow the local player's health in the Match_State, turn from green to yellow to red as it falls, and read 0 while dead.
5. WHEN the local player's health goes down, THE Client SHALL flash the screen edge red for about 200 ms.
6. THE debug panel (F3) SHALL move below the Player_Panel so the two do not overlap.
7. THE NPC panel (health and respawn button) SHALL NOT appear in Match_Mode.
8. THE Client SHALL show the connection status (connecting, connected, reconnecting, failed) in the chip at the top centre, and a clear full-screen message when the join is refused (rules mismatch, room full, server not reachable).

### Requirement 11: Connection loss and recovery

**User Story:** As a player, I want the game to cope with a short network drop or a page refresh without breaking the match.

#### Acceptance Criteria

1. WHEN the connection to the Match_Server drops, THE Net_Client SHALL reconnect with SyncEngine's backoff and SHALL catch up the log from the last sequence number it holds.
2. WHILE the connection is down, THE Client SHALL keep running the local simulation, SHALL stop sending Poses, and SHALL show "reconnecting".
3. WHEN the connection is back and the local player is not in the Match_State (the server removed it when the old connection closed), THE Client SHALL submit a `join` action again.
4. WHEN the page is refreshed, THE Client SHALL rejoin with the same Player_Id and a new Session_Id, and the old page's late `leave` SHALL NOT remove it (Requirement 3.8).
5. IF the server answers a join with "lastSeq is beyond head" (the server was restarted and its in-memory log is gone), THEN THE Client SHALL show "the server was restarted, reload the page" and SHALL stop reconnecting.
6. THE Client SHALL close the connection and stop sending when the page is hidden for good (`pagehide`).

### Requirement 12: Offline mode stays

**User Story:** As a developer, I want the single-player NPC mode to keep working, so that I can still test movement and combat without a server.

#### Acceptance Criteria

1. WHEN no `room` parameter is given, THE Client SHALL behave as it did before this feature: one player and the NPC, the NPC panel, the N key, and no network code running.
2. THE game loop SHALL select the mode at start (Offline_Mode or Match_Mode) and SHALL share the loop, the input, the camera, the weapon, the HUD, the actor registry and the shot code between them.
3. THE NPC SHALL NOT exist in Match_Mode.
4. THE code of both modes SHALL put other characters into the Actor_Registry only through `ActorFeed`, so neither mode has special cases in the drawing or hit code.

### Requirement 13: Configuration

**User Story:** As a developer, I want the match numbers in config files, so that I can tune them without editing code.

#### Acceptance Criteria

1. THE file `config/match.json` SHALL hold the sections `rules` (the Match_Rules numbers), `net` (`poseHz`, `interpolationDelayMs`, `poseTimeoutMs`), `server` (`port`, `maxRooms`) and `ui` (`enemyHealthBars`).
2. THE file `config/spawn-points.json` SHALL hold the Spawn_Point_List as integer centimetres `{ "x": 6000, "z": 3000 }`. Rules SHALL use only the list length and its identity (through the fingerprint), never floating-point maths on the points.
3. THE file `config/weapons.json` SHALL hold the Weapon_Registry and the id of the default weapon.
4. THE Client and the Match_Server SHALL validate the files at start with the pinned schema library, and SHALL report every wrong key by name. The Client SHALL show the errors on screen. The server SHALL print them and exit.
5. WHEN the `rules` section or the Spawn_Point_List changes, THE Rules_Fingerprint SHALL change, and the server and every page SHALL be restarted or reloaded before they can play together (a mismatch is refused, Requirement 3.5).
6. WHEN the Match_Rules change in meaning (not only in a number), THE `version` of the Match_App SHALL be increased.
7. THE `net` and `ui` sections SHALL NOT be part of the fingerprint, so they can differ between machines.
8. THE height of every player SHALL be configured only by `rules.playerHeightMm`.

### Requirement 14: Scalability, isolation and the path to more

**User Story:** As the project owner, I want the multiplayer code to follow the project principles, so that more players, more rooms or a stronger server model can come later without a rewrite.

#### Acceptance Criteria

1. THE state of a match SHALL live in its SyncEngine room. THE Match_Server SHALL keep no match state of its own besides the connection to player map (needed to log `leave`).
2. THE log store, clock, hash algorithm, transport, authenticator and scheduler SHALL be injected in the Match_Server and in the Net_Client. THE feature SHALL add no module-level mutable singleton.
3. THE per-remote-player buffers SHALL be owned by their Remote_Actor and SHALL be freed when the player leaves. THE per-frame code SHALL NOT allocate per player beyond the snapshot it returns.
4. THE number of players in a room SHALL be limited by `maxPlayers`, and the number of open rooms by `server.maxRooms`.
5. THE Pose and Shot_Notice formats SHALL carry a `v` (format version) field. WHEN either changes, THE version SHALL be increased, and a receiver SHALL ignore a version it does not know.
6. THE design SHALL keep these seams open, without building them now: server-side checking of hits and movement (the Match_Server could run `@game2/sim` and the physics world per room), a per-room store such as `@syncengine/persistence-sqlite`, and a different transport.
7. THE `hit` action SHALL be the only way health changes, so a stronger authority model can replace the client's claim without changing the state, the HUD or the views.

### Requirement 15: Trust model and input safety

**User Story:** As the project owner, I want the limits of the trust model written down and the cheap protections in place, so that I know what is and is not protected.

#### Acceptance Criteria

1. THE spec and the README SHALL state that movement, aim and hit geometry are decided by each client, that a modified client can cheat, and that this is accepted for the localhost phase.
2. THE Match_Server SHALL set the actor of every action from the authenticated identity (SyncEngine's gateway does this) and SHALL set the Player_Id of every ephemeral message (Requirement 6.5).
3. THE Match_App SHALL refuse every action that is not allowed by the rules, so a client can only change the state in the ways the rules offer: it cannot set health, kills or another player's state directly.
4. THE rate limits of Requirement 6.7 SHALL bound the load one client can put on the server and on the other clients.
5. THE Client SHALL validate every received value before it reaches a Three.js object or the simulation (Requirement 7.3), and SHALL cap the number of remote players it draws at `maxPlayers`.
6. THE Client SHALL NOT use `innerHTML` with any received string. IF it shows a received Player_Id, THEN it SHALL set it as text.

### Requirement 16: Verification

**User Story:** As the project owner, I want to test the multiplayer behaviour by hand and have it checked in a real browser, so that I trust it without a large test suite.

#### Acceptance Criteria

1. THE work SHALL include a manual test list in README.md that covers: two tabs join the same room and see each other, movement is smooth, shots show streaks and flashes, a hit lowers health and shows the marker, the other player's health bar is not drawn, death and respawn at a different place, a refresh rejoins, a closed tab removes the player, and a different room is isolated.
2. THE agent that implements the feature SHALL run that list in a real browser with two tabs (Playwright), and SHALL report which steps passed and which could not be checked.
3. Automated tests SHALL be few. THE following MAY be written as optional tasks: the Match_App invariants (health bounds, kill accounting, respawn rules, determinism) and the Pose interpolation buffer.
4. THE final check SHALL run `pnpm build` and `pnpm lint` for game2 and the root SyncEngine build, and SHALL confirm that the SyncEngine source and the `assets/` folder are unchanged (`git status` shows no change there).
