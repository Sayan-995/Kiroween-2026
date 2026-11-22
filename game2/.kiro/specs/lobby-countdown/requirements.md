# Requirements Document

## Introduction

This feature adds a lobby in front of the existing multiplayer match (spec `multiplayer-match`). A player creates a room and gets a short room code. Friends type the code and join the lobby. A 3 minute countdown starts when the room is created. When it ends, every player in the lobby spawns at a random place on the island at the same moment, at least 20 m from every other player, and the match begins. Nobody can join after that.

This is the first piece of the battle royale. It builds on what exists: the `Match_App` rules, the `Match_Server`, the `Net_Client`, `Match_Mode`, the pose channel, the spawn point list and the HUD. Shooting, damage and respawn keep working as they do today.

Decisions made with the project owner:

| Question | Decision |
|---|---|
| When does the countdown start? | When the room is created. |
| Can the host start early? | No. Every match starts when the countdown ends. |
| Fewer than two players when the countdown ends? | The match starts anyway (makes testing easy). |
| Most players per room | 16 |
| Joining after the match started | Refused, with "match already started". |
| Spawning | Random spawn points chosen by the rules, at least 20 m apart. |
| Where it runs | One PC with several tabs, and other PCs on the same local network. |

Out of scope (next pieces): last-player-standing, elimination instead of respawn, a shrinking zone, a kill feed, a results screen, rematch, accounts, matchmaking, play over the internet, keeping rooms after a server restart, and the soldier-eagle transformation in a match.

### Changes on `main` this spec accounts for

PR #20 (`fe2e191`, soldier-eagle transformation, spec `transformation`) landed after this spec was first written. What it means here:

- `Match_Mode` sets `formsEnabled: false`, so in a match every player stays the soldier and T does nothing. This feature keeps that. Sending the form and motion over the pose channel and adding a `transform` rule is its own later piece; the `transformation` spec already prepared `ActorSnapshot.form` and `motion` for it.
- `ModeContext.sim` is now a `FormedPlayerSim`, and `GameMode` has `formsEnabled`, `onTransformResult` and `keyHint`. The lobby code goes through those, not around them.
- Offline_Mode now adds the local player to the actor registry (`createLocalPlayerFeed`) so the eagle can be drawn. "Practice offline" starts that mode unchanged.
- The asset step copies new files (eagle, transformation sky). Run `pnpm assets:prepare` again after pulling.

## Glossary

- **Room_Code**: A 6 character code that names a room, made of capital letters and digits that are easy to read aloud (no `0`, `O`, `1`, `I`, `L`). It is the SyncEngine room id.
- **Host**: The player who created the room. The Host has no extra powers in this feature; the word is used only to describe who created it.
- **Lobby**: The phase of a room from its creation until `startsAt`. Players can join and leave.
- **Lobby_Duration**: The length of the Lobby, `lobbyDurationMs` in the rules. Default 180000 (3 minutes; was 60000).
- **Match_Phase**: The phase from `startsAt` on. No new player can join.
- **startsAt**: The logical time (server epoch milliseconds, `ctx.time`) when the Lobby ends: creation time plus Lobby_Duration.
- **Server_Clock_Offset**: The client's estimate of the difference between the server clock and its own clock, used only to show the countdown and to start the match on screen.
- **Lobby_Screen**: The full-screen page shown during the Lobby: the Room_Code, the player list and the countdown.
- **Start_Screen**: The first page with no room: a name field and the buttons "Create room", "Join with code" and "Practice offline".
- **Display_Name**: A name the player types, shown in the Lobby and over the player's character. 1 to 16 characters.
- **Min_Spawn_Distance**: `minSpawnDistanceCm` in the rules. Default 2000 (20 m).
- Other terms (`Match_App`, `Match_State`, `Match_Server`, `Net_Client`, `Match_Mode`, `Offline_Mode`, `Spawn_Point_List`, `Rules_Fingerprint`, `Pose`) are defined in `multiplayer-match/requirements.md`.

### New rule defaults

| Key | Default | Meaning |
|---|---|---|
| `lobbyDurationMs` | 180000 | Length of the Lobby |
| `maxPlayers` | 16 | Most players in one room (was 8) |
| `minSpawnDistanceCm` | 2000 | Least distance between two start spawn points |

## Requirements

