# Spike: SyncEngine inside game2

Task 1 of `.kiro/specs/multiplayer-match`. Code: `spike/syncengine/` (a throwaway workspace member). Run on Node 24.15.0, pnpm 12.18.0.

Result: **it works. No SyncEngine package was changed.** Three things in the design had to change (see "Corrections").

## What was tested

- Node: `pnpm --filter @game2/spike-syncengine node-spike` starts a real SyncEngine server (rooms, gateway, `ws` server transport, in-memory store) with a custom authenticator and a transport wrapper, and two real `createSyncClient` clients over WebSockets. All 10 checks pass:
  - two clients join one room; join actions are accepted; both mirrors show both players with the clock-stamped time
  - an ephemeral message reaches only the other player, and a forged player id (`p: "bob"` sent by alice) arrives as `alice`
  - 30 ephemeral messages per second all pass; a burst of 200 delivers 60 and the sender gets 140 `RATE_LIMITED` errors (limit configured as burst 60, one token per 25 ms)
  - closing a connection logs a `leave` that the other mirror sees; the same player can rejoin with a new session
  - invalid credentials are refused and the refusal can be observed
- Browser: `pnpm --filter @game2/spike-syncengine dev` (Vite) loads `@syncengine/client`, `@syncengine/transport` and `@syncengine/canonical`, computes SHA-256 correctly, connects to the spike server and reaches `joined`. `vite build` succeeds (34 modules, 15 KB). `tsc` (TypeScript 7.0.2, from `@typescript/native`) and `tsc6` (6.0.3) both read the linked packages' `.d.ts` files with no error.

## Versions and setup facts

- Linking: `"@syncengine/<name>": "link:../../../packages/<name>"` works from a game2 workspace member. `ws` 8.22.1 and `@types/ws` 8.18.2 are the versions the root pins.
- `pnpm-workspace.yaml` of game2 now lists `spike/*` as well as `packages/*`.
- In game2, the binary `tsc` is TypeScript 7 (the `@typescript/native` alias) and `tsc6` is TypeScript 6.
- **The root `pnpm build` (`tsc -b`) fails** because the root `tsconfig.json` references `pokemon/packages/*`, which is not on disk. The `dist` folders of the SyncEngine packages already exist. To refresh them, build only the packages we use:
  `pnpm exec tsc -b packages/contracts packages/canonical packages/transport packages/client packages/ephemeral packages/engine packages/rooms packages/gateway packages/store packages/log` (run in the repository root). This exits 0.

## The `node:crypto` problem is real, and the alias fixes it

Without a fix, the browser throws on load: `Module "node:crypto" has been externalized for browser compatibility. Cannot access "node:crypto.randomUUID"` from `packages/transport/dist/ws-server.js` line 1, because `@syncengine/client` imports the transport entry point, which also exports the Node server adapter.

Fix used: a Vite `resolve.alias` that maps `node:crypto` to `src/shims/node-crypto.ts`, which exports `randomUUID` by delegating to `globalThis.crypto.randomUUID()`. It is never called in the browser. It works in `vite dev` and `vite build`. Vite also needs `server.fs.allow` to include the repository root (the linked packages are outside game2).

A proper fix would be to split the SyncEngine transport entry point into a browser part and a server part. That is a core change and was not made.

## Corrections to the design

1. **The server must not call `server.submit` to log `leave`.** It logs the entry, but nothing sends it to the connected clients: the fan-out to members happens inside the gateway after its own submit. The first attempt showed the leave in the log (seq 3) while the other mirror never saw it. Working method: in the transport wrapper, when a connection closes, first hand the gateway a `leave` action message as if that connection had sent it (the gateway still knows the identity), then pass the close on. Use `baseSeq: 0` (no paths, so no conflict check applies) and the action id `leave-<session>` (dedupe).
2. **`SyncClient` says `joined` as soon as the join message is sent, and it never reports a refused join.** A refusal arrives as a `reject` message with action id `join`, which nothing in the client handles. The Net_Client has to wrap the transport it gives to `createSyncClient` and watch for that `reject`. The same path carries "unauthenticated", "unknown room" and "lastSeq is beyond head" (server restarted).
3. **A dropped connection can remove a player who is still there.** When a connection drops, the server logs `leave` for the old connection's session. A fast reconnect keeps the same session id, so the late `leave` can remove a player who has already come back. The Net_Client therefore re-submits `join` whenever the player is missing from the state while connected (checked on every state change), not only once after a status change.

## Notes

- The in-memory log store is shared by every room of one server, and a room's state is rebuilt from it on reopen.
- The connection id in ephemeral messages is a random UUID per connection.
- The spike server's `--serve` mode keeps a server on port 8799 for browser tests.

## Found while building the server and the client

4. **A room's ownership lease runs out after 60 seconds without a logged action.** SyncEngine renews it only when someone joins or submits an action. Poses are unlogged, so a quiet room lost its lease, and the next join failed with "room X is owned by another node". The match server sets `leaseTtl` to 7 days (one server owns every room). Several servers sharing rooms would need a timer that renews the leases of open rooms. Checked: a join 68 seconds after the room went idle now works.
5. **A close needs a unique leave action id.** The leave of a connection uses the action id `leave-<session>-<connection>`. With only the session in the id, a second close of the same page (a reconnect that drops again) would be dropped as a duplicate and the player would stay in the room.
6. **`@syncengine/client` reports the room state after a refused join as "joined".** See correction 2 above; the net client reads the refusal from the transport.
7. **Background processes on Windows:** a Vite dev server started earlier can keep running after its terminal is closed and keep port 5173 with an old config. Stop the process (not only the terminal) when ports look taken.
