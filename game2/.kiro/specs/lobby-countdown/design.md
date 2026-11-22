# Design Document: Lobby and Countdown

## Overview

The lobby is a phase of the existing match room, not a new service. The `Match_App` learns three things: a room is created once, it has a start time, and new players may join only before that time. Everything else follows from those facts and from `ctx.time`:

```
create ──► Lobby (createdAt .. startsAt) ──► Match (startsAt ..)
            join / leave allowed              rejoin only, hits and respawns allowed
            hits and respawns refused         new joins refused
```

The server runs no timer. The phase at any log entry is `ctx.time < startsAt ? lobby : match`, so the server, every client and a replay agree on it. The clients only need an estimate of the server clock to draw the countdown and to leave the lobby screen at the right moment.

Builds on spec `multiplayer-match` (rules, server, net client, match mode) and keeps spec `transformation` untouched (forms stay off in a match).

## Architecture

```mermaid
flowchart LR
  subgraph client-web
    SS[Start_Screen] -->|StartChoice| MAIN[main.ts composition root]
    MAIN --> JOIN[joinRoom: create with retry / join]
    JOIN --> NC[Net_Client]
    MAIN --> LS[Lobby_Screen]
    MAIN --> MM[Match_Mode]
    LS -->|MatchSession port| NC
    MM -->|MatchSession port| NC
  end
  NC -->|ws join/hit/respawn + poses| GW[Match_Server gateway]
  GW --> APP[Match_App rules v2]
```

Files that change or are added:

| Package | File | Change |
|---|---|---|
| `match-app` | `rules.ts` | `lobbyDurationMs`, `minSpawnDistanceCm`, `maxPlayers` 16; spacing and count checks; fingerprint keys |
| `match-app` | `state.ts` | `room`, player `name`, `order`, `lastJoinAt`; new join payload |
| `match-app` | `actions.ts` | join schema with `mode` and `name` |
| `match-app` | `app.ts` | create/join rules, free spawn points, phase checks, `MATCH_APP_VERSION = 2` |
| `match-app` | `refusals.ts` (new) | the refusal messages as exported constants |
| `match-app` | `config.ts` | `server.host` |
| `contracts` | `match.ts` | `MatchRoomView`, player `name` and `order`, `MatchSession.serverNow()` |
| `net-client` | `net-client.ts` | `intent` and `name` deps, view of the room, server clock estimate, idempotent `start` |
| `match-server` | `main.ts` | listen on `server.host` |
| `match-smoke` | smoke script | the new checks |
| `client-web` | `start/start-screen.ts` (new) | the first page |
| `client-web` | `start/room-code.ts` (new) | code alphabet, pattern, `newRoomCode` on `nanoid` |
| `client-web` | `start/join-room.ts` (new) | connect, wait for the join, retry on "code in use" |
| `client-web` | `hud/lobby-screen.ts` (new) | code, list, countdown, leave |
| `client-web` | `modes/match-mode.ts` | lobby phase: lock controls, no poses, spawn at start |
| `client-web` | `view/character/nameplate.ts`, `actor-view.ts`, `actors/*` | optional name label |
| `client-web` | `main.ts`, `url-params.ts` | new flow; default server from the page host |
| `client-web` | `vite.config.ts` | `server.host: true` |
| `config` | `match.json` | new keys |

## Match_App (rules, version 2)

### Rules

```ts
interface MatchRules {
  // existing keys ...
  readonly maxPlayers: number;          // default 16, 1..32
  readonly lobbyDurationMs: number;     // default 180000 (3 min), 1000..600000
  readonly minSpawnDistanceCm: number;  // default 2000, 0..100000
  readonly spawnPoints: readonly SpawnPoint[];
}
```

`validateMatchRules` adds two checks after the schema (both report a named key):

- `spawnPoints`: length must be at least `maxPlayers` ("needs at least N points for maxPlayers N").
- `spawnPoints`: for every pair, `dx*dx + dz*dz >= minSpawnDistanceCm * minSpawnDistanceCm`, integer arithmetic. Coordinates are bounded to ±1,000,000 cm, so the largest square sum is 8·10¹², below 2⁵³. The message names the two indices and their distance in metres.

The current 24 points are at least 53.85 m apart, so they pass with 20 m and 16 players.

