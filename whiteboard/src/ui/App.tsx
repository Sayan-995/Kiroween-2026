import React, { useState, useEffect, useMemo, useCallback } from "react";
import type { RoomId } from "@syncengine/contracts";
import { createWhiteboardClient, type WhiteboardClient } from "../client/whiteboard-client.js";
import type { WhiteboardState } from "../domain/types.js";
import type { ToolMode } from "./types.js";
import { PALETTE } from "./types.js";
import { Toolbar } from "./components/Toolbar.js";
import { Canvas } from "./components/Canvas.js";
import { PresenceBar } from "./components/PresenceBar.js";
import { Scrubber } from "./components/Scrubber.js";
import { SummaryModal } from "./components/SummaryModal.js";

export const App: React.FC = () => {
  // 1. Resolve configuration from query params or sensible defaults
  const { roomId, actor, wsUrl } = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    const room = (params.get("room") || "whiteboard-canvas") as RoomId;
    const act = params.get("actor") || `editor-${Math.floor(Math.random() * 900 + 100)}`;
    const ws = params.get("ws") || `ws://${window.location.hostname || "127.0.0.1"}:8080`;
    return { roomId: room, actor: act, wsUrl: ws };
  }, []);

  // 2. Initialize WhiteboardClient
  const client: WhiteboardClient = useMemo(() => {
    return createWhiteboardClient({
      roomId,
      actor,
      credentials: actor,
      url: wsUrl,
    });
  }, [roomId, actor, wsUrl]);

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

  // Start client and attach listeners
  useEffect(() => {
    client.start();

    // Initial presence ping
    client.sendPresencePing(activeColor);

    // Periodic heartbeat every 2.5s
    const pingInterval = setInterval(() => {
      client.sendPresencePing(activeColor);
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

    return () => {
      clearInterval(pingInterval);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      client.sendPresenceLeave();
      unsubChange();
      unsubConn();
      unsubEphemeral();
      client.close();
    };
  }, [client, activeColor]);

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
    if (selectedShapeId && state.shapes[selectedShapeId]) {
      void client.deleteShape(selectedShapeId);
      setSelectedShapeId(null);
    }
  }, [client, selectedShapeId, state.shapes]);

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
      />

      {isScrubberOpen && (
        <Scrubber
          headSeq={headSeq}
          viewingSeq={viewingSeq}
          onScrubTo={handleScrubTo}
          onViewLive={handleViewLive}
          onRestore={handleRestore}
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
