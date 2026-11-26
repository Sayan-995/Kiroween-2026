/// <reference types="vite/client" />
interface ImportMetaEnv {
  /** Build-time WebSocket address for the sync engine (ws:// or wss://). */
  readonly VITE_WS_URL?: string;
}
