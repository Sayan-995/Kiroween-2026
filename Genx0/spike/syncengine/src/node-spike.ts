// Spike (task 1.1): can game2 run SyncEngine as a library?
// A tiny join/leave app, a custom authenticator, a transport wrapper that stamps the player id on ephemeral
// messages and logs `leave` when a connection closes, and two real WebSocket clients.
// Run: pnpm --filter @game2/spike-syncengine node-spike
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { createSha256, rngForEntry } from '@syncengine/canonical';
import { createSyncClient } from '@syncengine/client';
import type { Scheduler, SyncClient } from '@syncengine/client';
import { createGateway } from '@syncengine/gateway';
import { createServer } from '@syncengine/rooms';
import { createMemoryLogStore } from '@syncengine/store';
import { createWsClientTransport, createWsServerTransport, decodeMessage, encodeMessage } from '@syncengine/transport';
import type { ClientSocket } from '@syncengine/transport';
import type { AppDefinition, Authenticator, ConnectionId, Schema, Transport, TransportHandler } from '@syncengine/contracts';
import { WebSocket, WebSocketServer } from 'ws';

interface State {
  readonly players: Readonly<Record<string, number>>;
}
type Action = { type: 'join'; payload: Record<string, never> } | { type: 'leave'; payload: Record<string, never> };

const anything: Schema = { safeParse: () => ({ success: true }) };
const app: AppDefinition<State, Action> = {
  id: 'spike-join-leave',
  version: 1,
  actions: { join: { schema: anything }, leave: { schema: anything } },
  initialState: () => ({ players: {} }),
  validate: () => ({ ok: true }),
  apply(state, action, ctx) {
    if (action.type === 'join') return { players: { ...state.players, [ctx.actor]: ctx.time } };
    const { [ctx.actor]: _gone, ...rest } = state.players;
    return { players: rest };
  },
};

const ROOM = 'spike-room';
const hash = createSha256();
const results: string[] = [];
const check = (name: string, ok: boolean, detail = ''): void => {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `  (${detail})`}`);
};
const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(cond: () => boolean, what: string, ms = 5000): Promise<void> {
  const started = Date.now();
  while (!cond()) {
    if (Date.now() - started > ms) throw new Error(`timed out waiting for ${what}`);
    await sleep(5);
  }
}

// ---- server side -------------------------------------------------------------------------------------------
interface Record3 {
  readonly room: string;
  readonly player: string;
  readonly session: string;
}
const connections = new Map<ConnectionId, Record3>();

const authenticator: Authenticator = {
  async authenticate(conn, request) {
    try {
      const parsed = JSON.parse(request.credentials ?? '') as { player?: unknown; session?: unknown };
      const ok = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;
      if (typeof parsed.player !== 'string' || typeof parsed.session !== 'string') return undefined;
      if (!ok.test(parsed.player) || !ok.test(parsed.session)) return undefined;
      connections.set(conn, { room: request.roomId, player: parsed.player, session: parsed.session });
      return { actor: parsed.player, role: 'member' };
    } catch {
      return undefined;
    }
  },
};

/**
 * Wraps the raw transport in front of the gateway:
 * - stamps the authenticated player id into every inbound ephemeral message;
 * - when a connection closes, first feeds the gateway a `leave` action as if that connection had sent it. The gateway
 *   still knows who it is, so the action takes the normal path and is broadcast to the other members. Calling
 *   `server.submit` directly would log the entry but would not fan it out to connected clients.
 */
function withEdges(inner: Transport, onLeave: (who: Record3) => void): Transport {
  return {
    listen(handler: TransportHandler) {
      inner.listen({
        onConnect: (conn) => handler.onConnect(conn),
        onMessage(conn, msg) {
          const decoded = decodeMessage(msg);
          if (decoded.ok && decoded.message.type === 'ephemeral-send') {
            const who = connections.get(conn);
            const payload = decoded.message.payload;
            if (who === undefined || typeof payload !== 'object' || payload === null) return;
            handler.onMessage(conn, encodeMessage({ ...decoded.message, payload: { ...payload, p: who.player } }));
            return;
          }
          handler.onMessage(conn, msg);
        },
        onClose(conn) {
          const who = connections.get(conn);
          connections.delete(conn);
          if (who !== undefined) {
            onLeave(who);
            handler.onMessage(
              conn,
              encodeMessage({
                type: 'action',
                roomId: who.room,
                signedAction: { action: { type: 'leave', payload: {}, actionId: `leave-${who.session}`, baseSeq: 0, actor: who.player } },
              }),
            );
          }
          handler.onClose(conn);
        },
      });
    },
    send: (conn, msg) => inner.send(conn, msg),
    close: (conn) => inner.close(conn),
  };
}

const store = createMemoryLogStore();
const server = createServer(app)
  .clock({ now: () => Date.now() })
  .store(store)
  .hashAlgorithm(hash)
  .ephemeralRateLimit({ capacity: 60, refillEvery: 25 })
  .build();

const leaveLog: string[] = [];
const serveOnly = process.argv.includes('--serve');
const wss = new WebSocketServer({ port: serveOnly ? 8799 : 0, host: '127.0.0.1' });
await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
const url = `ws://127.0.0.1:${(wss.address() as AddressInfo).port}`;
const transport = withEdges(createWsServerTransport({ server: wss, heartbeatIntervalMs: 0 }), (who) => {
  leaveLog.push(`${who.player}: connection closed, leave sent through the gateway`);
});
const gateway = createGateway({ transport, server, store, authenticator });
gateway.start();
if (serveOnly) {
  console.log(`serving on ${url}`);
  setInterval(() => undefined, 60_000);
  await new Promise<void>(() => undefined);
}

