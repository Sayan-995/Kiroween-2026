# Design Document

## Overview

Multiplayer in game2 is built on one idea that the NPC work already prepared: the game draws, steps and hit-tests anything that implements the `ActorFeed` port. A remote player is a second implementation of that port (`Remote_Actor`). Nothing in the character view, the rifle, the aim solver, the animations, the shot streaks or the hit test needs to know that a person sits behind the feed.

The data is split by one rule:

| Kind of data | Channel | Why |
|---|---|---|
| Facts all players must agree on: who is in the room, health, hits, deaths, kills, respawns, the spawn point of each respawn | **SyncEngine log**, through a deterministic `Match_App` | Ordered, validated, replayable, identical on every client |
| Where a body is, where it looks, firing, bullet streaks | **Ephemeral channel**, about 20 messages per second per player | High rate, only the newest value matters, losing one is harmless, must not fill the log |

The shooter's client decides whether a shot hit (it aims at what it sees). The server and the rules check only state-based conditions (alive, not self, not protected). This is the trust model of the localhost phase (Requirement 15). `hit` is the only way health changes, so a stronger authority model can replace the claim later without touching the state, the HUD or the views.

## Facts about SyncEngine that shape the design

Read from the source in the repository root. Paths are relative to the root.

| Fact | Where | Consequence |
|---|---|---|
| `AppDefinition<S, A>` has `id`, `version`, `actions` (an `ActionSpec` with a `schema` per type), `initialState(ctx)`, `validate(state, action, ctx)`, `apply(state, action, ctx)`. Both are pure and synchronous. | `packages/contracts/src/app.ts` | Rules cannot call the physics or the wall clock. Anything geometric stays on the client. |
| `Context` is `{ actor, role, seq, time, rng, conflict? }`. `time` is the clock value stored in the log entry. `rng.nextInt(n)` is seeded from `(room, seq)`. | `packages/contracts/src/context.ts`, `packages/canonical/src/seeded-rng.ts` | Respawn delay and spawn protection use `ctx.time`. A random spawn point is `ctx.rng.nextInt(n)`. Both replay identically. |
| `Clock.now()` is a logical time chosen by the host, for example epoch milliseconds. | `packages/contracts/src/runtime.ts` | The server clock returns `Date.now()`. Rules still never read a clock themselves. |
| Actions of one room go through one serial mailbox. Rejected actions are returned and never logged. Built-in middleware: shape check, rate limit (per actor and room), permission check, dedupe by action id. | `packages/rooms/src/server.ts`, `packages/engine/src/*` | Hits from two players never race. The rate limit protects the room. |
| Conflict policy is `strict` by default and proceeds when an action declares no `paths`. | `packages/conflict/src/strict.ts` | Our actions declare no paths, so `baseSeq` never causes a rejection. |
| The gateway overwrites `action.actor` with the authenticated identity. | `packages/gateway/src/index.ts` | A client cannot act for another player. |
| The gateway takes an injected `Authenticator` (`credentials` string to `{ actor, role }`) and an injected `Transport`. | `packages/gateway/src/index.ts`, `packages/contracts/src/auth.ts` | We write our own authenticator and wrap the transport. No SyncEngine change. |
| There is no join or leave hook. A closing connection only drops the gateway's per-connection state. | `packages/gateway/src/index.ts`, `packages/rooms/src/server.ts` | The server wrapper submits `leave` itself when a connection closes. |
| The ephemeral channel relays a JSON payload to the other members of the room, is rate limited per connection, never logged, and names the sender by **connection id**. Default limit: burst 20, one token per 100 clock units. | `packages/transport/src/session.ts`, `packages/ephemeral/src/index.ts` | We raise the limit, and the server wrapper stamps the Player_Id into the payload so it cannot be forged. |
| `SyncClient` offers `submit`, `getState`, `onChange`, `onStateChange`, `sendEphemeral`, `onEphemeral`, with automatic reconnect and catch-up. | `packages/client/src/sync-client.ts` | The Net_Client is a thin adapter. |
| There is no server tick, no private state and no way to hide state from a member. | whole repository | Hidden enemy health is a UI choice only. Nothing secret is stored. |
| The whiteboard app has no runnable host (no WebSocket server, port, HTML page or URL scheme). Only tests wire a full stack: `packages/gateway/src/ws.e2e.test.ts`. | `whiteboard/`, `packages/gateway` | `@game2/match-server` is written from the gateway e2e wiring. |
| `@syncengine/transport` exports `createWsClientTransport` and `createWsServerTransport` from one entry point. `ws-server.js` starts with `import { randomUUID } from "node:crypto"`. `@syncengine/client` imports the transport package. | `packages/transport/src/index.ts`, `packages/transport/dist/ws-server.js` | The browser build meets a Node import. See Risk 1. |

## Architecture

### Package layout

