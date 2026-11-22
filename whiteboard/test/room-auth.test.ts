import { describe, expect, it } from "vitest";
import fc from "fast-check";
import type { ConnectionId, RoomId } from "@syncengine/contracts";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { createGateway } from "@syncengine/gateway";
import { decodeMessage, encodeMessage, type ProtocolMessage } from "@syncengine/transport";
import { createWhiteboardServer } from "../src/server/create-server.js";
import { createRoomAuthenticator, type JoinCredentials } from "../src/server/room-auth.js";
import { newCanvasKeys } from "../src/ui/types.js";
import type { Shape } from "../src/domain/types.js";

const room = "room-1" as RoomId;
const conn = "c1" as ConnectionId;
const creds = (c: JoinCredentials) => JSON.stringify(c);

function setup() {
  const auth = createRoomAuthenticator();
  const keys = newCanvasKeys();
  const create = { editorKey: keys.editorKey, viewerKey: keys.viewerKey };
  const join = (credentials: string, roomId: RoomId = room) => auth.authenticate(conn, { roomId, credentials });
  return { auth, keys, create, join };
}

describe("room authenticator", () => {
  it("makes the creator host and maps shared keys to editor and observer", async () => {
    const { keys, create, join } = setup();
    await expect(join(creds({ name: "  Alice ", key: keys.hostKey, create }))).resolves.toEqual({ actor: "Alice", role: "host" });
    await expect(join(creds({ name: "Bob", key: keys.editorKey }))).resolves.toEqual({ actor: "Bob", role: "editor" });
    await expect(join(creds({ name: "Cy", key: keys.viewerKey }))).resolves.toEqual({ actor: "Cy", role: "observer" });
    // The host re-joining (refresh, reconnect) still sends `create`; it must stay host.
    await expect(join(creds({ name: "Alice", key: keys.hostKey, create }))).resolves.toEqual({ actor: "Alice", role: "host" });
  });

  it("ignores name prefixes when deciding the role", async () => {
    const { keys, create, join } = setup();
    await join(creds({ name: "a", key: keys.hostKey, create }));
    await expect(join(creds({ name: "host-evil", key: keys.editorKey }))).resolves.toMatchObject({ role: "editor" });
    await expect(join(creds({ name: "observer-x", key: keys.hostKey }))).resolves.toMatchObject({ role: "host" });
  });

  it("refuses unknown rooms, wrong keys and malformed credentials", async () => {
    const { keys, create, join } = setup();
    await expect(join(creds({ name: "Bob", key: keys.editorKey }))).rejects.toThrow("canvas not found");
    await join(creds({ name: "a", key: keys.hostKey, create }));
    const other = newCanvasKeys();
    await expect(join(creds({ name: "Bob", key: other.editorKey }))).rejects.toThrow("invalid invite link");
    // A second create for a known room cannot replace its keys.
    await expect(
      join(creds({ name: "Eve", key: other.hostKey, create: { editorKey: other.editorKey, viewerKey: other.viewerKey } })),
    ).rejects.toThrow("invalid invite link");
    for (const bad of [
      "",
      "host-evil",
      "{",
      "null",
      creds({ name: "   ", key: keys.editorKey }),
      creds({ name: "x".repeat(33), key: keys.editorKey }),
      creds({ name: "Bob", key: "e_not-a-uuid" }),
      creds({ name: "Bob", key: keys.editorKey, create }),
      creds({ name: "Bob", key: keys.hostKey, create: { editorKey: keys.hostKey, viewerKey: keys.viewerKey } }),
    ]) {
      await expect(join(bad), bad).rejects.toThrow("invalid credentials");
    }
  });

  it("keeps rooms separate per authenticator instance", async () => {
    const a = setup();
    await a.join(creds({ name: "a", key: a.keys.hostKey, create: a.create }));
    const other = createRoomAuthenticator();
    await expect(
      other.authenticate(conn, { roomId: room, credentials: creds({ name: "b", key: a.keys.editorKey }) }),
    ).rejects.toThrow("canvas not found");
  });

  it("grants host only for the exact host key, whatever the name", async () => {
    const { keys, create, join } = setup();
    await join(creds({ name: "a", key: keys.hostKey, create }));
    await fc.assert(
      fc.asyncProperty(fc.string({ minLength: 1, maxLength: 32 }), fc.constantFrom("host", "editor", "viewer", "random"), async (name, which) => {
        fc.pre(name.trim().length > 0);
        const key = which === "host" ? keys.hostKey : which === "editor" ? keys.editorKey : which === "viewer" ? keys.viewerKey : newCanvasKeys().editorKey;
        const result = await join(creds({ name, key })).catch((e: Error) => e.message);
        const expected = { host: "host", editor: "editor", viewer: "observer", random: "invalid invite link" }[which];
        expect(typeof result === "string" ? result : result?.role).toBe(expected);
      }),
    );
  });
});

