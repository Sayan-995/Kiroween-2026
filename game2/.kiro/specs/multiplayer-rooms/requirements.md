# Requirements Document

## Introduction

This spec turns the solo match into the 1 to 4 player game: rooms with a capacity of four, private and public matchmaking, late joining during exploration, reconnecting to the same character, and AI takeover of disconnected characters. It follows "Party size" and "Matchmaking rules" in #[[file:game2/docs/game-design.md]].

The rules engine from `expedition-core` is deterministic and its Event_Log is the source of truth, so networking adds an authoritative server, a transport and client prediction. The rules do not change. The server runs the same packages in Node: `sim`, `physics-rapier`, `terrain-assets`, `expedition` and the modules.

Out of scope: voice chat, accounts beyond a display name, cross-region hosting and anti-cheat beyond server authority.

## Glossary

- **Game_Server**: A Node process that hosts Rooms. New package `@game2/server`.
- **Room**: One Match on the Game_Server with its own PhysicsWorld, Player_Sims, Expedition_Engine and Log_Store, and up to four Seats.
- **Seat**: A place in the Room's party, bound to a Party_Member id. A Seat is `human`, `ai-controlled` (a disconnected human driven by the Companion_Controller) or `companion`.
- **Transport**: The port in `contracts` for sending and receiving messages between a client and the Game_Server. The first adapter uses WebSocket through a maintained library pinned to an exact version. Framing is not hand-written.
- **Wire_Message**: A versioned message (`wireFormatVersion`) encoded with a maintained library (for example MessagePack or JSON). Rule numbers stay integers; floats appear only in movement inputs and corrections.
- **Client_Prediction**: The client running its own Player_Sim ahead of the server and correcting to the server's state.
- **Private_Room**: A Room joined by a room code.
- **Public_Queue**: Matchmaking that fills Rooms with strangers.
- **Join_Window**: The time when late joining is allowed: from the Room's start until the `vault` Phase.
- **Reconnect_Window**: How long a disconnected player's Seat is kept for them (default 5 minutes).
- **Room_Snapshot**: The Event_Log so far, sent to a joining or reconnecting client, which replays it to build the state.

## Requirements

### Requirement 1: Server authority

**User Story:** As a player, I want one shared truth for the match, so that we all see the same island.

#### Acceptance Criteria

1. THE Game_Server SHALL run the Player_Sim of every human Seat, the PhysicsWorld and the Expedition_Engine for each Room at the fixed step.
2. CLIENTS SHALL send Input_Frames (one per Fixed_Step, with the tick they are for) and Commands. THE Game_Server SHALL build the Pose_Samples from its own Player_Sims.
3. THE Game_Server SHALL send each client the Tick_Records (poses, accepted Commands, events) and the Rejections of its own Commands.
4. EACH client SHALL apply Tick_Records with `replay`-style reducers, so that its Match_State equals the server's. Every 300 ticks, the server SHALL send its State_Hash, and a client whose hash differs SHALL request a Room_Snapshot.
5. THE Game_Server SHALL validate every Input_Frame (axes in range, finite yaw) and SHALL drop invalid ones without logging them.
6. INFO_SPLIT clue content (`puzzles-clues`) SHALL be sent only to the member it belongs to.

### Requirement 2: Client prediction

**User Story:** As a player, I want my own movement to feel instant online, so that the game plays like the solo version.

#### Acceptance Criteria

1. THE client SHALL predict its own Player_Sim from its Input_Frames and SHALL keep the unacknowledged inputs.
2. WHEN a server Pose_Sample for the client's member arrives, THE client SHALL reset to it and re-apply the unacknowledged inputs, and SHALL smooth any visible correction over at most 100 ms.
3. OTHER members SHALL be drawn interpolated 100 ms behind the newest server pose.
4. Rule effects (pick-ups, doors, traps) SHALL be shown when the server's events arrive, not predicted, except for UI feedback such as the Hold_Action ring.

### Requirement 3: Rooms

**User Story:** As a host, I want rooms that are isolated and limited to four, so that the game stays balanced.

#### Acceptance Criteria

