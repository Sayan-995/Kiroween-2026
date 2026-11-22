import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import type { RoomId } from "@syncengine/contracts";
import { createWhiteboardClient, type WhiteboardClient } from "../client/whiteboard-client.js";
import type { WhiteboardState } from "../domain/types.js";
import type { BoardRole, CanvasKeys, ToolMode } from "./types.js";
import { PALETTE, inviteLink, newCanvasKeys, roleFromKey } from "./types.js";
import type { JoinCredentials } from "../server/room-auth.js";
import { NamePrompt, Notice } from "./components/Gate.js";
import { Toolbar } from "./components/Toolbar.js";
import { Canvas } from "./components/Canvas.js";
import { PresenceBar } from "./components/PresenceBar.js";
import { Scrubber } from "./components/Scrubber.js";
import { SummaryModal } from "./components/SummaryModal.js";

interface Access {
  readonly roomId: RoomId;
  readonly key: string;
  readonly role: BoardRole;
  readonly create?: JoinCredentials["create"];
  readonly shareLinks?: { readonly editor: string; readonly viewer: string };
}

const NAME_KEY = "wb:name";
const hostKeysKey = (roomId: string) => `wb:host:${roomId}`;

/** No `?room=` creates a canvas (this browser keeps its host keys); `?invite=` joins with a shared key. */
function resolveAccess(): Access | { readonly error: string } {
  const params = new URLSearchParams(window.location.search);
  let room = params.get("room");
  if (!room) {
    room = globalThis.crypto.randomUUID();
    localStorage.setItem(hostKeysKey(room), JSON.stringify(newCanvasKeys()));
    params.set("room", room);
    window.history.replaceState(null, "", `${window.location.pathname}?${params.toString()}`);
  }
  const roomId = room as RoomId;
  const invite = params.get("invite");
  if (invite) {
    const role = roleFromKey(invite);
    return role ? { roomId, key: invite, role } : { error: "This invite link is not valid." };
  }
  let keys: CanvasKeys | undefined;
  try {
    keys = JSON.parse(localStorage.getItem(hostKeysKey(room)) ?? "null") ?? undefined;
  } catch {
    keys = undefined;
  }
  if (!keys) return { error: "You need an invite link from the canvas host to join this canvas." };
  const base = `${window.location.origin}${window.location.pathname}`;
  return {
    roomId,
    key: keys.hostKey,
    role: "host",
    create: { editorKey: keys.editorKey, viewerKey: keys.viewerKey },
    shareLinks: { editor: inviteLink(base, room, keys.editorKey), viewer: inviteLink(base, room, keys.viewerKey) },
  };
}

// The session refuses a rejoin whose lastSeq is past the log head: the server restarted and lost its in-memory log.
const explainRefusal = (reason: string): string =>
  /beyond head/.test(reason)
    ? "The server restarted and this canvas was lost. Try again to start it afresh (the host's browser re-creates it)."
    : reason;

export const App: React.FC = () => {
  const access = useMemo(resolveAccess, []);
  const [name, setName] = useState<string | null>(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("actor")?.trim().slice(0, 32);
    return fromUrl || localStorage.getItem(NAME_KEY);
  });
  const [refused, setRefused] = useState<string | null>(null);

  if ("error" in access) return <Notice title="Can't open this canvas" message={access.error} />;
  if (refused) return <Notice title="Can't join this canvas" message={explainRefusal(refused)} />;
  if (!name) {
    return (
      <NamePrompt
        onSubmit={(n) => {
          localStorage.setItem(NAME_KEY, n);
          setName(n);
        }}
      />
    );
  }
  return <Board access={access} actor={name} onRefused={setRefused} />;
};