```
game2/
  config/
    match.json            # rules, net, server, ui sections
    spawn-points.json     # generated, integer centimetres
    weapons.json          # weapon registry (one entry: m16)
  tools/
    generate-spawn-points.ts
  packages/
    contracts/            # + match.ts: MatchSession port, MatchView, PoseSample, ShotNotice, wire version
    sim/                  # + PlayerSim.respawnAt, WeaponSim.reset (small additions)
    match-app/            # NEW. Pure rules: state, actions, rules schema, fingerprint
    net-client/           # NEW. MatchSession adapter on @syncengine/client (browser)
    match-server/         # NEW. Node: rooms, gateway, authenticator, stamping, leave-on-close
    client-web/           # + match mode, remote actor, HUD pieces, weapon registry
    terrain-assets/ physics-rapier/   # unchanged
```

Dependency direction (enforced by ESLint `no-restricted-imports`, like the existing packages):

```
client-web ──> contracts (ports)        net-client ──> contracts, match-app, @syncengine/{client,canonical,transport,contracts}
client-web ──> sim, terrain-assets      match-server ──> contracts, match-app, @syncengine/{rooms,gateway,transport,canonical,contracts,log/store as needed}, ws
main.ts (composition root only) ──> net-client
match-app ──> @syncengine/contracts (types), @syncengine/canonical, zod
```

`client-web` game code imports no `@syncengine/*`. Only `main.ts` builds the Net_Client and hands a `MatchSession` to `startGame`.

### Component diagram

```mermaid
flowchart LR
  subgraph TabA[Browser tab A]
    LA[Local player: input, PlayerSim, WeaponSim, first-person view]
    MC_A[MatchMode]
    NA[Net_Client / MatchSession]
    RA[Actor_Registry + Remote_Actor B]
  end
  subgraph Server[Match_Server, Node]
    GW[SyncEngine gateway]
    ST[Stamping + leave wrapper]
    RM[Room: Match_App log and state]
    EP[Ephemeral channel per room]
  end
  subgraph TabB[Browser tab B]
    NB[Net_Client / MatchSession]
  end
  LA --> MC_A --> NA
  NA -- join, hit, respawn actions --> ST --> GW --> RM
  NA -- pose, shot --> ST --> GW --> EP
  RM -- log entries --> NB
  EP -- pose, shot --> NB
  RM -- log entries --> NA
  EP -- pose, shot of B --> NA --> MC_A --> RA
```

### Sequence: joining

```mermaid
sequenceDiagram
  participant P as Page (client-web)
  participant N as Net_Client
  participant S as Match_Server
  P->>N: start()
  N->>S: WebSocket connect, join(room, lastSeq=0, credentials={player, session})
  S->>S: authenticator checks ids, records connection -> (room, player, session)
  S-->>N: catch-up of the log, done
  N->>N: status = connected, local player not in state
  N->>S: action join {session, fingerprint}
  S->>S: validate: fingerprint, max players; apply: health 100, spawnIndex = rng
  S-->>N: ack, log entry to every member
  N-->>P: view with self; P spawns the local player at spawnPoints[spawnIndex]
```

### Sequence: a hit, a death and a respawn

```mermaid
sequenceDiagram
  participant A as Shooter A
  participant S as Match_Server
  participant B as Victim B
  A->>A: fire: ray vs terrain and B's drawn body
  A->>S: ephemeral shot {origin, end, normal?}
  S-->>B: ephemeral shot (stamped with A)
  B->>B: muzzle flash and streak on A's rifle
  A->>S: action hit {target: B, part}
  S->>S: validate: alive, not self, not protected; apply: B.health -= 20 or 40
  S-->>A: ack (A shows the hit marker)
  S-->>B: log entry (B's health bar drops, red flash)
  Note over S: B.health reaches 0: alive=false, diedAt=ctx.time, killer=A, deaths+1, A.kills+1
  B->>B: lock controls, show "eliminated by A" and a countdown, stop sending poses
  A->>A: Remote_Actor B plays the death animation
  B->>S: action respawn (after respawnDelayMs observed on B's own timer)
  S->>S: validate: dead and ctx.time >= diedAt + delay; apply: health 100, new spawnIndex from ctx.rng
  S-->>B: log entry
  B->>B: teleport to the spawn point, reset weapon, face the map centre, resume poses (respawns+1)
```

## Components and Interfaces

### `@game2/match-app`

Pure. No DOM, no Node, no Three.js. Depends on `@syncengine/contracts` (types), `@syncengine/canonical` and the pinned `zod`.

