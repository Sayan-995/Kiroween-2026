import { SERVER_URL_PATTERN } from './url-params.js';
export interface DefaultServerInput {
  /** The `VITE_MATCH_SERVER` build setting. Empty or undefined means it was not set. */
  readonly configured: string | undefined;
  /** The page's host name, used when nothing is configured. */
  readonly hostname: string;
  /** `server.port` from config/match.json. */
  readonly port: number;
}
/**
 * The server address used when the page address has no `?server=`.
 * A configured address wins; otherwise the server is expected on the page's own host.
 */
export function chooseDefaultServer(input: DefaultServerInput): string {
  const configured = input.configured?.trim() ?? '';
  if (configured === '') return `ws://${input.hostname}:${input.port}`;
  if (!SERVER_URL_PATTERN.test(configured)) {
    throw new Error(`VITE_MATCH_SERVER must be a ws:// or wss:// address, got "${configured}".`);
  }
  return configured;
}
