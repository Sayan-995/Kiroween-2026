import type { AddressInfo } from "node:net";
import { WebSocketServer } from "ws";
import type { Authenticator } from "@syncengine/contracts";
import { createGateway } from "@syncengine/gateway";
import { createWsServerTransport } from "@syncengine/transport";
import { createWhiteboardServer, type WhiteboardServerOptions } from "./create-server.js";
import { createRoomAuthenticator } from "./room-auth.js";

export interface RunOptions extends WhiteboardServerOptions {
  readonly port?: number;
  readonly host?: string;
  readonly authenticator?: Authenticator;
}

export async function startWhiteboardServer(options?: RunOptions) {
  const port = options?.port ?? Number(process.env.PORT || 8080);
  const host = options?.host ?? process.env.HOST ?? "0.0.0.0";
  const authenticator = options?.authenticator ?? createRoomAuthenticator();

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