`rulesFingerprint` adds `lobbyDurationMs` and `minSpawnDistanceCm`. `maxPlayers` is already in it.

### State

```ts
interface MatchRoom {
  readonly createdAt: number;  // ctx.time of the create
  readonly startsAt: number;   // createdAt + lobbyDurationMs
  readonly host: string;       // player id of the creator
  readonly joins: number;      // counts first joins; gives `order`
}

interface MatchPlayer {
  // existing fields ...
  readonly name: string;       // Display_Name
  readonly order: number;      // 0 for the host, then 1, 2, ... in join order
  readonly lastJoinAt: number; // ctx.time of this player's latest join (also rejoins)
}

interface MatchState {
  readonly room: MatchRoom | null;
  readonly players: Readonly<Record<string, MatchPlayer>>;
}
```

`initialState` is `{ room: null, players: {} }`.

### Join action

Payload: `{ session, fingerprint, mode: 'create' | 'join', name }`. `name` matches `^[A-Za-z0-9_-](?:[A-Za-z0-9 _-]{0,14}[A-Za-z0-9_-])?$` (1 to 16 characters, no leading or trailing space).

`validate`, in this order (first failure wins):

1. Invalid player id → `REFUSALS.badId`.
2. Fingerprint differs → `REFUSALS.rules` (existing text).
3. The player is already in the state → accept (rejoin after refresh or drop, any phase, either mode).
4. `mode === 'create'`: `room !== null` → `REFUSALS.codeInUse`. Otherwise accept.
5. `mode === 'join'`: `room === null` → `REFUSALS.noRoom`; `ctx.time >= room.startsAt` → `REFUSALS.started`; player count `>= maxPlayers` → `REFUSALS.full`.

`apply`:

- Rejoin: replace `session`, set `lastJoinAt = ctx.time`. Keep everything else (also the name given at the first join).
- Create: `room = { createdAt: t, startsAt: t + lobbyDurationMs, host: actor, joins: 1 }`, then add the player with `order: 0`.
- Join: `room.joins += 1`, add the player with `order: room.joins - 1`.
- A new player gets `spawnIndex = free[ctx.rng.nextInt(free.length)]`, where `free` is the ascending list of indices that no player in the state holds. The config check guarantees `free` is never empty while the room is not full. `spawnedAt = room.startsAt`, `lastJoinAt = ctx.time`, health and the rest as today.

### Other actions

- `leave`: unchanged. In the lobby the spawn point becomes free again because `free` is computed from the current players.
- `hit` and `respawn`: refused with `REFUSALS.notStarted` when `room === null` or `ctx.time < room.startsAt`, before the existing checks.
- `respawn` keeps `nextSpawnIndex` (it may land on a point another player started on; after the start that does not matter).

`REFUSALS` (new `refusals.ts`) holds the message strings: `badId`, `rules`, `codeInUse` ("This room code is in use."), `noRoom` ("No room with this code."), `started` ("The match has already started."), `full` ("The room is full."), `notStarted` ("The match has not started yet."). The client compares a refusal message with these constants; nothing parses free text.

`MATCH_APP_VERSION` becomes 2.

## Contracts

```ts
interface MatchRoomView {
  readonly code: string;
  readonly createdAt: number;   // server clock
  readonly startsAt: number;    // server clock
  readonly host: ActorId;
}

interface MatchPlayerView {
  // existing fields ...
  readonly name: string;
  readonly order: number;
}

interface MatchView {
  // existing fields ...
  readonly room: MatchRoomView | undefined;
}

interface MatchRulesView {
  // existing fields ...
  readonly maxPlayers: number;
  readonly lobbyDurationMs: number;
}

interface MatchSession {
  // existing members ...
  /** Estimated server clock in milliseconds, or undefined until this page's join was applied. */
  serverNow(): number | undefined;
}
```

`MatchView.players` stays sorted by id (the existing code relies on a stable order); the lobby list sorts by `order` itself.

## Net_Client

New deps: `intent: 'create' | 'join'` and `name: string`. `ensureJoined` sends `mode: intent` and `name`. After the first accepted join the intent becomes `'join'`, so a reconnect after the server removed the player never asks to create the room again.

`start()` becomes idempotent (a second call does nothing), because `joinRoom` starts the session before the game loads and `Match_Mode.attach` calls `start()` again.