```ts
export interface MatchRules {
  readonly maxHealth: number;          // 100
  readonly bodyDamage: number;         // 20
  readonly headMultiplier: number;     // 2
  readonly respawnDelayMs: number;     // 3000
  readonly spawnProtectionMs: number;  // 1500
  readonly maxPlayers: number;         // 8
  readonly playerHeightMm: number;     // 1800
  readonly spawnPoints: readonly { readonly x: number; readonly z: number }[]; // integer cm
}

export function validateMatchRules(raw: unknown): Result<MatchRules, readonly { key: string; message: string }[]>;
export function rulesFingerprint(rules: MatchRules, hash: HashAlgorithm): string;   // hex SHA-256 of the canonical form
export function createMatchApp(deps: { rules: MatchRules; hash: HashAlgorithm }): AppDefinition<MatchState, MatchAction>;

export interface MatchPlayer {
  readonly health: number; readonly alive: boolean; readonly heightMm: number;
  readonly kills: number; readonly deaths: number;
  readonly session: string;
  readonly spawnIndex: number;
  readonly spawnedAt: number;                 // ctx.time of join or last respawn
  readonly diedAt: number | null;             // ctx.time of death
  readonly killer: string | null;
  readonly respawns: number;
}
export interface MatchState { readonly players: Readonly<Record<string, MatchPlayer>> }

export type MatchAction =
  | { type: 'join';    payload: { session: string; fingerprint: string } }
  | { type: 'leave';   payload: { session: string } }
  | { type: 'hit';     payload: { target: string; part: 'head' | 'body' } }
  | { type: 'respawn'; payload: Record<string, never> };
```

Rules, in the order `validate` checks them (the first failure is the rejection message):

- `join`: `session` matches `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$`; `fingerprint` equals the app's; the actor is already present, or the room has fewer than `maxPlayers`.
- `leave`: the actor is present and `session` equals the stored one.
- `hit`: shooter present and alive; `target` is a valid id, present, alive and not the shooter; `part` is `head` or `body`; `ctx.time >= target.spawnedAt + spawnProtectionMs`.
- `respawn`: actor present, not alive, `ctx.time >= diedAt + respawnDelayMs`.

`apply` (always returns new objects, never mutates):

- `join`, new player: full health, `alive` true, `heightMm` from the rules, `spawnIndex = ctx.rng.nextInt(spawnPoints.length)`, `spawnedAt = ctx.time`, counters 0. Existing player: only `session` changes.
- `leave`: removes the player.
- `hit`: `damage = part === 'head' ? bodyDamage * headMultiplier : bodyDamage`; `health = max(0, health - damage)`. When health is 0: `alive` false, `diedAt = ctx.time`, `killer = actor`, target `deaths + 1`, shooter `kills + 1`.
- `respawn`: `health = maxHealth`, `alive` true, `diedAt` and `killer` null, `spawnedAt = ctx.time`, `respawns + 1`, `spawnIndex`: draw `ctx.rng.nextInt(n - 1)` and add 1 when the draw is at least the previous index, so the new index always differs when `n > 1`.

The action schemas are `zod` objects wrapped in a small adapter that returns SyncEngine's `{ success, message }` shape. The app declares no `paths`.

The player id is the actor id given by the gateway, so ids are validated in the authenticator (the pattern above). A key such as `__proto__` cannot reach the state.

Files: `rules.ts` (schema, defaults, fingerprint), `state.ts`, `actions.ts` (schemas), `app.ts` (`createMatchApp`), `index.ts`.

### `@game2/contracts` additions (`match.ts`)

Types only. The port the game talks to:

```ts
export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'refused' | 'closed';
export interface ActionOutcome { readonly ok: boolean; readonly reason?: string }   // reason set when ok is false

export interface MatchPlayerView {
  readonly id: ActorId; readonly health: number; readonly maxHealth: number; readonly alive: boolean;
  readonly heightMm: number; readonly kills: number; readonly deaths: number;
  readonly spawnIndex: number; readonly respawns: number;
  readonly diedAt: number | null; readonly killer: ActorId | null;
}
export interface MatchView {
  readonly seq: number;
  readonly players: readonly MatchPlayerView[];
  readonly self: MatchPlayerView | undefined;
}
export interface MatchRulesView {                       // what the client needs, in metres
  readonly maxHealth: number; readonly respawnDelayMs: number; readonly spawnProtectionMs: number;
  readonly spawnPoints: readonly { readonly x: number; readonly z: number }[];
}
export interface PoseSample {
  readonly seq: number; readonly sentAtMs: number;
  readonly position: Vec3; readonly velocity: Vec3; readonly yaw: number; readonly pitch: number;
  readonly grounded: boolean; readonly firing: boolean; readonly reloading: boolean; readonly respawns: number;
}
export interface ShotNotice { readonly origin: Vec3; readonly end: Vec3; readonly surfaceNormal: Vec3 | null }

export interface MatchSession {
  readonly roomId: string;
  readonly selfId: ActorId;
  readonly rules: MatchRulesView;
  start(): void;
  close(): void;
  status(): ConnectionStatus;
  refusal(): string | undefined;                                  // why the join was refused
  onStatus(listener: (status: ConnectionStatus) => void): () => void;
  view(): MatchView;
  onView(listener: (view: MatchView, previous: MatchView) => void): () => void;
  sendPose(pose: PoseSample): void;                               // throttled and dropped while not connected
  sendShot(shot: ShotNotice): void;
  onPose(listener: (from: ActorId, pose: PoseSample) => void): () => void;
  onShot(listener: (from: ActorId, shot: ShotNotice) => void): () => void;
  reportHit(hit: HitReport): Promise<ActionOutcome>;
  requestRespawn(): Promise<ActionOutcome>;
}
```