const Board: React.FC<{
  readonly access: Access;
  readonly actor: string;
  readonly onRefused: (reason: string) => void;
}> = ({ access, actor, onRefused }) => {
  const { roomId } = access;
  const isViewer = access.role === "observer";

  const client: WhiteboardClient = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const credentials: JoinCredentials = {
      name: actor,
      key: access.key,
      ...(access.create ? { create: access.create } : {}),
    };
    return createWhiteboardClient({
      roomId,
      actor,
      credentials: JSON.stringify(credentials),
      url: params.get("ws") || `ws://${window.location.hostname || "127.0.0.1"}:8080`,
    });
  }, [roomId, actor, access]);

  // 3. Mirror state & connection state
  const [state, setState] = useState<WhiteboardState>(() => client.getState());
  const [headSeq, setHeadSeq] = useState<number>(0);
  const [connectionState, setConnectionState] = useState<string>("connecting");
  const [, setEphemeralTick] = useState<number>(0);

  // 4. Active interaction states
  const [activeTool, setActiveTool] = useState<ToolMode>("select");
  const [activeColor, setActiveColor] = useState<string>(PALETTE[0]);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(1.0);

  // 5. Slice 8: History Scrubber & Summary Modal state
  const [isScrubberOpen, setIsScrubberOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [viewingSeq, setViewingSeq] = useState<number | null>(null);
  const [historicalState, setHistoricalState] = useState<WhiteboardState | null>(null);
  const readOnly = isViewer || historicalState !== null;

  // Read by the heartbeat so a colour change does not restart the connection (close() is final).
  const colorRef = useRef(activeColor);
  useEffect(() => {
    colorRef.current = activeColor;
    client.sendPresencePing(activeColor);
  }, [client, activeColor]);

  // Start client and attach listeners
  useEffect(() => {
    client.start();

    // Heartbeat every 2.5s; the re-render also expires stale peers and claim badges.
    const pingInterval = setInterval(() => {
      client.sendPresencePing(colorRef.current);
      setEphemeralTick((t) => t + 1);
    }, 2500);

    const handleBeforeUnload = () => {
      client.sendPresenceLeave();
    };
    window.addEventListener("beforeunload", handleBeforeUnload);

    const unsubChange = client.onChange((newState, seq) => {
      setState({ ...newState });
      setHeadSeq(seq);
    });

    const unsubConn = client.onConnectionChange((conn) => {
      setConnectionState(conn);
    });

    const unsubEphemeral = client.onEphemeral(() => {
      // Trigger re-render for ghost previews, presence, & cursors
      setEphemeralTick((t) => t + 1);
    });

    const unsubRefused = client.onJoinRefused((reason) => {
      client.close();
      onRefused(reason);
    });

    return () => {
      clearInterval(pingInterval);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      client.sendPresenceLeave();
      unsubChange();
      unsubConn();
      unsubEphemeral();
      unsubRefused();
      client.close();
    };
  }, [client, onRefused]);

  // Scrub history to specific sequence
  const handleScrubTo = useCallback(
    async (seq: number) => {
      if (seq >= headSeq) {
        setViewingSeq(null);
        setHistoricalState(null);
        return;
      }
      setViewingSeq(seq);
      const res = await client.requestReplay(seq);
      if (res.ok) {
        setHistoricalState(res.state);
      }
    },
    [client, headSeq]
  );

  const handleViewLive = useCallback(() => {
    setViewingSeq(null);
    setHistoricalState(null);
  }, []);

  const handleRestore = useCallback(async () => {
    const targetSeq = viewingSeq ?? headSeq;
    const targetSnapshot = historicalState ?? state;
    await client.restoreBoard(targetSeq, targetSnapshot);
    handleViewLive();
  }, [client, viewingSeq, headSeq, historicalState, state, handleViewLive]);

  // Handle deleting selected shape
  const handleDeleteSelected = useCallback(() => {
    if (readOnly) return;
    if (selectedShapeId && state.shapes[selectedShapeId]) {
      void client.deleteShape(selectedShapeId);
      setSelectedShapeId(null);
    }
  }, [client, readOnly, selectedShapeId, state.shapes]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't intercept when user is typing in input or textarea
      if (
        document.activeElement?.tagName === "INPUT" ||
        document.activeElement?.tagName === "TEXTAREA"
      ) {
        return;
      }

      switch (e.key.toLowerCase()) {
        case "v":
          setActiveTool("select");
          break;
        case "r":
          setActiveTool("rectangle");
          break;
        case "o":
          setActiveTool("ellipse");
          break;
        case "s":
          setActiveTool("sticky_note");
          break;
        case "c":
          setActiveTool("connector");
          break;
        case "backspace":
        case "delete":
          handleDeleteSelected();
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleDeleteSelected]);

  return (
    <div
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
      }}
    >
      <Toolbar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        activeColor={activeColor}
        onSelectColor={setActiveColor}
        selectedShapeId={selectedShapeId}
        onDeleteSelected={handleDeleteSelected}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(3.0, z * 1.15))}
        onZoomOut={() => setZoom((z) => Math.max(0.2, z * 0.85))}
        onZoomReset={() => setZoom(1.0)}
        actor={actor}
        connectionState={connectionState}
        isScrubberOpen={isScrubberOpen}
        onToggleScrubber={() => setIsScrubberOpen((o) => !o)}
        onOpenSummary={() => setIsSummaryOpen(true)}
        canEdit={!isViewer}
        shareLinks={access.shareLinks}
      />

      <PresenceBar
        localActor={actor}
        localColor={activeColor}
        peers={client.getPeerPresence()}
        connectionState={connectionState}
      />

      <Canvas
        client={client}
        state={historicalState ?? state}
        activeTool={historicalState ? "select" : activeTool}
        onToolChange={setActiveTool}
        activeColor={activeColor}
        selectedShapeId={selectedShapeId}
        onSelectShape={setSelectedShapeId}
        zoom={zoom}
        onZoomChange={setZoom}
        readOnly={readOnly}
      />

      {isScrubberOpen && (
        <Scrubber
          headSeq={headSeq}
          viewingSeq={viewingSeq}
          onScrubTo={handleScrubTo}
          onViewLive={handleViewLive}
          onRestore={handleRestore}
          canRestore={access.role === "host"}
          onClose={() => {
            setIsScrubberOpen(false);
            handleViewLive();
          }}
        />
      )}

      {isSummaryOpen && (
        <SummaryModal
          state={historicalState ?? state}
          onClose={() => setIsSummaryOpen(false)}
        />
      )}
    </div>
  );
};
