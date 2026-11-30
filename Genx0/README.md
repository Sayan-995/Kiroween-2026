# Genx0

A multiplayer first-person battle royale in the browser where soldiers turn into animals. Up to 16 players drop onto an island, shoot it out, and change into an eagle that dive-bombs, a snake with a venomous bite, or Kong, who leaps and slams the ground.

This is the second of the two apps that prove the SyncEngine template. The first is the [whiteboard](../whiteboard/README.md). Both use the same rooms, reconnect, rate limits and hash-chained log; only the rules and the UI differ.

**Play online:** https://kiroween-game2.pages.dev

## How a match works

1. One player presses **Create room** and gets a 6-character code. A 3-minute lobby starts.
2. Friends type the code and press **Join**.
3. When the countdown ends, everyone appears on the island at the same moment, at least 20 m apart.
4. The match lasts 10 minutes. Most kills wins. Hold **Tab** for the leaderboard.

**Practice offline** skips the lobby and puts you against an NPC soldier. **How to Play** on the start screen teaches the controls in six short stages.

## Controls

| Input | Soldier |
|---|---|
| W, A, S, D | Move |
| Mouse or arrow keys | Look (click the game once to lock the mouse, Esc releases it) |
| Left mouse | Fire |
| Right mouse | Aim down the sights |
| Shift | Sprint |
| Space | Jump |
| R | Reload |
| Hold T | Open the animal ring, light an animal with the mouse, let go to change (or press 1, 2 or 3 while it is open). As an animal, T changes back |
| Tab | Leaderboard |
| M | Mute |

| Animal | Moves | Attack (left mouse) |
|---|---|---|
| Eagle | Space takes off, W flies where you look, Shift glides | Hold to aim a dive at a marker, release to strike: 50 damage within 2.5 m |
| Snake | Slithers, Shift is faster | Hold to aim a ring, release to strike: 10 damage, then venom until the target finds a health kit |
| Kong | Walks and runs, climbs small steps | Hold to aim a leap of 14 to 38 m, release to jump: the landing hits everyone within 5 m for 50 |

In a match an animal lasts 30 seconds and cannot shoot. T changes back early. Health kits (white with a red cross) and ammo packs appear closer to you the more you need them, and only you can see yours.

## Run it locally

You need Node.js 20 or newer, pnpm 12 (`corepack enable`), a browser with WebGL 2 and a graphics card, and about 1 GB of free disk space.

```sh
pnpm install              # at the repository root: the SyncEngine packages
cd Genx0
pnpm install              # the game packages
pnpm assets:prepare       # copies models, textures and sounds into the client and builds the collision data
pnpm assets:trees         # cuts the trees out of the tree pack
pnpm dev                  # builds everything, then starts the server and the client
```

Open http://localhost:5173. The match server listens on port 8787. Other PCs on the same network can join through the "Network" address that Vite prints. The first load takes 10 to 30 seconds.

| Problem | Fix |
|---|---|
| Error about missing collision data or a file under `/assets` | Run `pnpm assets:prepare` again |
| Trees look flat | Run `pnpm assets:trees` |
| `EADDRINUSE` on port 5173 or 8787 | Stop the other copy that is still running |
| Low frame rate | F8 turns off glow, F7 tree shadows, F6 hides trees, F3 shows draw calls |

## Checks

```sh
pnpm lint
pnpm test
pnpm match-smoke          # starts a server and drives it with real clients: 40 multiplayer checks
```

## How it uses SyncEngine

The match rules in `packages/match-app` are a SyncEngine `AppDefinition`, the same contract the whiteboard implements. Joining, leaving, hits, deaths, respawns, transformations, bites and pickups are actions: the server checks each one against the rules and appends it to the room's hash-chained log. Damage is whole numbers and uses SyncEngine's seeded random source, so the client can predict a hit and the server reaches the same result. Positions and aim, about 20 times a second, go over SyncEngine's unlogged presence channel.

```
packages/contracts       types and ports
packages/sim             movement simulation (no DOM, no rendering, no physics library)
packages/match-app       the match rules as a SyncEngine app
packages/net-client      the browser and Node client on SyncEngine
packages/match-server    the server: SyncEngine rooms and gateway on a WebSocket port
packages/match-smoke     the multiplayer smoke test
packages/terrain-assets  asset preparation and the collision file reader
packages/physics-rapier  Rapier physics
packages/client-web      the Vite and Three.js client
creatures/               code-driven animal animation
config/                  match rules, animal forms, spawn points and tuning (JSON)
infra/                   deployment: Cloudflare Pages for the client, Azure Container Apps for the server
```

Tuning lives in `config/`: `match.json` (health, damage, timings, player limits), `forms.json` (every animal's speed, attacks and hit boxes) and `npc.json`. Restart the server and reload the page after a change.

## More

- Full reference (every control, rule, asset and number): [`docs/reference.md`](docs/reference.md)
- Deploying: [`infra/README.md`](infra/README.md) and [`infra/RELEASE.md`](infra/RELEASE.md)
- Specs written with Kiro: [`.kiro/specs/`](.kiro/specs/)
- Asset credits: [`../CREDITS.md`](../CREDITS.md)