### Requirement 1: Start screen

**User Story:** As a player, I want a first screen where I type my name and choose to create a room, join one or practise alone, so that I do not have to edit the page address.

#### Acceptance Criteria

1. WHEN the page opens with no `room` parameter, THE Client SHALL show the Start_Screen.
2. THE Start_Screen SHALL have a Display_Name field, a "Create room" button, a Room_Code field with a "Join" button, and a "Practice offline" button.
3. THE Client SHALL remember the last Display_Name in `localStorage` and fill the field with it.
4. IF the Display_Name is empty, longer than 16 characters, or has characters other than letters, digits, spaces, `_` and `-`, THEN THE Client SHALL show the reason next to the field and SHALL NOT create or join.
5. THE Room_Code field SHALL turn what is typed into capital letters, ignore spaces, and accept only a valid Room_Code before "Join" is enabled.
6. WHEN "Practice offline" is pressed, THE Client SHALL start Offline_Mode exactly as it works today.
7. WHEN "Create room" or "Join" succeeds, THE Client SHALL change the page address to `?room=<code>` without reloading, so a refresh puts the player back in the same room.
8. WHEN the page opens with a `room` parameter and a remembered Display_Name, THE Client SHALL join that room directly. WITHOUT a remembered name it SHALL show the Start_Screen with the code already filled in.

### Requirement 2: Creating a room

**User Story:** As a player, I want to create a room and get a short code, so that I can tell my friends which room to join.

#### Acceptance Criteria

1. WHEN "Create room" is pressed, THE Client SHALL make a new Room_Code from a cryptographic random source through a pinned id library, and SHALL submit a `join` action with `mode: 'create'`, the Session_Id, the Rules_Fingerprint and the Display_Name.
2. THE Match_App SHALL accept a create only when the room has not been created yet. IT SHALL then record `createdAt = ctx.time`, `startsAt = ctx.time + lobbyDurationMs` and the Host, and add the Host as the first player.
3. IF the room was already created (the code is taken), THEN THE Match_App SHALL refuse with "code in use", and THE Client SHALL make a new code and try again, at most 5 times.
4. THE Match_Server SHALL NOT need any change to create a room; SyncEngine opens a room on the first connection and the `Match_App` decides whether it has been created.

### Requirement 3: Joining a room with a code

**User Story:** As a player, I want to type the code my friend gave me and get into the same lobby.

#### Acceptance Criteria

1. WHEN "Join" is pressed, THE Client SHALL connect to the room named by the Room_Code and submit a `join` action with `mode: 'join'`, the Session_Id, the Rules_Fingerprint and the Display_Name.
2. IF the room has not been created, THEN THE Match_App SHALL refuse with "no room with this code", and THE Client SHALL show that on the Start_Screen.
3. IF a new player joins at or after `startsAt`, THEN THE Match_App SHALL refuse with "match already started", and THE Client SHALL show that on the Start_Screen.
4. IF a new player joins when the room has `maxPlayers` players, THEN THE Match_App SHALL refuse with "room is full".
5. WHEN a player who is already in the state joins again (a page refresh or a reconnect), THE Match_App SHALL accept it in either phase and keep the player's spawn point, health, kills and deaths, as it does today.
6. THE Display_Name SHALL be checked by the action schema with the same rules as Requirement 1.4. Two players MAY have the same Display_Name.

### Requirement 4: Lobby screen and countdown

**User Story:** As a player in the lobby, I want to see the room code, who is in, and how long until the match starts.

#### Acceptance Criteria

1. WHILE the room is in the Lobby, THE Client SHALL show the Lobby_Screen with the Room_Code in large letters, a "Copy code" button, the list of Display_Names in join order with the Host marked, the player count out of `maxPlayers`, and the seconds left.
2. THE seconds left SHALL be `startsAt` minus the estimated server time, rounded up, and SHALL never be shown below 0.
3. THE Client SHALL estimate the Server_Clock_Offset when its own join is applied: the `joinedAt` (`ctx.time`) of its player in the state minus the local clock at that moment. THE Client SHALL NOT use the server clock for anything but the countdown and the moment it leaves the Lobby_Screen.
4. WHEN a player joins or leaves during the Lobby, THE player list SHALL update.
5. WHILE the Lobby lasts, THE game world SHALL load behind the Lobby_Screen, THE local player SHALL NOT move or shoot, and THE Client SHALL NOT send Poses.
6. THE Lobby_Screen SHALL have a "Leave" button that closes the connection and goes back to the Start_Screen.
7. All names SHALL be set as text, never as HTML.