// ---- clients -----------------------------------------------------------------------------------------------
const scheduler: Scheduler = {
  schedule(delayMs, callback) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};

/**
 * SyncClient says "joined" once the join message is sent, and never reports that the server refused it.
 * The refusal arrives as a `reject` with action id `join`, so the net client watches the transport it hands over.
 */
function withJoinRefusals(inner: Transport, onRefused: (message: string) => void): Transport {
  return {
    listen(handler: TransportHandler) {
      inner.listen({
        ...handler,
        onMessage(conn, msg) {
          const decoded = decodeMessage(msg);
          if (decoded.ok && decoded.message.type === 'reject' && decoded.message.actionId === 'join') {
            onRefused(decoded.message.rejection.message);
          }
          handler.onMessage(conn, msg);
        },
      });
    },
    send: (conn, msg) => inner.send(conn, msg),
    close: (conn) => inner.close(conn),
  };
}

function connect(player: string, session: string, claim?: string) {
  const sockets: WebSocket[] = [];
  let refusal: string | undefined;
  const client: SyncClient<State> = createSyncClient<State, Action>({
    roomId: ROOM,
    app,
    rngFor: (seq) => rngForEntry(hash, ROOM, seq),
    actor: player,
    credentials: JSON.stringify({ player: claim ?? player, session }),
    newActionId: () => randomUUID(),
    scheduler,
    createTransport: () =>
      withJoinRefusals(
        createWsClientTransport({
          url,
          createSocket: (u) => {
            const socket = new WebSocket(u);
            sockets.push(socket);
            return socket as unknown as ClientSocket;
          },
        }),
        (message) => {
          refusal = message;
        },
      ),
  });
  let status = 'idle';
  client.onStateChange((s) => (status = s));
  const received: Array<{ from: string; payload: Record<string, unknown> }> = [];
  client.onEphemeral(({ from, payload }) => received.push({ from, payload: payload as Record<string, unknown> }));
  const errors: string[] = [];
  client.onEphemeralError((r) => errors.push(r.code));
  client.start();
  return { client, status: () => status, refusal: () => refusal, received, errors, kill: () => sockets.forEach((s) => s.terminate()), stop: () => client.close() };
}

try {
  const alice = connect('alice', 'sa1');
  const bob = connect('bob', 'sb1');
  await waitFor(() => alice.status() === 'joined' && bob.status() === 'joined', 'both clients joined');
  check('two clients join one room over real WebSockets', true, `${url}`);

  const joined = await Promise.all([alice.client.submit({ type: 'join', payload: {} }), bob.client.submit({ type: 'join', payload: {} })]);
  check('join actions are accepted', joined.every((r) => r.ok));
  await waitFor(() => Object.keys(alice.client.getState().players).length === 2 && Object.keys(bob.client.getState().players).length === 2, 'both see two players');
  check('both mirrors show both players (clock-stamped time in state)', true, JSON.stringify(alice.client.getState().players));

  // Ephemeral relay and identity stamping.
  alice.client.sendEphemeral({ k: 'pose', p: 'bob', n: 1 });
  await waitFor(() => bob.received.length >= 1, 'bob receives the ephemeral message');
  const first = bob.received[0]!;
  check('ephemeral message is relayed to the other player only', alice.received.length === 0);
  check('forged player id is replaced by the authenticated one', first.payload['p'] === 'alice', `payload.p=${String(first.payload['p'])}, from(connection id)=${first.from}`);

  // Rate limit: 30 messages per second pass; a burst of 200 does not all pass.
  bob.received.length = 0;
  for (let i = 0; i < 30; i += 1) {
    alice.client.sendEphemeral({ k: 'pose', n: 100 + i });
    await sleep(33);
  }
  await sleep(150);
  check('30 ephemeral messages per second all pass', bob.received.length === 30, `${bob.received.length}/30`);
  bob.received.length = 0;
  for (let i = 0; i < 200; i += 1) alice.client.sendEphemeral({ k: 'pose', n: 1000 + i });
  await sleep(300);
  check('a burst of 200 is limited', bob.received.length < 200 && bob.received.length >= 55, `delivered ${bob.received.length}/200, errors ${alice.errors.length}`);

  // Leave on connection close.
  bob.kill();
  await waitFor(() => !('bob' in alice.client.getState().players), 'leave logged for bob');
  check('closing a connection logs `leave` on the server and the other mirror sees it', true, leaveLog.join('; '));

  // Rejoin with the same player id and a new session.
  const bob2 = connect('bob', 'sb2');
  await waitFor(() => bob2.status() === 'joined', 'bob rejoined');
  const again = await bob2.client.submit({ type: 'join', payload: {} });
  check('the same player can rejoin with a new session', again.ok);
  await waitFor(() => 'bob' in alice.client.getState().players, 'alice sees bob again');

  // Bad credentials are refused.
  const intruder = connect('mallory', 'sm1', '../../etc');
  await waitFor(() => intruder.refusal() !== undefined, 'the refusal to reach the client');
  check('invalid credentials are refused and the refusal can be observed on the transport', true, `reason: "${intruder.refusal()}"; SyncClient status stays "${intruder.status()}"`);

  intruder.stop();
  bob2.stop();
  alice.stop();
  alice.kill();
  bob2.kill();
  intruder.kill();
} catch (error) {
  check('spike ran to the end', false, `${String(error)}; leaveLog=${JSON.stringify(leaveLog)}; connections=${connections.size}`);
} finally {
  gateway.stop();
  await new Promise<void>((resolve) => wss.close(() => resolve()));
  await server.close();
}

console.log(`Node ${process.version}`);
console.log(results.join('\n'));
process.exit(results.some((line) => line.startsWith('FAIL')) ? 1 : 0);