Server clock estimate: in `onChange`, when `self` exists, `self.session === sessionId` and `self.lastJoinAt` differs from the last value used, set `offset = self.lastJoinAt - deps.now()`. `serverNow()` returns `deps.now() + offset`. The estimate is late by the one-way delay of the join entry (a few milliseconds on a local network). `deps.now` is `performance.now()`, which never jumps. Entries from an older page during catch-up have another session and are skipped.

`viewOf` adds `room` (with `code = roomId`), `name` and `order`. `rulesView` adds `maxPlayers` and `lobbyDurationMs`.

## Match_Server

`config/match.json` `server` gets `host` (string, default `"0.0.0.0"`, must be an IPv4 address or `localhost`). `main.ts` passes it to `createMatchServer` instead of the fixed `127.0.0.1`, and prints the LAN addresses (from `os.networkInterfaces()`, IPv4, not internal) after it starts. No lobby state and no timer.

## Client

### Flow in `main.ts`

```
read config ─► URL has ?mode=offline? ─► Offline_Mode
             └► show Start_Screen (code prefilled from ?room=, name from localStorage)
                  │  (skipped when ?room= and a remembered name exist)
                  ├─ Practice offline ─► Offline_Mode
                  ├─ Create ─► joinRoom(create)  ─┐
                  └─ Join   ─► joinRoom(join)    ─┤ refused ─► back to Start_Screen with the message
                                                  └ joined ─► history.replaceState(?room=CODE)
                                                              Lobby_Screen + Match_Mode ─► startGame
```

`joinRoom(choice)` builds a Net_Client, calls `start()`, and resolves on the first of: `view().self` present (joined), status `refused` (with `refusal()`), or a 10 s timeout ("Cannot reach the server at …"). For `create`, a refusal equal to `REFUSALS.codeInUse` closes the client and tries a new code, at most 5 times. On any failure the client is closed.

The default server address becomes `ws://${location.hostname}:${port}`, so a page opened from another PC connects to the PC that serves it. `?server=` still overrides it. `?player=` still works for tests.

The existing `?room=` URL keeps working: with a remembered name it joins directly with intent `join`.

### Room_Code (`start/room-code.ts`)