### Requirement 5: Match start and spawning

**User Story:** As a player, I want everyone to appear on the island at the same time, at random places that are not right next to each other, so that the fight starts fair.

#### Acceptance Criteria

1. WHEN a new player joins, THE Match_App SHALL give it a spawn point index with `ctx.rng`, chosen from the points that no other player in the room holds.
2. THE Match_App SHALL set every player's `spawnedAt` to `startsAt`, so the existing spawn protection counts from the match start.
3. THE rules config SHALL be refused at load time when the Spawn_Point_List has fewer points than `maxPlayers`, or when two points are closer than `minSpawnDistanceCm`, so that any set of distinct points keeps every player at least 20 m apart. The check SHALL use integer arithmetic on the centimetre values.
4. WHEN the estimated server time reaches `startsAt`, THE Client SHALL hide the Lobby_Screen, put the local player at its spawn point, give back the controls and start sending Poses.
5. THE Match_App SHALL refuse `hit` and `respawn` actions before `startsAt`.
6. WHEN a player leaves during the Lobby, THE Match_App SHALL remove it, and its spawn point becomes free for a later joiner.
7. THE spawn points, the start time and the refusals SHALL be pure functions of the log, so every client and a replay agree.
8. THE Match_App `version` SHALL increase, and the new rule keys SHALL be part of the Rules_Fingerprint.

### Requirement 6: During the match

**User Story:** As a player, I want the match to work as it does today once it has started.

#### Acceptance Criteria

1. FROM `startsAt` on, shooting, hits, damage, death and respawn SHALL work as in `multiplayer-match`.
2. THE room chip at the top centre SHALL show the Room_Code and the player count.
3. THE Display_Name SHALL be shown on the nameplate over each remote player instead of the player id.
4. WHEN a player refreshes the page during the match, THE player SHALL come back at its current place in the rules (its spawn point after a respawn) without the Lobby_Screen.

### Requirement 7: Playing on a local network

**User Story:** As a player, I want friends on the same Wi-Fi to join my room from their own PCs.

#### Acceptance Criteria

1. THE Match_Server SHALL listen on the address set by `server.host` in `config/match.json`. The default SHALL be `0.0.0.0` so other PCs on the network can connect.
2. THE Vite dev server SHALL listen on the local network too, and THE `pnpm dev` output SHALL show the network address to open on other PCs.
3. THE default server address in the Client SHALL be `ws://<page host>:<port>`, so a page opened from another PC connects to the PC that runs the server.
4. THE README SHALL explain how to play on a local network, including allowing ports 5173 and 8787 through the Windows firewall.

### Requirement 8: Project rules

**User Story:** As the project owner, I want the lobby to follow the project principles.

#### Acceptance Criteria

1. THE Lobby rules SHALL live in the `Match_App` and SHALL be deterministic: integers only, `ctx.time` and `ctx.rng` only, no wall clock, no I/O.
2. THE Match_Server SHALL keep no lobby state and SHALL run no timer for the lobby. The phase SHALL be derived from `ctx.time` and `startsAt`.
3. THE Start_Screen and Lobby_Screen SHALL depend on the `Match_Session` port, not on `@syncengine/*`.
4. THE new third-party dependency for the Room_Code SHALL have an exact pinned version.
5. No SyncEngine package (`../packages/*`, `../modules/*`) and nothing under `assets/` SHALL change.
6. Offline_Mode SHALL keep working at every step, including the transformation (T) against the NPC.
6a. IN Match_Mode, `formsEnabled` SHALL stay false. This feature SHALL NOT change the `forms`, `creatures` or transformation code.
7. `pnpm build`, `pnpm lint` and `pnpm match-smoke` SHALL pass, and the smoke script SHALL check create, join, "no room with this code", "match already started", "room is full", distinct spawn points, and hits refused before `startsAt`.
8. THE feature SHALL be checked in a real browser with two tabs: create, join with the code, see each other in the Lobby list, the countdown ends in both tabs within one second of each other, both spawn and see each other move, and a third tab is refused after the start.
