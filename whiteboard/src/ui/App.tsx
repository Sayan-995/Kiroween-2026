import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import type { RoomId } from "@syncengine/contracts";
import { createWhiteboardClient, type WhiteboardClient } from "../client/whiteboard-client.js";
import type { Shape, StyleShapePayload, WhiteboardState } from "../domain/types.js";
import type { BoardRole, CanvasKeys, DrawStyle, ToolMode } from "./types.js";
import {
  DEFAULT_STYLE,
  PALETTE,
  colorFor,
  copyShapes,
  fromClipboard,
  inviteLink,
  isTypingInField,
  newCanvasKeys,
  roleFromKey,
  styleOf,
  toClipboard,
} from "./types.js";
import type { JoinCredentials } from "../server/room-auth.js";
import { NamePrompt, Notice } from "./components/Gate.js";
import { TOOLS, Toolbar } from "./components/Toolbar.js";
import { PropertiesPanel } from "./components/PropertiesPanel.js";
import { ShareDialog } from "./components/ShareDialog.js";
import { Canvas } from "./components/Canvas.js";
import { PresenceBar } from "./components/PresenceBar.js";
import { Scrubber } from "./components/Scrubber.js";
import { SummaryModal } from "./components/SummaryModal.js";
import { AirModeOverlay } from "./components/AirModeOverlay.js";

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
  const presenceColor = useMemo(() => colorFor(actor), [actor]);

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

  // Mirror state & connection state
  const [state, setState] = useState<WhiteboardState>(() => client.getState());
  const [headSeq, setHeadSeq] = useState<number>(0);
  const [connectionState, setConnectionState] = useState<string>("connecting");
  const [, setEphemeralTick] = useState<number>(0);

  // Interaction state
  const [activeTool, setActiveTool] = useState<ToolMode>("select");
  const [drawStyle, setDrawStyle] = useState<DrawStyle>(DEFAULT_STYLE);
  const [selection, setSelection] = useState<string[]>([]);
  const [zoom, setZoom] = useState<number>(1.0);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isAirModeOpen, setIsAirModeOpen] = useState(false);

  // History scrubber & summary
  const [isScrubberOpen, setIsScrubberOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [viewingSeq, setViewingSeq] = useState<number | null>(null);
  const [historicalState, setHistoricalState] = useState<WhiteboardState | null>(null);
  const readOnly = isViewer || historicalState !== null;
  const shownState = historicalState ?? state;

  // Shapes a peer deleted drop out of the selection.
  const selectedIds = useMemo(() => selection.filter((id) => shownState.shapes[id]), [selection, shownState]);
  const selectedShapes = useMemo(
    () => selectedIds.map((id) => shownState.shapes[id]).filter((s): s is Shape => s !== undefined),
    [selectedIds, shownState],
  );

  // Start client and attach listeners
  useEffect(() => {
    client.start();
    client.sendPresencePing(presenceColor);

    // Heartbeat every 2.5s; the re-render also expires stale peers and claim badges.
    const pingInterval = setInterval(() => {
      client.sendPresencePing(presenceColor);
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
  }, [client, onRefused, presenceColor]);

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
    [client, headSeq],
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

  // ---- Editing the selection ----------------------------------------------------------------------------------

  /** Deletes the selection, plus connectors left with a deleted end. */
  const deleteSelected = useCallback(() => {
    if (readOnly || selectedIds.length === 0) return;
    const gone = new Set(selectedIds);
    for (const s of Object.values(state.shapes)) {
      if (s.kind === "connector" && (gone.has(s.fromShapeId) || gone.has(s.toShapeId))) gone.add(s.id);
    }
    for (const id of gone) void client.deleteShape(id);
    setSelection([]);
  }, [client, readOnly, selectedIds, state.shapes]);

  /** Creates copies of `shapes` moved by `offset` and selects them; connectors come after their ends. */
  const pasteShapes = useCallback(
    (shapes: readonly Shape[], offset: { x: number; y: number }) => {
      if (readOnly) return;
      const copies = copyShapes(shapes, offset, (kind) => `${kind}-${globalThis.crypto.randomUUID()}`);
      for (const copy of copies) void client.createShape(copy);
      setSelection(copies.map((c) => c.id));
    },
    [client, readOnly],
  );

  const duplicateSelected = useCallback(() => pasteShapes(selectedShapes, { x: 10, y: 10 }), [pasteShapes, selectedShapes]);

  /** Applies a style change to the selection and makes it the style for the next shapes. */
  const changeStyle = useCallback(
    (change: Partial<DrawStyle>) => {
      setDrawStyle((prev) => ({ ...prev, ...change }));
      if (readOnly) return;
      for (const shape of selectedShapes) {
        const { color, ...line } = change;
        // Text has only a colour and opacity; a connector's fill is meaningless.
        const forShape: Omit<StyleShapePayload, "id"> =
          shape.kind === "text"
            ? { ...(line.strokeColor !== undefined ? { strokeColor: line.strokeColor } : {}), ...(line.opacity !== undefined ? { opacity: line.opacity } : {}) }
            : shape.kind === "connector"
              ? line
              : { ...line, ...(color !== undefined ? { color } : {}) };
        if (Object.keys(forShape).length > 0) void client.styleShape(shape.id, forShape);
      }
    },
    [client, readOnly, selectedShapes],
  );

  // Keyboard shortcuts (ignored while typing in a field)
  const handleKeyDown = (e: KeyboardEvent) => {
    if (isTypingInField()) return;
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();

    if (mod) {
      if (key === "a") {
        e.preventDefault();
        setSelection(Object.keys(shownState.shapes));
      } else if (key === "d") {
        e.preventDefault();
        duplicateSelected();
      } else if (key === "=" || key === "+") {
        e.preventDefault();
        setZoom((z) => Math.min(3.0, z * 1.15));
      } else if (key === "-") {
        e.preventDefault();
        setZoom((z) => Math.max(0.2, z * 0.85));
      } else if (key === "0") {
        e.preventDefault();
        setZoom(1.0);
      }
      return;
    }

    if (key === "escape") {
      setSelection([]);
      return;
    }
    if (key === "backspace" || key === "delete") {
      deleteSelected();
      return;
    }
    if (key.startsWith("arrow")) {
      if (readOnly || selectedShapes.length === 0) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const dx = key === "arrowleft" ? -step : key === "arrowright" ? step : 0;
      const dy = key === "arrowup" ? -step : key === "arrowdown" ? step : 0;
      for (const s of selectedShapes) if (s.kind !== "connector") void client.moveShape(s.id, dx, dy);
      return;
    }
    if (e.altKey && key === "a") {
      e.preventDefault();
      setIsAirModeOpen((o) => {
        if (!o && activeTool !== "eraser") setActiveTool("pen");
        return !o;
      });
      return;
    }
    const tool = TOOLS.find((t) => t.keys.includes(key) && (!t.edit || !readOnly));
    if (tool) setActiveTool(tool.id);
  };

  // Copy, cut and paste through the system clipboard, so shapes move between tabs and canvases
  const typing = isTypingInField;
  const onCopy = (e: ClipboardEvent) => {
    if (typing() || selectedShapes.length === 0) return;
    e.preventDefault();
    e.clipboardData?.setData("text/plain", toClipboard(selectedShapes));
  };
  const onCut = (e: ClipboardEvent) => {
    if (typing() || selectedShapes.length === 0 || readOnly) return;
    onCopy(e);
    deleteSelected();
  };
  const onPaste = (e: ClipboardEvent) => {
    if (typing() || readOnly) return;
    const shapes = fromClipboard(e.clipboardData?.getData("text/plain") ?? "");
    if (!shapes || shapes.length === 0) return;
    e.preventDefault();
    pasteShapes(shapes, { x: 20, y: 20 });
  };

  // Listeners are added once and call the latest handlers through a ref. Re-adding them on every render would
  // drop a listener mid-event whenever another listener re-renders the board first, losing that key press.
  const handlers = useRef({ handleKeyDown, onCopy, onCut, onPaste });
  handlers.current = { handleKeyDown, onCopy, onCut, onPaste };
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => handlers.current.handleKeyDown(e);
    const copy = (e: ClipboardEvent) => handlers.current.onCopy(e);
    const cut = (e: ClipboardEvent) => handlers.current.onCut(e);
    const paste = (e: ClipboardEvent) => handlers.current.onPaste(e);
    window.addEventListener("keydown", keydown);
    document.addEventListener("copy", copy);
    document.addEventListener("cut", cut);
    document.addEventListener("paste", paste);
    return () => {
      window.removeEventListener("keydown", keydown);
      document.removeEventListener("copy", copy);
      document.removeEventListener("cut", cut);
      document.removeEventListener("paste", paste);
    };
  }, []);

  // Properties panel: for the selection, or for the drawing tool about to be used
  const drawingTool = activeTool === "rectangle" || activeTool === "ellipse" || activeTool === "connector" || activeTool === "text" || activeTool === "pen";
  const panelKinds = selectedShapes.length > 0 ? selectedShapes.map((s) => s.kind) : drawingTool ? [activeTool] : [];
  const panel =
    !readOnly && panelKinds.length > 0
      ? {
          style: selectedShapes[0] ? styleOf(selectedShapes[0]) : drawStyle,
          show: {
            background: panelKinds.some((k) => k === "rectangle" || k === "ellipse" || k === "sticky_note"),
            lines: panelKinds.some((k) => k === "rectangle" || k === "ellipse" || k === "sticky_note" || k === "connector" || k === "freedraw" || k === "pen"),
          },
        }
      : undefined;

  // Holo-Board Gesture Handlers: Fist cycles color through PALETTE
  const handleCycleColor = useCallback(() => {
    setDrawStyle((prev) => {
      const idx = PALETTE.indexOf(prev.strokeColor as (typeof PALETTE)[number]);
      const nextColor = PALETTE[(idx + 1) % PALETTE.length]!;
      return { ...prev, strokeColor: nextColor };
    });
  }, []);

  // Holo-Board Gesture Handlers: Rock sign clears selected or latest user drawing
  const handleClearRecentOrSelected = useCallback(() => {
    if (readOnly) return;
    if (selectedIds.length > 0) {
      deleteSelected();
      return;
    }
    const shapes = Object.values(state.shapes);
    const myDrawings = shapes.filter((s) => s.kind === "freedraw" && s.createdBy === actor);
    if (myDrawings.length > 0) {
      const latest = myDrawings[myDrawings.length - 1]!;
      void client.deleteShape(latest.id);
    }
  }, [actor, client, deleteSelected, readOnly, selectedIds.length, state.shapes]);

  return (
    <div
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        backgroundColor: isAirModeOpen ? "#0f172a" : "#ffffff",
      }}
    >
      <Toolbar
        activeTool={activeTool}
        onSelectTool={setActiveTool}
        zoom={zoom}
        onZoomIn={() => setZoom((z) => Math.min(3.0, z * 1.15))}
        onZoomOut={() => setZoom((z) => Math.max(0.2, z * 0.85))}
        onZoomReset={() => setZoom(1.0)}
        actor={actor}
        connectionState={connectionState}
        isScrubberOpen={isScrubberOpen}
        onToggleScrubber={() => setIsScrubberOpen((o) => !o)}
        onOpenSummary={() => setIsSummaryOpen(true)}
        isAirModeOpen={isAirModeOpen}
        onToggleAirMode={() => setIsAirModeOpen((o) => {
          if (!o && activeTool !== "eraser") setActiveTool("pen");
          return !o;
        })}
        canEdit={!isViewer}
      />

      <div style={{ position: "absolute", top: 16, right: 16, display: "flex", alignItems: "center", gap: 10, zIndex: 100 }}>
        <PresenceBar localActor={actor} localColor={presenceColor} peers={client.getPeerPresence()} connectionState={connectionState} />
        {access.shareLinks && (
          <button
            type="button"
            onClick={() => setIsShareOpen(true)}
            style={{
              padding: "9px 16px",
              borderRadius: 10,
              border: "none",
              backgroundColor: "#6965db",
              color: "#ffffff",
              fontWeight: 600,
              fontSize: 14,
              cursor: "pointer",
              boxShadow: "0 4px 12px rgba(105, 101, 219, 0.3)",
            }}
          >
            Share
          </button>
        )}
      </div>

      {panel && (
        <PropertiesPanel
          style={panel.style}
          show={panel.show}
          onChange={changeStyle}
          actions={selectedShapes.length > 0 ? { onDuplicate: duplicateSelected, onDelete: deleteSelected } : undefined}
        />
      )}

      <Canvas
        client={client}
        state={shownState}
        activeTool={historicalState ? "select" : activeTool}
        onToolChange={setActiveTool}
        drawStyle={drawStyle}
        presenceColor={presenceColor}
        selectedIds={selectedIds}
        onSelect={setSelection}
        zoom={zoom}
        onZoomChange={setZoom}
        readOnly={readOnly}
        isAirMode={isAirModeOpen}
      />

      {isShareOpen && access.shareLinks && <ShareDialog links={access.shareLinks} onClose={() => setIsShareOpen(false)} />}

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

      {isSummaryOpen && <SummaryModal state={shownState} onClose={() => setIsSummaryOpen(false)} />}

      <AirModeOverlay
        active={isAirModeOpen}
        onClose={() => setIsAirModeOpen(false)}
        onCycleColor={handleCycleColor}
        onClearCanvas={handleClearRecentOrSelected}
        currentColor={drawStyle.strokeColor}
        activeTool={activeTool}
        onSelectTool={setActiveTool}
      />
    </div>
  );
};
