// Public entry point of @game2/match-server. `main.ts` is the program; this exports the pieces for scripts and tests.
export { createMatchServer } from './server.js';
export type { MatchServer, MatchServerDeps } from './server.js';
export { createMatchAuthenticator, ROOM_ID_PATTERN } from './authenticator.js';
export { createConnectionRegistry } from './connections.js';
export type { ConnectionRecord, ConnectionRegistry } from './connections.js';
export { withMatchEdges } from './edges.js';
