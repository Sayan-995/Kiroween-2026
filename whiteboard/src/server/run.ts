import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import type { Authenticator, AuthRequest, ConnectionId, Identity } from "@syncengine/contracts";
import { createGateway } from "@syncengine/gateway";
import { createWsServerTransport } from "@syncengine/transport";
import { createWhiteboardServer, type WhiteboardServerOptions } from "./create-server.js";

export interface RunOptions extends WhiteboardServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly authenticator?: Authenticator;
}

export const defaultAuthenticator: Authenticator = {
  async authenticate(_conn: ConnectionId, request: AuthRequest): Promise<Identity | undefined> {
    const cred = request.credentials?.trim();
    if (!cred) {
      return { actor: "guest-" + Math.floor(Math.random() * 10000), role: "editor" };
    }
    if (cred.startsWith("host")) {
      return { actor: cred, role: "host" };
    }
    if (cred.startsWith("observer")) {
      return { actor: cred, role: "observer" };
    }
    return { actor: cred, role: "editor" };
  },
};

export async function startWhiteboardServer(options?: RunOptions) {
  const port = options?.port ?? Number(process.env.PORT || 8080);
  const host = options?.host ?? "127.0.0.1";
  const authenticator = options?.authenticator ?? defaultAuthenticator;

  const { server, store, snapshotStore, clock } = createWhiteboardServer(options);

  const wss = new WebSocketServer({ port, host });
  const transport = createWsServerTransport({ server: wss, heartbeatIntervalMs: 0 });

  const gateway = createGateway({
    server,
    store,
    transport,
    authenticator,
  });

  gateway.start();

  await new Promise<void>((resolve) => {
    wss.once("listening", () => resolve());
  });

  const addr = wss.address() as AddressInfo;
  const actualPort = addr.port;
  const url = `ws://${host}:${actualPort}`;

  return {
    wss,
    gateway,
    server,
    store,
    snapshotStore,
    clock,
    port: actualPort,
    url,
    close: async () => {
      gateway.stop();
      await new Promise<void>((resolve) => {
        wss.close(() => resolve());
      });
      await server.close();
    },
  };
}

if (process.argv[1]?.endsWith("run.js") || process.argv[1]?.endsWith("run.ts")) {
  void startWhiteboardServer().then((s) => {
    console.log(`Whiteboard server listening on ${s.url}`);
  });
}