Alphabet `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31 symbols, no `0 O 1 I L`), length 6, about 887 million codes. `newRoomCode = customAlphabet(ALPHABET, 6)` from `nanoid` 6.0.2 (exact pin), which uses `crypto.getRandomValues`. `ROOM_CODE_PATTERN = /^[2-9A-HJKMNP-Z]{6}$/`. `normalizeRoomCode(text)` removes spaces and makes letters capital. Every code also matches the existing `ROOM_ID_PATTERN`.

### Start_Screen (`start/start-screen.ts`)

A full-screen DOM panel over the canvas. `showStartScreen(doc, { name, code, message }) → Promise<StartChoice>`, where `StartChoice = { kind: 'offline' } | { kind: 'create', name } | { kind: 'join', code, name }`. It validates the name (same pattern as the action schema, imported from `match-app`) and the code, shows the reason inline, disables the buttons while a join is in progress, and writes the name to `localStorage` (`game2.displayName`). Text only, no `innerHTML` with outside data.

### Lobby_Screen (`hud/lobby-screen.ts`)

Created in `main.ts` right after the join and shown before `startGame` starts loading, so the countdown runs while the island loads. It reads only the `MatchSession` port:

- Code in large letters and a "Copy code" button (`navigator.clipboard.writeText`, with a "copied" note, and a fallback that selects the text).
- Players sorted by `order`, the host marked "(host)", the local player marked "(you)", and `N / maxPlayers`.
- Seconds left `= max(0, ceil((startsAt - serverNow()) / 1000))`, redrawn by an injected 250 ms scheduler. Before `serverNow()` is known it shows "…".
- When the countdown reaches 0 but the game is still loading, it shows "Loading the island…".
- "Leave" calls `session.close()` and `location.assign(location.pathname)` (back to the Start_Screen).
- `hide()` and `dispose()` for Match_Mode.

### Match_Mode

`createMatchMode` gets the `LobbyScreen`. A helper `phaseOf(view, serverNow)` returns `'lobby'` when `room` is missing, `serverNow` is unknown, or `serverNow < startsAt`; otherwise `'match'`.

In `onFixedStep`:

- Lobby: apply the spawn point once (so the world behind the screen is already right), return `controls: 'locked'`, send no Pose.
- First step in the match: `lobby.hide()`, apply the spawn point again (reset any drift while locked, full magazine, face the centre), then run the existing code (death overlay, respawn, poses).
- A page that loads after `startsAt` (refresh during the match) never shows the lobby: the Lobby_Screen is created hidden when `phaseOf` is already `'match'` at creation.

`formsEnabled` stays `false`. `keyHint` stays as it is. The room chip shows the code and the player count (its text already does; only the room id is the code now).

### Names over remote players

`ActorFeed` gets an optional `label?: () => string`. `ActorRegistry` passes it to `createActorView`; `createNameplate` draws the label text above the health bar. The label is drawn even when `showHealthBar` is false; the bar stays hidden in a match. `createRemoteActor` returns the player's `name` from the view. The NPC and the local player feed have no label, so Offline_Mode looks as before. The text is drawn on a canvas, so no HTML is involved.

## Vite and LAN

`vite.config.ts` sets `server.host: true`, so `pnpm dev` prints a "Network:" address. The README gets a "Play on your network" section: start `pnpm dev` on one PC, open the Network address on the others, allow Node.js through the Windows Defender Firewall for private networks (ports 5173 and 8787), and note that a server restart clears every room.

## Error handling

| Situation | What the player sees |
|---|---|
| Name invalid | Reason under the name field |
| Code invalid | "Join" stays disabled |
| No room with the code | Start_Screen message "No room with this code." |
| Match already started | Start_Screen message "The match has already started." |
| Room full | Start_Screen message "The room is full." |
| Code in use 5 times | Start_Screen message "Could not create a room. Try again." |
| Server not reachable in 10 s | Start_Screen message with the server address |
| Rules mismatch | Existing message (restart the server and reload) |
| Drop during the match and the server removed the player | Existing full-screen refusal with "The match has already started." (known limit, below) |

## Testing

- `match-smoke` (Node, real server in-process) adds: create then join; join of an unknown code refused with `noRoom`; second create refused with `codeInUse`; join after `startsAt` refused with `started` (the smoke script injects a server clock it can move forward); 16 joins then a 17th refused with `full`; all start spawn indices distinct; `hit` and `respawn` before `startsAt` refused with `notStarted`, accepted after; leave in the lobby frees a point; a rejoin after `startsAt` is accepted.
- Optional property tests (`fast-check`): for random join and leave sequences the held spawn indices are always distinct; replaying a log gives the same state.
- Browser check with Playwright and two tabs, as in requirement 8.8. For speed the check may set `lobbyDurationMs` to 15000 in a temporary copy of the config; the default stays 180000.

## Known limits and risks

- **Drop during the match** (changed during the browser check): a `leave` after `startsAt` no longer removes the player. It sets `present: false`, keeps the seat, spawn point, health and score, and hides the player from the view; absent players cannot hit or be hit. The same player may join again at any time, so a refresh or a dropped connection comes back. New players stay refused after the start.
- **Lobby close on a slow PC**: the lobby screen hides itself from its own 250 ms timer at `startsAt` (not from a game frame). In the headless check with two software-rendered browsers on one PC, the two screens closed 43 ms and 57 ms apart in two runs, but 7 to 33 s apart in runs where a page's main thread was blocked for seconds (shader compiling and loading under SwiftShader). A page with a real GPU is not expected to block that long; if it does, that page leaves the lobby late but the rules still start the match on time for everyone.
- **Late loaders**: a slow PC that is still loading at `startsAt` spawns when loading ends. Spawn protection counts from `startsAt`, so it may get less of it.
- **Empty rooms**: typing a wrong code opens an empty SyncEngine room on the server that counts toward `maxRooms` (64) until the server restarts.
- **Clock estimate**: the countdown can be off by the one-way delay (milliseconds on a LAN). It is never used by the rules.
- **Lint**: `client-web/src/render-capacity.ts` is an untracked file left from earlier work; it fails `pnpm lint` (module-level `let` and array). It must be deleted or moved out of `src` before the lint check can pass. The project owner decides which.