1. A Room SHALL have at most four Seats. A Room SHALL be able to start with one to four humans (Private_Room) and SHALL fill missing Seats as the party size rules say (one Companion in a solo Room).
2. Rooms SHALL share no mutable state. THE Game_Server SHALL receive its Transport, Log_Store factory, PhysicsWorld factory and Clock through injection.
3. THE Game_Server SHALL host several Rooms in one process. A test SHALL run 8 Rooms of four simulated clients and report the tick time per Room.
4. A Room SHALL end and free its resources when its match ends and every client has left, or after 2 minutes without humans.

### Requirement 4: Matchmaking

**User Story:** As a player, I want to find a party quickly, so that I spend my time playing.

#### Acceptance Criteria

1. Private_Rooms SHALL be created with a short room code and SHALL start when the host chooses, with one to four humans.
2. THE Public_Queue SHALL prefer filling Rooms to four. AFTER a waiting period (default 90 seconds), a Room with two or three humans SHALL start.
3. A single player in the Public_Queue SHALL be offered a solo match with the Companion after the waiting period.

### Requirement 5: Late join

**User Story:** As a player, I want to join friends who already started, so that I do not have to wait for the next match.

#### Acceptance Criteria

1. WHILE the Join_Window is open and a Seat is free, a player SHALL be able to join a running Room.
2. THE joining player SHALL choose a Role from the free Roles, SHALL receive the Room_Snapshot, and SHALL spawn at the camp.
3. A late join SHALL be a Command (`core/member-joined`) in the Event_Log. The Kit_Plan and inactive Puzzle Variants MAY update for the new party size (`party-roles`, `puzzles-clues`). Active Puzzles SHALL NOT change.
4. WHEN the `vault` Phase starts, THE Join_Window SHALL close and the Room SHALL be removed from the Public_Queue.
5. A Companion in a solo Room SHALL leave the party (walking back to camp) when a second human joins, unless the host keeps it.

### Requirement 6: Disconnect and reconnect

**User Story:** As a player, I want to come back to my own character after a dropped connection, so that I do not lose progress.

#### Acceptance Criteria

1. WHEN a client disconnects, THE Game_Server SHALL mark its Seat `ai-controlled` at the next tick, and the Companion_Controller SHALL drive that member (`ai-companion` Requirement 5).
2. Puzzles and Traps that needed the member SHALL apply their Fallbacks.
3. WHEN the same player reconnects within the Reconnect_Window (identified by a Seat token issued at join), THE player SHALL get the same Seat, Role, Inventory and condition back, after replaying the Room_Snapshot.
4. AFTER the Reconnect_Window, THE Seat SHALL stay `ai-controlled` for the rest of the match, or SHALL become free for a late join while the Join_Window is open.
5. Seat tokens SHALL be random values from a maintained library (or `crypto.randomUUID`), SHALL be checked in constant time, and SHALL NOT be logged.

### Requirement 7: Communication

**User Story:** As a party, I want to point things out to each other, so that we can coordinate without voice chat.

#### Acceptance Criteria

1. Members SHALL be able to ping a point with the middle mouse button. Pings SHALL appear for all members for 5 seconds.
2. A text chat SHALL be available in the Journal. Messages SHALL be limited to 200 characters, rate-limited, and shown with the sender's name.
3. THE "radio" from the design SHALL be the chat and pings in the MVP.

### Requirement 8: Verification

**User Story:** As a developer, I want networked play tested, so that rooms are reliable.

#### Acceptance Criteria

1. Tests with simulated clients over the Transport SHALL show that every client's State_Hash matches the server's after 3,600 ticks with random inputs, latency and packet reordering.
2. Tests SHALL cover late join before the vault, refused join after it, disconnect with AI takeover, and reconnect within and after the Reconnect_Window.
3. Tests SHALL show that an invalid Input_Frame or Command from a client never reaches the Event_Log.
4. A browser check SHALL run two browser windows in one Private_Room and show both players moving, picking up an Item, and the second window closing and reconnecting.

## Open Points

- The repository root has a `syncengine-core` spec. The owner decides whether Rooms use SyncEngine for the log and transport, or this standalone server. The `shooter-roam-terrain` spec declared no SyncEngine dependency for `game2`; this spec keeps that until the owner decides.
- Hosting (where the Game_Server runs) is not decided.
