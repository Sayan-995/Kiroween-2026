// Spike (task 1.2): do the SyncEngine client packages load in a Vite browser build?
import { createSha256, rngForEntry } from '@syncengine/canonical';
import { createSyncClient } from '@syncengine/client';
import type { Scheduler } from '@syncengine/client';
import { createWsClientTransport, decodeMessage, encodeMessage } from '@syncengine/transport';

const out = document.querySelector<HTMLPreElement>('#out');
const lines: string[] = [];
const say = (line: string): void => {
  lines.push(line);
  if (out !== null) out.textContent = lines.join('\n');
};

const hash = createSha256();
say(`sha256 of empty input starts with ${Array.from(hash.digest(new Uint8Array())).slice(0, 4).map((b) => b.toString(16).padStart(2, '0')).join('')} (expect e3b0c442)`);
say(`rng draw ${rngForEntry(hash, 'room', 1).nextInt(1000)}`);
say(`encode/decode round trip: ${JSON.stringify(decodeMessage(encodeMessage({ type: 'ping' } as never)).ok)}`);

const scheduler: Scheduler = {
  schedule(delayMs, callback) {
    const handle = setTimeout(callback, delayMs);
    return () => clearTimeout(handle);
  },
};
const params = new URLSearchParams(location.search);
const port = params.get('port');
if (port !== null) {
  type State = { players: Record<string, number> };
  const client = createSyncClient<State, { type: string; payload: unknown }>({
    roomId: 'spike-room',
    app: {
      id: 'spike-join-leave',
      version: 1,
      actions: {},
      initialState: () => ({ players: {} }),
      validate: () => ({ ok: true }),
      apply: (s) => s,
    },
    rngFor: (seq) => rngForEntry(hash, 'spike-room', seq),
    actor: 'browser',
    credentials: JSON.stringify({ player: 'browser', session: 'sbrowser1' }),
    newActionId: () => crypto.randomUUID(),
    scheduler,
    createTransport: () => createWsClientTransport({ url: `ws://127.0.0.1:${port}` }),
  });
  client.onStateChange((state) => say(`connection state: ${state}`));
  client.start();
}
say('module graph loaded without errors');
