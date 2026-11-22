import type { AddressInfo } from 'node:net';
import { createMatchApp } from '@game2/match-app';
import type { MatchRules, ServerOptions } from '@game2/match-app';
import { createGateway } from '@syncengine/gateway';
import type { Gateway } from '@syncengine/gateway';
import { createServer } from '@syncengine/rooms';
import { createWsServerTransport } from '@syncengine/transport';
import type { Clock, HashAlgorithm, LogStore, Middleware } from '@syncengine/contracts';
import { WebSocketServer } from 'ws';
import { createMatchAuthenticator } from './authenticator.js';
import { createConnectionRegistry } from './connections.js';
import { withMatchEdges } from './edges.js';

export interface MatchServerDeps {
  readonly rules: MatchRules;
  readonly server: ServerOptions;
  /** Logical time of the log entries. The host chooses what it means; here epoch milliseconds. */
  readonly clock: Clock;
  readonly hash: HashAlgorithm;
  readonly store: LogStore;
  readonly host: string;
  readonly log: (line: string) => void;
}

export interface MatchServer {
  /** Resolves with the port the server listens on. */
  start(): Promise<number>;
  stop(): Promise<void>;
}

/** Actions per second one player may send (burst 30). A player fires 10 times per second at most. */
const ACTION_RATE = { capacity: 30, refillTokens: 15, refillInterval: 1000 } as const;
/** Ephemeral messages: 40 per second (burst 60) cover 20 poses and 10 shot notices per second with room to spare. */
const EPHEMERAL_RATE = { capacity: 60, refillEvery: 25 } as const;

/**
 * How long a room's ownership lasts without being renewed (milliseconds, the clock's unit). SyncEngine renews it only
 * when someone joins or submits an action, so a quiet room (players only moving, which is unlogged) would lose it after
 * the default 60 seconds and the next join would fail with "owned by another node". One server owns every room, so the
 * lease is made long. Several servers sharing rooms would need a timer that renews the leases of open rooms instead.
 */
const LEASE_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Builds the match server from injected parts: rooms and the log from SyncEngine, the shared match rules, a WebSocket
 * transport, an authenticator and the small wrapper that logs `leave` and stamps player ids. Nothing is global.
 */
export function createMatchServer(deps: MatchServerDeps): MatchServer {
  const { log } = deps;
  const connections = createConnectionRegistry();
  const openRooms = new Set<string>();

  // Rejected joins and respawns are never logged by SyncEngine; this only prints them for the person running the server.
  const rejectionLog: Middleware = {
    async handle(env, ctx, next) {
      const outcome = await next();
      if (!outcome.ok && (env.action.type === 'join' || env.action.type === 'respawn')) {
        log(`room ${ctx.room}: ${ctx.actor} ${env.action.type} refused: ${outcome.message}`);
      }
      return outcome;
    },
  };

  const server = createServer(createMatchApp({ rules: deps.rules, hash: deps.hash }))
    .store(deps.store)
    .clock(deps.clock)
    .hashAlgorithm(deps.hash)
    .rateLimit(ACTION_RATE)
    .ephemeralRateLimit(EPHEMERAL_RATE)
    .maxRooms(deps.server.maxRooms)
    .leaseTtl(LEASE_TTL_MS)
    .use(rejectionLog)
    .build();

  let wss: WebSocketServer | undefined;
  let gateway: Gateway | undefined;

  return {
    async start() {
      const sockets = new WebSocketServer({ host: deps.host, port: deps.server.port });
      await new Promise<void>((resolve, reject) => {
        sockets.once('listening', () => resolve());
        sockets.once('error', reject);
      });
      wss = sockets;
      const transport = withMatchEdges(createWsServerTransport({ server: sockets }), connections, {
        onLeave: (who) => log(`room ${who.room}: ${who.player} disconnected`),
      });
      const authenticator = createMatchAuthenticator(connections, {
        onAccepted(who) {
          if (!openRooms.has(who.room)) {
            openRooms.add(who.room);
            log(`room ${who.room}: opened`);
          }
          log(`room ${who.room}: ${who.player} connected`);
        },
        onRefused: (reason) => log(`join refused: ${reason}`),
      });
      gateway = createGateway({ transport, server, store: deps.store, authenticator });
      gateway.start();
      const port = (sockets.address() as AddressInfo).port;
      log(`listening on ws://${deps.host}:${port}`);
      return port;
    },

    async stop() {
      gateway?.stop();
      gateway = undefined;
      const sockets = wss;
      wss = undefined;
      if (sockets !== undefined) await new Promise<void>((resolve) => sockets.close(() => resolve()));
      await server.close();
    },
  };
}