One change to the existing `ActorFeed` port: `reportHit(hit): HitResult | Promise<HitResult>` with `HitResult = { readonly accepted: boolean }`. The NPC returns `{ accepted: true }` at once. A Remote_Actor returns the promise of the server's answer. `fireShot` flashes the hit marker when the result says `accepted`.

### `@game2/net-client`

Browser adapter. Implements `MatchSession` on `@syncengine/client`.

```ts
export interface NetClientDeps {
  readonly roomId: string; readonly playerId: string; readonly sessionId: string;
  readonly serverUrl: string;
  readonly rules: MatchRules; readonly net: NetOptions;     // poseHz, interpolationDelayMs, poseTimeoutMs
  readonly hash: HashAlgorithm;                             // createSha256() from @syncengine/canonical
  readonly scheduler: Scheduler;                            // timer port: schedule(ms, cb) => cancel
  readonly now: () => number;                               // performance.now
  readonly newActionId: () => string;                       // crypto.randomUUID
  readonly createSocket?: (url: string) => ClientSocket;    // test seam, default: platform WebSocket
}
export function createNetClient(deps: NetClientDeps): MatchSession;
```

Inside:

- `createSyncClient({ roomId, actor: playerId, credentials: JSON.stringify({ player, session }), createTransport: () => createWsClientTransport({ url }), scheduler, newActionId, app: createMatchApp({ rules, hash }), rngFor: seq => rngForEntry(hash, roomId, seq), roleFor: () => 'member' })`.
- **Status.** Maps `idle | connecting` to `connecting`, `joined` to `connected`, `reconnecting` to `reconnecting`, `closed` to `closed`. A rejected `join` action or a rejected transport join sets `refused` and keeps the reason.
- **Join refusals.** `SyncClient` reports `joined` as soon as it has sent its join message and never reports a refusal. The Net_Client wraps the transport it gives to `createSyncClient` and watches for a `reject` message with action id `join` ("unauthenticated", "unknown room", "lastSeq ... is beyond head"). That sets `refused` and stops reconnecting.
- **Auto join.** While the connection is `joined`, on every state change, if `view().self` is missing or has another `session`, it submits `join { session, fingerprint }` (at most one in flight). Checking on every change, not only once after a status change, covers a late `leave` of an old connection that removes a player who has already reconnected.
- **View.** Builds `MatchView` from `sync.getState()` on every change. It compares `self` with the previous view to let the game see transitions.
- **Poses.** `sendPose` keeps the newest sample and sends it at most every `1000 / poseHz` ms, only while `connected`. `sendEphemeral({ v: 1, k: 'pose', ... })`.
- **Receiving.** `onEphemeral` parses with a strict validator (known version and kind, finite numbers, size at most 512 bytes, position inside the map bounds plus a margin). It takes the sender from the stamped field `p`, never from the connection id. Anything else is ignored.
- **Refusal on restart.** The reject message `lastSeq ... is beyond head` sets `refused` with "the server was restarted, reload the page" and stops reconnecting.
- **Hits and respawn.** `reportHit` and `requestRespawn` submit actions and resolve to an `ActionOutcome` with the rejection message when refused.

Wire formats (JSON, version 1). Numbers are rounded to 3 decimals (millimetres) before sending.

| Message | Fields |
|---|---|
| Pose | `v:1, k:"pose", p` (player id, set by the server), `n` (sender sequence), `t` (sender ms), `x,y,z` (feet), `vx,vy,vz`, `yaw`, `pitch`, `g` (0/1), `f` (0/1), `r` (0/1), `c` (respawns) |
| Shot | `v:1, k:"shot", p, ox,oy,oz, ex,ey,ez, nx,ny,nz` (the normal fields are absent when nothing was hit) |

Size is about 150 bytes per Pose, so 8 players at 20 Hz is about 24 KB/s into one tab.

### `@game2/match-server`

Node program. Everything injected from `createMatchServer(deps)`; `main.ts` is the only place that reads files, opens the port and installs `SIGINT`.

```ts
export interface MatchServerDeps {
  readonly rules: MatchRules; readonly server: { port: number; maxRooms: number };
  readonly clock: Clock;                   // { now: () => Date.now() }
  readonly hash: HashAlgorithm;            // createSha256()
  readonly store: LogStore;                // createMemoryLogStore()
  readonly host: string;                   // '127.0.0.1'
  readonly log: (line: string) => void;
}
export interface MatchServer { start(): Promise<void>; stop(): Promise<void> }
export function createMatchServer(deps: MatchServerDeps): MatchServer;
```

Composition (modelled on `packages/gateway/src/ws.e2e.test.ts`):

```
app        = createMatchApp({ rules, hash })
server     = createServer(app).store(store).clock(clock).hashAlgorithm(hash)
               .permissions({ member: [ANY_ACTION] })
               .rateLimit({ capacity: 30, refillTokens: 15, refillInterval: 1000 })        // per actor per room
               .ephemeralRateLimit({ capacity: 60, refillEvery: 25 })                        // 40 messages per second
               .maxRooms(maxRooms).build()
wss        = new WebSocketServer({ host, port })
connections= createConnectionRegistry()               // connection id -> { room, player, session }
inner      = createWsServerTransport({ server: wss })
transport  = withMatchEdges(inner, connections, onClosed)    // see below
gateway    = createGateway({ transport, server, store, authenticator: createMatchAuthenticator(connections) })
```

