/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Build-time address of the match server (ws:// or wss://). Unset: the server is on the page's own host. */
  readonly VITE_MATCH_SERVER?: string;
}
