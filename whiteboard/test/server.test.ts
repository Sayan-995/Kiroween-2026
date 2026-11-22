import { describe, expect, it } from "vitest";
import { ErrorCodes, type ConnectionId, type RoomId } from "@syncengine/contracts";
import { FakeClock, FakeTransport } from "@syncengine/test-kit";
import { everyNEntries } from "@syncengine/replay";
import { createGateway } from "@syncengine/gateway";
import { decodeMessage, encodeMessage, type ProtocolMessage } from "@syncengine/transport";
import { createWhiteboardServer, WHITEBOARD_PERMISSIONS } from "../src/server/create-server.js";
import { startWhiteboardServer } from "../src/server/run.js";
import { prefixAuthenticator } from "./prefix-authenticator.js";
import type { Shape, WhiteboardState } from "../src/domain/types.js";

const sampleShape: Shape = {
  id: "rect-srv-1",
  kind: "rectangle",
  x: 10,
  y: 20,
  width: 100,
  height: 50,
  color: "#10b981",
  label: "Server Tested Box",
  createdAt: 0,
  createdBy: "alice",
};

describe("whiteboard server & gateway integration", () => {
  it("enforces role permissions: editor can create, observer is rejected", async () => {
    const mockTime = 100;
    const { server } = createWhiteboardServer({ clock: { now: () => mockTime } });
    const roomId = "test-room" as RoomId;

    await server.join(roomId, "alice", "editor");
    await server.join(roomId, "bob", "observer");

    // Alice (editor) creates shape -> Allowed
    const aliceOutcome = await server.submit(roomId, {
      action: {
        type: "create_shape",
        payload: { shape: sampleShape },
        actor: "alice",
        actionId: "a-1",
        baseSeq: 0,
      },
    });
    expect(aliceOutcome.ok).toBe(true);
    if (aliceOutcome.ok) {
      expect(aliceOutcome.entry.seq).toBe(1);
    }

    // Bob (observer) tries to create shape -> FORBIDDEN
    const bobOutcome = await server.submit(roomId, {
      action: {
        type: "create_shape",
        payload: { shape: { ...sampleShape, id: "rect-srv-2" } },
        actor: "bob",
        actionId: "b-1",
        baseSeq: 1,
      },
    });
    expect(bobOutcome.ok).toBe(false);
    if (!bobOutcome.ok) {
      expect(bobOutcome.code).toBe(ErrorCodes.FORBIDDEN);
    }
  });

  it("handles full Gateway lifecycle: join, actor stamping, broadcast, and catch-up", async () => {
    const clock = new FakeClock(1_000);
    const fake = new FakeTransport();
    const { server, store } = createWhiteboardServer({ clock });

    const gateway = createGateway({
      transport: fake,
      server,
      store,
      authenticator: prefixAuthenticator,
    });
    gateway.start();

    const roomId = "whiteboard-live" as RoomId;

    const connect = (): ConnectionId => fake.connect();
    const send = (conn: ConnectionId, msg: ProtocolMessage): void => fake.clientSend(conn, encodeMessage(msg));
    const received = (conn: ConnectionId): ProtocolMessage[] =>
      fake.drain(conn).map((raw) => {
        const decoded = decodeMessage(raw);
        if (!decoded.ok) throw new Error(decoded.reason);
        return decoded.message;
      });

    const settle = async (): Promise<void> => {
      for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve));
    };

    // 1. Alice connects as editor
    const aliceConn = connect();
    send(aliceConn, { type: "join", roomId, credentials: "alice", lastSeq: 0 });
    await settle();

    // 2. Bob connects as observer
    const bobConn = connect();
    send(bobConn, { type: "join", roomId, credentials: "observer-bob", lastSeq: 0 });
    await settle();

    // Alice submits create_shape with impersonated actor
    send(aliceConn, {
      type: "action",
      roomId,
      signedAction: {
        action: {
          type: "create_shape",
          payload: { shape: sampleShape },
          actionId: "act-1",
          baseSeq: 0,
          actor: "fake-admin-impersonator", // Gateway must overwrite this!
        },
      },
    });
    await settle();

    // Verify Alice received AckMessage
    const aliceMsgs = received(aliceConn);
    const ack = aliceMsgs.find((m) => m.type === "ack");
    expect(ack).toBeDefined();
    if (ack && ack.type === "ack") {
      expect(ack.seq).toBe(1);
    }

    // Verify Bob received EntryMessage with verified actor "alice"
    const bobMsgs = received(bobConn);
    const entryMsg = bobMsgs.find((m) => m.type === "entry");
    expect(entryMsg).toBeDefined();
    if (entryMsg && entryMsg.type === "entry") {
      expect(entryMsg.entry.seq).toBe(1);
      expect(entryMsg.entry.signedAction.action.actor).toBe("alice"); // Anti-spoofing verified!
    }

    // 3. Bob (observer) attempts to move shape -> Rejected with FORBIDDEN
    send(bobConn, {
      type: "action",
      roomId,
      signedAction: {
        action: {
          type: "move_shape",
          payload: { id: "rect-srv-1", dx: 10, dy: 10 },
          actionId: "bob-act-1",
          baseSeq: 1,
          actor: "observer-bob",
        },
      },
    });
    await settle();

    const bobRejectMsgs = received(bobConn);
    const reject = bobRejectMsgs.find((m) => m.type === "reject");
    expect(reject).toBeDefined();
    if (reject && reject.type === "reject") {
      expect(reject.rejection.code).toBe(ErrorCodes.FORBIDDEN);
    }

    // 4. Carol connects after entry #1 was committed with lastSeq: 0 -> Receives CatchUpMessage
    const carolConn = connect();
    send(carolConn, { type: "join", roomId, credentials: "carol", lastSeq: 0 });
    await settle();

    const carolMsgs = received(carolConn);
    const catchUp = carolMsgs.find((m) => m.type === "catch-up");
    expect(catchUp).toBeDefined();
    if (catchUp && catchUp.type === "catch-up") {
      expect(catchUp.entries.length).toBe(1);
      expect(catchUp.entries[0]!.seq).toBe(1);
    }

    gateway.stop();
  });

  it("snapshots state according to snapshot policy", async () => {
    const clock = new FakeClock(1_000);
    const { server, snapshotStore } = createWhiteboardServer({
      clock,
      snapshotPolicy: everyNEntries(2),
    });
    const roomId = "snap-room" as RoomId;
    await server.join(roomId, "alice", "editor");

    await server.submit(roomId, {
      action: {
        type: "create_shape",
        payload: { shape: sampleShape },
        actor: "alice",
        actionId: "act-1",
        baseSeq: 0,
      },
    });
    const snap1 = await snapshotStore.nearest(roomId, 1);
    expect(snap1).toBeUndefined();

    await server.submit(roomId, {
      action: {
        type: "move_shape",
        payload: { id: "rect-srv-1", dx: 5, dy: 5 },
        actor: "alice",
        actionId: "act-2",
        baseSeq: 1,
      },
    });
    const snap2 = await snapshotStore.nearest(roomId, 2);
    expect(snap2).toBeDefined();
    expect(snap2?.seq).toBe(2);
    expect((snap2?.state as WhiteboardState | undefined)?.shapes["rect-srv-1"]?.x).toBe(15);
  });

  it("exports startWhiteboardServer and default permissions correctly", () => {
    expect(WHITEBOARD_PERMISSIONS.host).toContain("*");
    expect(WHITEBOARD_PERMISSIONS.editor).toContain("create_shape");
    expect(WHITEBOARD_PERMISSIONS.observer).toEqual([]);
    expect(typeof startWhiteboardServer).toBe("function");
  });

  it("keeps accepting actions after the canvas sits idle for longer than a minute", async () => {
    const clock = new FakeClock(1_000);
    const { server } = createWhiteboardServer({ clock });
    const roomId = "idle-room" as RoomId;
    await server.join(roomId, "alice", "editor");
    clock.advance(10 * 60_000);
    const outcome = await server.submit(roomId, {
      action: { type: "create_shape", payload: { shape: sampleShape }, actor: "alice", actionId: "idle-1", baseSeq: 0 },
    });
    expect(outcome.ok).toBe(true);
  });
});