- **Authenticator.** Parses the credentials JSON, checks `player` and `session` against the id pattern and the room id against its pattern, records `connection -> { room, player, session }` and returns `{ actor: player, role: 'member' }`. It returns `undefined` for anything else, which the gateway turns into `FORBIDDEN "unauthenticated"`.
- **`withMatchEdges` (a transport wrapper, Chain of Responsibility on the wire).** It forwards everything to the inner transport and does two things:
  1. On an inbound `ephemeral-send` it decodes the message with `decodeMessage` from `@syncengine/transport`, replaces `payload.p` with the connection's recorded Player_Id, re-encodes it and passes it on. A client cannot name another player.
  2. On `onClose(conn)` it looks up the connection's record, removes it, and calls `submitLeave(record)`.
- **Leave.** When a connection closes, the wrapper first feeds the gateway an inbound `action` message for that connection (`leave`, payload `{ session }`, action id `leave-<session>`, `baseSeq` 0, the recorded actor), and only then passes the close on. The gateway still knows the connection's identity, so the action goes through the normal path and is broadcast to the other members. Calling `server.submit` directly does not work: it appends to the log but never sends the entry to connected clients (the spike showed this). The rules only remove the player when the session still matches, so a refreshed page that rejoined first is not removed.
- **Logging.** One line per room open (first join), join, leave and refusal, with the room id and Player_Id.
- **Stop.** `gateway.stop()`, `server.close()`, `wss.close()`.

Files: `server.ts` (`createMatchServer`), `authenticator.ts`, `connections.ts`, `edges.ts` (the transport wrapper), `main.ts` (reads `config/match.json` and `config/spawn-points.json`, validates, starts, handles `SIGINT`).

### `client-web` changes

The loop, input, camera, weapon, HUD, registry, impact marks and tracers stay shared. The part that differs between modes moves behind one interface (Strategy):

```ts
interface GameMode {
  readonly name: 'offline' | 'match';
  attach(ctx: ModeContext): Promise<void>;              // builds characters and mode HUD
  onFixedStep(ctx: ModeContext, player: PlayerState): ModeStep;   // after the player's own step
  onFrame(ctx: ModeContext, feet: Vec3, deltaSeconds: number): void;
  dispose(): void;
}
interface ModeStep { readonly controls: 'enabled' | 'locked' }
```

`ModeContext` carries what the code already has: `world`, `bounds`, `sim`, `weapon`, `rig`, `registry` (Actor_Registry), `hud`, `impacts`, `tracers`, `clock`, `options` and a `spawn` helper. `offline-mode.ts` is today's NPC code moved out of `game.ts`. `match-mode.ts` is new.

Other files:

| File | Purpose |
|---|---|
| `src/url-params.ts` | Reads and validates `room`, `player`, `server`; the per-tab Player_Id in `sessionStorage`; the Session_Id |
| `src/modes/offline-mode.ts` | NPC creation, NPC panel, `N` key (moved from `game.ts`) |
| `src/modes/match-mode.ts` | Player and actor lifecycle for a match, described below |
| `src/actors/remote-actor.ts` | `ActorFeed` for another player |
| `src/actors/pose-buffer.ts` | Interpolation buffer |
| `src/hud/player-panel.ts` | Weapon image and own health |
| `src/hud/room-chip.ts` | Room id, player count, status |
| `src/hud/death-overlay.ts` | "Eliminated by ..." and the respawn countdown |
| `src/hud/damage-flash.ts` | Red screen edge |
| `src/weapons/weapon-registry.ts`, `weapon-icon.ts` | Reads `config/weapons.json`; renders the icon from the model |

Changes to existing code (all small):

- `PlayerSim.respawnAt(feet)`: teleports, sets the new spawn point and returns the state. Falling off the map returns to the current spawn point.
- `WeaponSim.reset()`: full magazine, ready phase, no cooldown.
- `FppCamera.setYaw(yaw)` and `setPitch(0)`.
- `ActorView` gets the option `showHealthBar` (false in match mode). `ActorRegistry.add(feed, { showHealthBar })`.
- `ActorFeed.reportHit` return type (above), `fireShot` flashes the marker on `accepted`.
- `Hud`: the stats panel moves down to make room for the Player_Panel.

#### Match mode behaviour

State kept in `match-mode.ts` (per instance): the registry entries by player id, the local death timer, the last seen `respawns` of the local player.

