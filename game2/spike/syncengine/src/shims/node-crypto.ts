// Stand-in for `node:crypto` in the browser build. `@syncengine/transport` exports its Node WebSocket server
// adapter from the same entry point as its browser client adapter, and that adapter imports `randomUUID`.
// The browser never calls the server adapter, so this only has to exist. It delegates to the platform.
export const randomUUID = (): string => globalThis.crypto.randomUUID();