describe("room keys through the gateway", () => {
  const shape: Shape = { id: "s1", kind: "rectangle", x: 0, y: 0, width: 10, height: 10, color: "#fff", createdAt: 0, createdBy: "x" };

  it("enforces roles end to end and never echoes a key", async () => {
    const fake = new FakeTransport();
    const { server, store } = createWhiteboardServer({ clock: new FakeClock(1_000) });
    createGateway({ transport: fake, server, store, authenticator: createRoomAuthenticator() }).start();
    const keys = newCanvasKeys();
    const create = { editorKey: keys.editorKey, viewerKey: keys.viewerKey };

    const wire: string[] = [];
    const send = (c: ConnectionId, msg: ProtocolMessage) => fake.clientSend(c, encodeMessage(msg));
    const received = (c: ConnectionId): ProtocolMessage[] =>
      fake.drain(c).map((raw) => {
        wire.push(String(raw));
        const d = decodeMessage(raw);
        if (!d.ok) throw new Error(d.reason);
        return d.message;
      });
    const settle = async () => {
      for (let i = 0; i < 5; i++) await new Promise<void>((r) => setImmediate(r));
    };
    const joinAs = async (credentials: string, roomId: RoomId = room) => {
      const c = fake.connect();
      send(c, { type: "join", roomId, lastSeq: 0, credentials });
      await settle();
      return c;
    };
    const submit = async (c: ConnectionId, type: string, payload: unknown, actionId: string) => {
      send(c, { type: "action", roomId: room, signedAction: { action: { type, payload, actionId, baseSeq: 0, actor: "x" } } });
      await settle();
      return received(c).find((m) => (m.type === "ack" || m.type === "reject") && m.actionId === actionId);
    };

    const notFound = await joinAs(creds({ name: "Early", key: keys.editorKey }));
    expect(received(notFound)).toContainEqual(expect.objectContaining({ type: "reject", actionId: "join", rejection: expect.objectContaining({ message: "canvas not found" }) }));

    const host = await joinAs(creds({ name: "Alice", key: keys.hostKey, create }));
    const editor = await joinAs(creds({ name: "Bob", key: keys.editorKey }));
    const viewer = await joinAs(creds({ name: "Cy", key: keys.viewerKey }));
    const wrong = await joinAs(creds({ name: "Eve", key: newCanvasKeys().editorKey }));
    expect(received(wrong)).toContainEqual(expect.objectContaining({ type: "reject", actionId: "join", rejection: expect.objectContaining({ message: "invalid invite link" }) }));
    for (const c of [host, editor, viewer]) received(c);

    expect(await submit(viewer, "create_shape", { shape }, "v-1")).toMatchObject({ type: "reject", rejection: { code: "FORBIDDEN" } });
    expect(await submit(editor, "create_shape", { shape }, "e-1")).toMatchObject({ type: "ack", seq: 1 });
    const empty = { shapes: {}, claims: {}, deletedShapes: {} };
    expect(await submit(editor, "restore_board", { targetSeq: 0, snapshotState: empty }, "e-2")).toMatchObject({ type: "reject" });
    expect(await submit(host, "restore_board", { targetSeq: 0, snapshotState: empty }, "h-1")).toMatchObject({ type: "ack", seq: 2 });

    const entries = [];
    for await (const entry of store.read(room, 1, 10)) entries.push(entry);
    expect(entries.map((e) => e.signedAction.action.actor)).toEqual(["Bob", "Alice"]);
    const everything = JSON.stringify(entries) + wire.join("");
    for (const key of Object.values(keys)) expect(everything).not.toContain(key);
  });
});