- **Players come and go.** On every `view` change: for each player in the view other than self that has no Remote_Actor, create one and `registry.add` it (hidden until its first Pose); for each Remote_Actor whose player is gone, `registry.remove` it. The registry's `step()` already runs once per fixed step.
- **Local spawn.** When `view.self` first appears, or when its `respawns` or `spawnIndex` change: take `rules.spawnPoints[spawnIndex]` (centimetres to metres), resolve the ground with `resolveSpawn` (a ray down, as the first spawn does; if the point is blocked, try the next points in the list), call `sim.respawnAt`, `weapon.reset()`, face the map centre with `rig.setYaw`, clear the death overlay and unlock the controls.
- **Local death.** When `self.alive` is false: `onFixedStep` returns `controls: 'locked'` (the loop then feeds neutral input to the player sim and the weapon), the death overlay shows the killer and a countdown that starts when the death was **observed** and lasts `respawnDelayMs`. When it ends, `session.requestRespawn()`. A refused respawn is retried every 250 ms. The countdown never compares the server's time with the browser's time.
- **Poses.** Each fixed step while alive: `session.sendPose({ seq, sentAtMs, position, velocity, yaw, pitch, grounded, firing, reloading, respawns })`. `firing` stays true for 14 fixed steps after a shot (the same hold as the NPC, about 230 ms). `respawns` is `view.self.respawns`.
- **Shots.** The existing `fireShot` runs unchanged. In addition, `match-mode` sends a Shot_Notice with the origin, the end point (hit point, or origin + direction * range when nothing was hit) and the surface normal on terrain hits.
- **Health feedback.** A drop in `view.self.health` triggers the damage flash. The Player_Panel reads `view.self`.
- **Connection.** `status` changes drive the room chip. `refused` shows a full-screen message and stops the loop's input. On `connected` after `reconnecting`, the Net_Client already rejoins; the mode only has to react to `view.self` coming back (spawn logic above).

#### `Remote_Actor` (`remote-actor.ts`)

```ts
export function createRemoteActor(deps: {
  readonly id: ActorId;
  readonly session: MatchSession;
  readonly now: () => number;                // performance.now
  readonly net: { interpolationDelayMs: number; poseTimeoutMs: number };
}): ActorFeed & { dispose(): void };
```

- It subscribes to `session.onPose` (filtered by `id`, pushed into its own `PoseBuffer`) and to `session.onShot` (queued as events). `dispose` unsubscribes and drops the buffer.
- `step()` builds the snapshot:
  1. `pose = buffer.sample(now() - interpolationDelayMs)`. Without a pose, or when the newest pose is older than `poseTimeoutMs`, the actor is hidden: it returns the last snapshot with `visible: false` semantics handled by the registry entry (see below).
  2. Health, `maxHealth`, `alive` and `height` (`heightMm / 1000`) come from `session.view()` for this id.
  3. **Pose gating on respawn.** If the player is alive in the state but the newest pose still carries an older `respawns` count, the snapshot keeps `alive: false`, so the body does not stand up at its corpse before it appears at the new place.
  4. `respawns` is the pose's `respawns`, so the character view does not slide at a respawn.
