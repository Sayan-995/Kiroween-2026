import React, { useRef, useState, useEffect, useCallback } from "react";
import type { WhiteboardClient } from "../../client/whiteboard-client.js";
import type { Shape, WhiteboardState } from "../../domain/types.js";
import type { ConnectingState, ToolMode } from "../types.js";
import { claimOutcome, connectorStep, passesThrottle, resizeBox, type Box, type ResizeHandle } from "../types.js";
import { isClaimActive } from "../../domain/app.js";
import { ShapeItem } from "./ShapeItem.js";
import { GhostPreview } from "./GhostPreview.js";
import { Cursors } from "./Cursors.js";

export interface CanvasProps {
  readonly client: WhiteboardClient;
  readonly state: WhiteboardState;
  readonly activeTool: ToolMode;
  readonly onToolChange: (tool: ToolMode) => void;
  readonly activeColor: string;
  readonly selectedShapeId: string | null;
  readonly onSelectShape: (id: string | null) => void;
  readonly zoom: number;
  readonly onZoomChange: (zoom: number) => void;
  /** Viewers: the canvas submits no actions. */
  readonly readOnly: boolean;
}

export const Canvas: React.FC<CanvasProps> = ({
  client,
  state,
  activeTool,
  onToolChange,
  activeColor,
  selectedShapeId,
  onSelectShape,
  zoom,
  onZoomChange,
  readOnly,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Pan & Viewport state
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // Dragging shape state
  const [dragging, setDragging] = useState<{
    shapeId: string;
    startCanvasPointer: { x: number; y: number };
    initialShapePos: { x: number; y: number };
    currentPos: { x: number; y: number };
  } | null>(null);

  // Connector drawing state; connectStart is where it began, to tell a click from a drag-and-drop.
  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const connectStart = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Resize via a handle or edge of the selected shape
  const [resizing, setResizing] = useState<{
    shapeId: string;
    handle: ResizeHandle;
    startCanvasPointer: { x: number; y: number };
    initialBox: Box;
    currentBox: Box;
  } | null>(null);

  useEffect(() => {
    if (!connecting) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setConnecting(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [connecting]);

  // The press whose claim is in flight; pointer-up marks it released so a late grant is given back.
  const pressRef = useRef<{ released: boolean } | null>(null);

  // shortcut: no trailing send, so peers may see a cursor or ghost up to one gap behind where it stopped; add a trailing timer if that shows.
  const lastCursorSent = useRef(Number.NEGATIVE_INFINITY);
  const lastPreviewSent = useRef(Number.NEGATIVE_INFINITY);

  // Convert screen coordinates to canvas space
  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): { x: number; y: number } => {
      if (!svgRef.current) return { x: 0, y: 0 };
      const rect = svgRef.current.getBoundingClientRect();
      return {
        x: Math.round((clientX - rect.left - pan.x) / zoom),
        y: Math.round((clientY - rect.top - pan.y) / zoom),
      };
    },
    [pan, zoom]
  );

  // Wheel zoom / trackpad pan
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const handleWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) {
        // Zoom towards mouse pointer
        const zoomDelta = e.deltaY > 0 ? 0.9 : 1.1;
        const newZoom = Math.min(3.0, Math.max(0.2, zoom * zoomDelta));

        const rect = svg.getBoundingClientRect();
        const mouseX = e.clientX - rect.left;
        const mouseY = e.clientY - rect.top;

        setPan((prev) => ({
          x: mouseX - (mouseX - prev.x) * (newZoom / zoom),
          y: mouseY - (mouseY - prev.y) * (newZoom / zoom),
        }));
        onZoomChange(newZoom);
      } else {
        // Normal scroll = Pan
        setPan((prev) => ({
          x: prev.x - e.deltaX,
          y: prev.y - e.deltaY,
        }));
      }
    };

    svg.addEventListener("wheel", handleWheel, { passive: false });
    return () => svg.removeEventListener("wheel", handleWheel);
  }, [zoom, onZoomChange]);

  // Pointer Down on background
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // A press on empty canvas ends an unfinished connector (presses on shapes are handled by the shape).
    if (connecting) {
      setConnecting(null);
      return;
    }

    // Middle click, alt+click, or left-click on empty background with select tool starts pan
    if (e.button === 1 || e.altKey || (e.button === 0 && e.target === svgRef.current && activeTool === "select")) {
      setIsPanning(true);
      setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
      onSelectShape(null);
      return;
    }

    if (e.button !== 0 || readOnly) return;

    const pos = screenToCanvas(e.clientX, e.clientY);

    // Create shapes
    if (activeTool === "rectangle") {
      const id = `rect-${globalThis.crypto.randomUUID()}`;
      void client.createShape({
        id,
        kind: "rectangle",
        x: pos.x - 70,
        y: pos.y - 45,
        width: 140,
        height: 90,
        color: activeColor,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      onSelectShape(id);
      onToolChange("select");
    } else if (activeTool === "ellipse") {
      const id = `ellipse-${globalThis.crypto.randomUUID()}`;
      void client.createShape({
        id,
        kind: "ellipse",
        x: pos.x - 65,
        y: pos.y - 40,
        width: 130,
        height: 80,
        color: activeColor,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      onSelectShape(id);
      onToolChange("select");
    } else if (activeTool === "sticky_note") {
      const id = `sticky-${globalThis.crypto.randomUUID()}`;
      void client.createShape({
        id,
        kind: "sticky_note",
        x: pos.x - 70,
        y: pos.y - 70,
        width: 140,
        height: 140,
        color: activeColor === "#3b82f6" ? "#fef08a" : activeColor,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      onSelectShape(id);
      onToolChange("select");
    }
  };

  // Pointer Move
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    // 1. Pan movement
    if (isPanning) {
      setPan({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    const pos = screenToCanvas(e.clientX, e.clientY);

    if (resizing) {
      const next = resizeBox(
        resizing.initialBox,
        resizing.handle,
        pos.x - resizing.startCanvasPointer.x,
        pos.y - resizing.startCanvasPointer.y,
        e.shiftKey,
      );
      setResizing((prev) => (prev ? { ...prev, currentBox: next } : null));
      return;
    }

    // 2. Dragging shape
    if (dragging) {
      const dx = pos.x - dragging.startCanvasPointer.x;
      const dy = pos.y - dragging.startCanvasPointer.y;
      const newX = dragging.initialShapePos.x + dx;
      const newY = dragging.initialShapePos.y + dy;

      setDragging((prev) => (prev ? { ...prev, currentPos: { x: newX, y: newY } } : null));

      // Throttled so drag_end and presence pings are not dropped by the room's ephemeral rate limit.
      if (passesThrottle(lastPreviewSent.current, e.timeStamp)) {
        lastPreviewSent.current = e.timeStamp;
        client.sendDragPreview(dragging.shapeId, newX, newY);
      }
      return;
    }

    // 3. Connector drawing
    if (connecting) {
      setConnecting((prev) => (prev ? { ...prev, currentPos: pos } : null));
    }

    // 4. Cursor presence emission
    if (passesThrottle(lastCursorSent.current, e.timeStamp)) {
      lastCursorSent.current = e.timeStamp;
      client.sendCursor(pos.x, pos.y, activeColor);
    }
  };

  // Pointer Up
  const handlePointerUp = async (e: React.PointerEvent<SVGSVGElement>) => {
    if (pressRef.current) {
      pressRef.current.released = true;
      pressRef.current = null;
    }

    if (isPanning) {
      setIsPanning(false);
      return;
    }

    if (connecting) {
      // Releasing over another shape completes a drag-from-anchor connector.
      const targetEl = (e.target as Element | null)?.closest?.('g[id^="shape-"]');
      const target = targetEl ? state.shapes[targetEl.id.slice("shape-".length)] : undefined;
      const pos = screenToCanvas(e.clientX, e.clientY);
      const moved = Math.hypot(pos.x - connectStart.current.x, pos.y - connectStart.current.y);
      finishConnector(target, true, moved);
      return;
    }

    if (resizing) {
      const { shapeId, initialBox: a, currentBox: b } = resizing;
      setResizing(null);
      if (a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height) {
        // One action carries size and top-left, so a resize from the top or left never lands half done.
        await client.resizeShape(shapeId, b.width, b.height, b.x, b.y);
      }
      void client.releaseElement(shapeId);
      return;
    }

    if (dragging) {
      const pos = screenToCanvas(e.clientX, e.clientY);
      const dx = pos.x - dragging.startCanvasPointer.x;
      const dy = pos.y - dragging.startCanvasPointer.y;

      const shapeId = dragging.shapeId;
      setDragging(null);

      // Settle move in authoritative ledger and release claim
      await client.endDrag(shapeId, dx, dy);
    }
  };

  // Start dragging a shape
  const handleSelectShape = async (e: React.PointerEvent, shape: Shape) => {
    e.stopPropagation();
    if (connecting) {
      finishConnector(shape, false, 0);
      return;
    }
    onSelectShape(shape.id);

    if (readOnly || activeTool !== "select" || shape.kind === "connector") return;

    // The server decides whether a peer's claim still blocks (TTL, host override).
    const pos = screenToCanvas(e.clientX, e.clientY);
    const press = { released: false };
    pressRef.current = press;
    const claimRes = await client.startDrag(shape.id);
    switch (claimOutcome(claimRes.ok, press.released)) {
      case "drag":
        setDragging({
          shapeId: shape.id,
          startCanvasPointer: pos,
          initialShapePos: { x: shape.x, y: shape.y },
          currentPos: { x: shape.x, y: shape.y },
        });
        break;
      case "release":
        void client.releaseElement(shape.id);
        break;
      case "none":
        break;
    }
  };

  // Start resizing from the selected shape's corner handle; claimed like a drag so peers cannot edit it meanwhile.
  const handleStartResize = async (e: React.PointerEvent, shape: Shape, handle: ResizeHandle) => {
    e.stopPropagation();
    if (readOnly || shape.kind === "connector") return;
    const pos = screenToCanvas(e.clientX, e.clientY);
    const press = { released: false };
    pressRef.current = press;
    const claimRes = await client.claimElement(shape.id);
    switch (claimOutcome(claimRes.ok, press.released)) {
      case "drag":
        {
          const initialBox = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
          setResizing({ shapeId: shape.id, handle, startCanvasPointer: pos, initialBox, currentBox: initialBox });
        }
        break;
      case "release":
        void client.releaseElement(shape.id);
        break;
      case "none":
        break;
    }
  };

  // Start connector from shape
  const handleStartConnectorFrom = (shapeId: string, point: { x: number; y: number }) => {
    if (readOnly) return;
    connectStart.current = point;
    setConnecting({
      fromShapeId: shapeId,
      currentPos: point,
    });
  };

  const finishConnector = (target: Shape | undefined, isRelease: boolean, movedPx: number) => {
    if (!connecting) return;
    const step = connectorStep(connecting.fromShapeId, target, isRelease, movedPx);
    if (step === "connect" && target) handleEndConnectorTo(target.id);
    else if (step === "cancel") setConnecting(null);
  };

  // With the connector tool, a press on a shape starts a connector from its centre, or completes the open one.
  const handleConnectorToolPress = (shape: Shape) => {
    if (readOnly) return;
    if (connecting) finishConnector(shape, false, 0);
    else handleStartConnectorFrom(shape.id, { x: shape.x + shape.width / 2, y: shape.y + shape.height / 2 });
  };

  // Complete connector to target shape
  const handleEndConnectorTo = (targetShapeId: string) => {
    if (readOnly) return;
    if (connecting && connecting.fromShapeId !== targetShapeId) {
      const from = state.shapes[connecting.fromShapeId];
      const to = state.shapes[targetShapeId];
      const minX = from && to ? Math.min(from.x, to.x) : 0;
      const minY = from && to ? Math.min(from.y, to.y) : 0;
      const maxX = from && to ? Math.max(from.x + from.width, to.x + to.width) : 100;
      const maxY = from && to ? Math.max(from.y + from.height, to.y + to.height) : 100;

      const connectorId = `conn-${globalThis.crypto.randomUUID()}`;
      void client.createShape({
        id: connectorId,
        kind: "connector",
        fromShapeId: connecting.fromShapeId,
        toShapeId: targetShapeId,
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        color: activeColor,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      setConnecting(null);
      onToolChange("select");
    }
  };

  const handleUpdateLabel = (shapeId: string, label: string) => {
    if (readOnly) return;
    void client.labelShape(shapeId, label);
  };

  // Resolve shape for rendering (override with local live drag position if dragging)
  const renderShapes = Object.values(state.shapes).map((s) => {
    if (dragging && dragging.shapeId === s.id && s.kind !== "connector") {
      return {
        ...s,
        x: dragging.currentPos.x,
        y: dragging.currentPos.y,
      };
    }
    if (resizing && resizing.shapeId === s.id && s.kind !== "connector") {
      return { ...s, ...resizing.currentBox };
    }
    return s;
  });
  const renderedById = new Map(renderShapes.map((s) => [s.id, s]));

  return (
    <svg
      ref={svgRef}
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        backgroundColor: "#f8fafc",
        cursor: isPanning ? "grabbing" : activeTool === "select" ? "default" : "crosshair",
        touchAction: "none",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      <defs>
        {/* Subtle grid pattern */}
        <pattern id="grid-dots" width={24} height={24} patternUnits="userSpaceOnUse">
          <circle cx={2} cy={2} r={1} fill="#cbd5e1" />
        </pattern>
        {/* Connector arrow marker */}
        <marker
          id="arrowhead"
          markerWidth={10}
          markerHeight={7}
          refX={9}
          refY={3.5}
          orient="auto"
        >
          <polygon points="0 0, 10 3.5, 0 7" fill="#64748b" />
        </marker>
      </defs>

      {/* Grid background */}
      <rect width="100%" height="100%" fill="url(#grid-dots)" pointerEvents="none" />

      {/* Canvas Viewport Group */}
      <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
        {/* 1. Connectors first so geometric shapes render on top */}
        {renderShapes
          .filter((s) => s.kind === "connector")
          .map((shape) => {
            // Live positions, so a connector follows a shape while it is dragged or resized.
            const fromShape = renderedById.get(shape.fromShapeId);
            const toShape = renderedById.get(shape.toShapeId);
            return (
              <ShapeItem
                key={shape.id}
                shape={shape}
                isSelected={selectedShapeId === shape.id}
                isConnectorMode={activeTool === "connector"}
                readOnly={readOnly}
                isClaimedByPeer={false}
                onSelect={(e) => handleSelectShape(e, shape)}
                onStartConnectorFrom={handleStartConnectorFrom}
                onEndConnectorTo={handleEndConnectorTo}
                onUpdateLabel={handleUpdateLabel}
                fromShape={fromShape}
                toShape={toShape}
              />
            );
          })}

        {/* 2. Geometric Shapes */}
        {renderShapes
          .filter((s) => s.kind !== "connector")
          .map((shape) => {
            const claim = state.claims[shape.id];
            // Display only: wall clock vs the claim's server time, so an abandoned claim stops showing a lock.
            const isClaimedByPeer = Boolean(
              claim && claim.actor !== client.actor && isClaimActive(claim, { time: Date.now() })
            );
            return (
              <ShapeItem
                key={shape.id}
                shape={shape}
                isSelected={selectedShapeId === shape.id}
                isConnectorMode={activeTool === "connector"}
                readOnly={readOnly}
                isClaimedByPeer={isClaimedByPeer}
                peerClaimant={claim?.actor}
                onSelect={(e) => handleSelectShape(e, shape)}
                onStartResize={(e, handle) => void handleStartResize(e, shape, handle)}
                zoom={zoom}
                onStartConnectorFrom={handleStartConnectorFrom}
                onEndConnectorTo={() => handleConnectorToolPress(shape)}
                onUpdateLabel={handleUpdateLabel}
              />
            );
          })}

        {/* 3. Ghost Drag Previews from other peers */}
        <GhostPreview previews={client.getPeerDragPreviews()} shapes={state.shapes} />

        {/* 4. Live Multi-User Cursors */}
        <Cursors cursors={client.getPeerCursors()} />

        {/* 5. Active Connector Drag Preview Line */}
        {connecting && (
          <line
            x1={
              (state.shapes[connecting.fromShapeId]?.x ?? 0) +
              (state.shapes[connecting.fromShapeId]?.width ?? 0) / 2
            }
            y1={
              (state.shapes[connecting.fromShapeId]?.y ?? 0) +
              (state.shapes[connecting.fromShapeId]?.height ?? 0) / 2
            }
            x2={connecting.currentPos.x}
            y2={connecting.currentPos.y}
            stroke="#3b82f6"
            strokeWidth={2}
            strokeDasharray="5 5"
            markerEnd="url(#arrowhead)"
            style={{ pointerEvents: "none" }}
          />
        )}
      </g>
    </svg>
  );
};
