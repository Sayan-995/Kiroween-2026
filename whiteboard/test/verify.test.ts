import { describe, expect, it } from "vitest";
import type { RoomId } from "@syncengine/contracts";
import { createSha256, rngForEntry } from "@syncengine/canonical";
import { verifyExportLines } from "@syncengine/verify";
import { createWhiteboardServer } from "../src/server/create-server.js";
import { whiteboardApp } from "../src/domain/app.js";
import type { Shape } from "../src/domain/types.js";

describe("Slice 9: End-to-End Cryptographic Audit & Verification", () => {
  it("verifies an authentic whiteboard session export and detects single-byte tampering", async () => {
    const alg = createSha256();
    const roomId = "audit-room-1" as RoomId;
    const { server } = createWhiteboardServer();

    await server.join(roomId, "alice", "editor");
    await server.join(roomId, "bob", "editor");
    await server.join(roomId, "host-admin", "host");

    // 1. Alice creates Box 1 (Seq 1)
    const box1: Shape = {
      id: "box-1",
      kind: "rectangle",
      x: 10,
      y: 20,
      width: 120,
      height: 80,
      color: "#3b82f6",
      label: "User Auth Service",
      createdAt: 100,
      createdBy: "alice",
    };
    const s1 = await server.submit(roomId, {
      action: { type: "create_shape", payload: { shape: box1 }, actionId: "a1", baseSeq: 0, actor: "alice" },
    });
    expect(s1.ok).toBe(true);

    // 2. Bob creates Box 2 (Seq 2)
    const box2: Shape = {
      id: "box-2",
      kind: "ellipse",
      x: 250,
      y: 20,
      width: 100,
      height: 80,
      color: "#10b981",
      label: "Postgres DB",
      createdAt: 101,
      createdBy: "bob",
    };
    const s2 = await server.submit(roomId, {
      action: { type: "create_shape", payload: { shape: box2 }, actionId: "b1", baseSeq: 1, actor: "bob" },
    });
    expect(s2.ok).toBe(true);

    // 3. Alice claims Box 1 (Seq 3)
    const s3 = await server.submit(roomId, {
      action: { type: "claim_element", payload: { id: "box-1" }, actionId: "a2", baseSeq: 2, actor: "alice" },
    });
    expect(s3.ok).toBe(true);

    // 4. Alice moves Box 1 (Seq 4)
    const s4 = await server.submit(roomId, {
      action: { type: "move_shape", payload: { id: "box-1", dx: 30, dy: 15 }, actionId: "a3", baseSeq: 3, actor: "alice" },
    });
    expect(s4.ok).toBe(true);

    // 5. Alice releases Box 1 (Seq 5)
    const s5 = await server.submit(roomId, {
      action: { type: "release_element", payload: { id: "box-1" }, actionId: "a4", baseSeq: 4, actor: "alice" },
    });
    expect(s5.ok).toBe(true);

    // 6. Bob creates Connector between Box 1 and Box 2 (Seq 6)
    const conn1: Shape = {
      id: "conn-1",
      kind: "connector",
      fromShapeId: "box-1",
      toShapeId: "box-2",
      x: 40,
      y: 35,
      width: 210,
      height: 50,
      color: "#64748b",
      label: "SQL over TLS",
      createdAt: 105,
      createdBy: "bob",
    };
    const s6 = await server.submit(roomId, {
      action: { type: "create_shape", payload: { shape: conn1 }, actionId: "b2", baseSeq: 5, actor: "bob" },
    });
    expect(s6.ok).toBe(true);

    // 7. Verify internal room state
    const internalVerify = await server.verifyRoom(roomId);
    expect(internalVerify.ok).toBe(true);

    // 8. Export the room log to NDJSON stream
    const exportLines: string[] = [];
    for await (const line of server.exportRoom(roomId)) {
      exportLines.push(line);
    }
    expect(exportLines.length).toBeGreaterThanOrEqual(7); // 1 header + 6 entries

    const verifyOptions = {
      app: whiteboardApp,
      hashAlgorithm: alg,
      rngFor: (seq: number) => rngForEntry(alg, roomId, seq),
      roleOf: () => "replay",
    };

    // 9. Independent offline verification of the authentic log
    const outcome = await verifyExportLines(() => exportLines, verifyOptions);
    expect(outcome.ok).toBe(true);

    // 10. Tamper detection test 1: altering action payload in entry #4 (move dx from 30 to 999)
    const tamperedPayloadLines = exportLines.map((line) => {
      if (line.includes('"seq":4')) {
        return line.replace('"dx":30', '"dx":999');
      }
      return line;
    });
    expect(tamperedPayloadLines).not.toEqual(exportLines);

    const tamperedOutcome = await verifyExportLines(() => tamperedPayloadLines, verifyOptions);
    expect(tamperedOutcome.ok).toBe(false);
    if (!tamperedOutcome.ok && "failedAtSeq" in tamperedOutcome) {
      expect(tamperedOutcome.failedAtSeq).toBe(4);
    }

    // 11. Tamper detection test 2: altering actor identity in entry #2 (falsifying authorship)
    const tamperedActorLines = exportLines.map((line) => {
      if (line.includes('"seq":2')) {
        return line.replace('"actor":"bob"', '"actor":"impostor"');
      }
      return line;
    });

    const tamperedActorOutcome = await verifyExportLines(() => tamperedActorLines, verifyOptions);
    expect(tamperedActorOutcome.ok).toBe(false);
    if (!tamperedActorOutcome.ok && "failedAtSeq" in tamperedActorOutcome) {
      expect(tamperedActorOutcome.failedAtSeq).toBe(2);
    }

    await server.close();
  });
});