- Events: queued shot notices become `{ kind: 'shot', origin, direction, end, worldHit, hitTarget }` (`worldHit` is built from the end point and the normal; `hitTarget` is false: only the shooter's own client knows). Differences between the previous and the current view become `damaged`, `died` and `respawned`.
- `reportHit(hit)` calls `session.reportHit(hit)` and maps the outcome to `{ accepted }`.

Hidden actors: `ActorFeed` has no visibility. The registry gets one optional field on `ActorUpdate`: `snapshot.alive` stays as is and the entry's view root has `visible` set by a new optional `ActorUpdate.hidden?: boolean`. NPC feeds never set it.

#### `PoseBuffer` (`pose-buffer.ts`)

- Holds up to 32 poses of one player, sorted by `seq`. A pose with a `seq` not newer than the newest is dropped.
- Time base: for each pose it stores `arrivedAt` (receiver clock). The mapping from sender time to receiver time uses the smallest observed `arrivedAt - sentAtMs` offset (so network jitter does not make the picture jump). `sample(renderTime)` finds the two poses whose mapped times surround `renderTime` and interpolates linearly (position, velocity) and by shortest arc (yaw), linearly (pitch). `grounded`, `firing`, `reloading` come from the earlier pose.
- No newer pose: extrapolate with `velocity` for at most 100 ms, then hold. No older pose: return the oldest.
- If the two poses have different `respawns`, return the newer one without interpolating.
- Pure and deterministic given its inputs, so it is easy to test.

#### Weapon registry and icon

`config/weapons.json`:

```json
{ "default": "m16",
  "weapons": { "m16": { "name": "M16A3", "model": "m16", "icon": { "kind": "render", "widthPx": 320, "heightPx": 110 } } } }
```

- `icon.kind` is `render` (draw the model) or `file` (a URL of an image). The model ids map to loaders in `weapon-registry.ts` (today: `m16` uses `loadRifleAsset`).
- `weapon-icon.ts` renders the model once with a small offscreen `WebGLRenderer` (alpha, orthographic camera looking along the model's side), converts the canvas to a data URL, and disposes the renderer. If rendering fails, the panel shows the weapon name as text.
- The Player_Panel always asks the registry for the current weapon's name and icon.

### HUD layout

```
top left        : [ weapon image ]   health  87  [#########--]        (Player_Panel)
                  debug stats (F3), moved down
top centre      : room arena1 - 2 players - connected                 (room chip; the NPC panel only in offline mode)
centre          : crosshair, hit marker
bottom right    : ammo 30 / infinity, key hints
full screen     : red edge flash on damage; death overlay; refusal message
```

## Data Models

### `config/match.json`

```json
{
  "rules": { "maxHealth": 100, "bodyDamage": 20, "headMultiplier": 2, "respawnDelayMs": 3000,
             "spawnProtectionMs": 1500, "maxPlayers": 8, "playerHeightMm": 1800 },
  "net":   { "poseHz": 20, "interpolationDelayMs": 100, "poseTimeoutMs": 5000 },
  "server":{ "port": 8787, "maxRooms": 64 },
  "ui":    { "enemyHealthBars": false }
}
```

The `rules` section plus `spawn-points.json` form `MatchRules`. Only these two feed the fingerprint. The client imports the file through Vite (like `config/npc.json` today). The server reads it from disk at start.

### `config/spawn-points.json`

```json
{ "formatVersion": 1, "points": [ { "x": 6000, "z": 3000 }, { "x": -4500, "z": 1200 } ] }
```

Integer centimetres. At least 16 points.

### Spawn point generator (`tools/generate-spawn-points.ts`)

Run with `pnpm spawn-points`. It loads the Collision_File and the Rapier world (the same adapter the game uses), then:

1. Scans a grid (10 m step) over the map bounds and casts a ray down at each cell.
2. Keeps a cell when the ground normal has `y >= 0.9` (slope below about 26 degrees), the character capsule at that point overlaps nothing, and nothing blocks four short horizontal rays of 3 m.
3. Picks points greedily so that every two are at least 24 m apart, starting from the cell nearest the old `config/spawn.json` point, until it has 24 points (or runs out).
4. Writes the file with sorted, stable output, so two runs give identical files.

It cannot prove that a point is reachable from every other point. The manual check (Requirement 16) walks a few of them.

### Log and state versions

- `Match_App`: `id` `game2-match`, `version` 1. Any change of meaning in `validate` or `apply` bumps it.
- The log format versions belong to SyncEngine (`LOG_FORMAT_VERSION`). We do not change them.
- Pose and Shot messages: `v: 1`.

## Error Handling

| Situation | Behaviour |
|---|---|
| Invalid `room` or `player` in the URL | Message on screen, no connection |
| Config file invalid | Client: message on screen. Server: prints the keys and exits with code 1 |
| Server not reachable | Chip shows "reconnecting" with SyncEngine's backoff; local movement still works |
| Join refused: rules mismatch | Full-screen "the rules differ from the server: restart the server and reload" |
| Join refused: room full | Full-screen "the room is full (8 players)" |
| Server restarted (lastSeq beyond head) | Full-screen "the server was restarted, reload the page", no more retries |
| `hit` rejected | No hit marker, no retry, debug counter incremented |
| `respawn` rejected as too early | Retried every 250 ms until accepted |
| Malformed or oversized ephemeral message | Ignored silently (counted in the debug panel) |
| Ephemeral rate limit exceeded | SyncEngine answers `RATE_LIMITED`; the Net_Client drops that sample (newest value wins on the next tick) |
| No pose from a player for 5 s | Remote actor hidden; shown again when poses resume |
| Rejected action | Never logged (SyncEngine rule) |

## Correctness Properties

Properties 1 to 6 are about the pure parts and are the candidates for optional tests. The rest are checked by hand and in the browser.

### Property 1: Replay determinism
Folding the same action list with the same context values (`time`, seeded `rng`) over `initialState` always gives the same `MatchState`. *Validates Requirements 3.2, 5.5.*

### Property 2: Health bounds
For every reachable state, every player's health is between 0 and `maxHealth`, `alive` is true exactly when health is above 0, and dead players have `diedAt` and `killer` set. *Validates 4.1, 4.2, 4.6.*

### Property 3: Kill accounting
The sum of all `deaths` equals the sum of all `kills` ever applied. A `hit` never changes anything except the target's health and, on a kill, the target's death fields and the shooter's `kills`. *Validates 4.5.*

### Property 4: Refusals
`hit` is refused for dead or absent shooters or targets, for self-hits, and during spawn protection. `respawn` is refused for living players and before `diedAt + respawnDelayMs`. `join` is refused over `maxPlayers` and for a wrong fingerprint. The state is unchanged by a refused action. *Validates 3.5, 3.6, 4.3, 4.4, 5.3.*

### Property 5: Respawn spawn point
After a respawn the new `spawnIndex` is within the list and differs from the previous one when the list has more than one point. *Validates 5.4.*

### Property 6: Interpolation
For a buffer sorted by `seq`, `sample(t)` is monotonic in `t` between two poses, never overshoots the range of the two poses (interpolation), extrapolates at most 100 ms, and never mixes poses with different `respawns`. *Validates 7.4 to 7.6.*

### Property 7: Isolation
Two rooms on one server never see each other's state, poses or shots. *Validates 2.6, 6.8. Checked by hand with two rooms.*

### Property 8: No forged identity
A client that writes another player's id in an ephemeral message or an action still acts as itself. *Validates 6.5, 15.2. Checked with a small script against the server.*

## Testing Strategy

The owner tests by hand with two tabs, and the implementing agent repeats the same list in a real browser (Playwright, two tabs). Automated tests stay few and optional.

**Manual and Playwright checks** (the list also goes into README.md):

1. Start with `pnpm dev`. Open `/?room=arena1&player=alice` and `/?room=arena1&player=bob` in two tabs.
2. Both players see each other as soldiers with rifles. The chip says 2 players, connected.
3. Move in tab A: B sees A move smoothly and A's legs animate (walk, run, strafe, back up, jump).
4. Fire in A: B sees the muzzle flash and the streak from A's rifle, and a bullet mark where it hit the terrain. B's rifle is not affected.
5. A shoots B: A sees the hit marker. B's health in the top left goes down (100 to 80 for a body hit) and the screen edge flashes. No health bar floats over either player.
6. Five body hits (or three with a head hit) kill B: A sees B's death animation, B sees the overlay and the countdown, then B appears at a different place with 100 health and cannot be hit for 1.5 s.
7. Refresh tab B: it rejoins with the same id and A sees it again.
8. Close tab B: A no longer sees it (the server logged `leave`).
9. A third tab in `?room=other` sees nobody.
10. Stop the server: both tabs show "reconnecting". Start it again: they show "the server was restarted, reload" (the memory log is gone).
11. Open `/` without a room: the NPC mode works as before.

**Optional automated tests** (marked `*` in the tasks): Match_App Properties 1 to 5 with `fast-check`, and the PoseBuffer Property 6.

## Risks and Open Points

1. **Node import in the browser path.** `@syncengine/client` imports `@syncengine/transport`, whose entry point also exports the Node WebSocket server adapter that imports `node:crypto`. In Vite dev this can fail at module load. First fix to try, in `client-web`: a `resolve.alias` that maps `node:crypto` to a three-line stub (`src/shims/node-crypto.ts`) that re-exports `crypto.randomUUID`. It is never called in the browser. Second fix: a 40-line `Transport` adapter over the platform `WebSocket` inside `net-client`. Third: ask the owner to split the SyncEngine export (`@syncengine/transport/client`). The spike decides which one is needed. No SyncEngine package is changed without the owner's decision.
2. **Linking a separate workspace.** `link:` dependencies resolve through the root `node_modules`. The spike checks that `tsc` (TypeScript 6 and 7 here, 5.7 there) reads the `.d.ts` files, that Vite follows the symlinks (`server.fs.allow` must include the repository root), and that the Node server can import the packages.
3. **Rules agree only if the config agrees.** The fingerprint refuses a mismatched client at join. Editing `rules` or the spawn list therefore needs a server restart and a page reload. This is shown to the player, not hidden.
4. **Client-trusted geometry.** Poses and hit claims are not verified. Accepted for localhost. The seams in Requirement 14.6 keep the door open.
5. **Spawn quality.** One random point can land near the enemy. A later improvement is to draw three candidates with `ctx.rng` and let the client pick the farthest from visible enemies. Not built now.
6. **Respawn clock.** Respawn timing uses the server's entry time for validation and the browser's own timer after it observed the death, so the two clocks are never compared.
7. **Room lease.** SyncEngine's in-process lease lapses after 60 seconds without a logged action and then refuses the next join. The match server sets a lease time of 7 days. For several servers a timer that renews the leases of open rooms is needed (see SPIKE-SYNCENGINE.md).
8. **Memory log.** A server restart empties every room. `@syncengine/persistence-sqlite` can be added later per room without changing the app.
8. **Browser throttling.** A background tab can run `requestAnimationFrame` slowly. Poses stop for such a tab and the others hide it after 5 s. This is acceptable for testing with visible tabs; with two windows side by side both stay active.

## Design patterns (named here, not in code comments)

Event Sourcing (the match log and `MatchState` as a fold over it), Adapter (Net_Client for the Match_Session port, the Remote_Actor for `ActorFeed`), Strategy (Offline_Mode and Match_Mode behind `GameMode`), Observer (session listeners), Chain of Responsibility (the transport wrapper in front of the gateway, SyncEngine's middleware), Factory (`createMatchApp`, `createNetClient`, `createMatchServer`), Registry (Actor_Registry, Weapon_Registry), Repository (the log store port), Builder (SyncEngine's server builder).

## Scalability and isolation

- All match state lives in SyncEngine rooms, one isolated state, mailbox, ephemeral channel and rate limit bucket per room. The Match_Server holds only a map from connection to player.
- Stores, clock, hash, transport, authenticator, scheduler and the WebSocket factory are injected. No module-level mutable state; ESLint keeps that rule.
- Per-player buffers belong to the Remote_Actor and are freed on removal. The per-frame path adds no allocation beyond the snapshots.
- More rooms, more players or another node: set `maxRooms` and `maxPlayers`, give the builder a shared lease or a SQLite store. Nothing in the rules or the client changes.
