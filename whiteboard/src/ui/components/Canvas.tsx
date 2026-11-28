import React, { useRef, useState, useEffect, useCallback } from "react";
import type { ActionResult } from "@syncengine/client";
import type { WhiteboardClient } from "../../client/whiteboard-client.js";
import type { AnchorSide, Shape, WhiteboardState } from "../../domain/types.js";
import type { ConnectingState, DrawStyle, ToolMode } from "../types.js";
import {
  anchorPoint,
  connectorEnds,
  connectorStep,
  isTypingInField,
  dashArray,
  dragBox,
  hitTestShape,
  isClick,
  passesThrottle,
  resizeBox,
  shapesInBox,
  styleOf,
  type Box,
  type ResizeHandle,
} from "../types.js";
import { isClaimActive } from "../../domain/app.js";
import { ShapeItem, TEXT_FONT_FAMILY, TEXT_FONT_SIZE, TEXT_LINE_HEIGHT } from "./ShapeItem.js";
import { GhostPreview } from "./GhostPreview.js";
import { Cursors } from "./Cursors.js";
import { pointsToSvgPath } from "../air/air-math.js";

export interface CanvasProps {
  readonly client: WhiteboardClient;
  readonly state: WhiteboardState;
  readonly activeTool: ToolMode;
  readonly onToolChange: (tool: ToolMode) => void;
  /** Style new shapes, text and arrows are drawn with. */
  readonly drawStyle: DrawStyle;
  /** This person's colour for their cursor as peers see it. */
  readonly presenceColor: string;
  readonly selectedIds: readonly string[];
  readonly onSelect: (ids: string[]) => void;
  readonly zoom: number;
  readonly onZoomChange: (zoom: number) => void;
  /** Viewers and history view: the canvas submits no actions. */
  readonly readOnly: boolean;
}

type Point = { x: number; y: number };

/** Text being typed: a new text item at a point, or the text of an existing shape. */
type TextEdit = { readonly mode: "new"; readonly at: Point } | { readonly mode: "edit"; readonly id: string };

/** Size of `text` in the canvas text font; empty text still gets room for a caret. */
function measureText(ctx: CanvasRenderingContext2D | null, text: string): { width: number; height: number } {
  const lines = text.split("\n");
  let width = TEXT_FONT_SIZE / 2;
  if (ctx) {
    ctx.font = `${TEXT_FONT_SIZE}px ${TEXT_FONT_FAMILY}`;
    for (const line of lines) width = Math.max(width, ctx.measureText(line).width);
  }
  return { width: Math.ceil(width) + 2, height: Math.ceil(lines.length * TEXT_FONT_SIZE * TEXT_LINE_HEIGHT) };
}

export const Canvas: React.FC<CanvasProps> = ({
  client,
  state,
  activeTool,
  onToolChange,
  drawStyle,
  presenceColor,
  selectedIds,
  onSelect,
  zoom,
  onZoomChange,
  readOnly,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  // Pan & Viewport state
  const [pan, setPan] = useState<Point>({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState<Point>({ x: 0, y: 0 });
  const [spaceDown, setSpaceDown] = useState(false);

  // Moving the selected shapes together
  const [dragging, setDragging] = useState<{
    ids: string[];
    start: Point;
    offset: Point;
    /** Clicking one shape of a multi-selection without moving narrows the selection to it. */
    clickedId: string;
  } | null>(null);

  // Connector drawing state; connectStart is where it began, to tell a click from a drag-and-drop.
  const [connecting, setConnecting] = useState<ConnectingState | null>(null);
  const connectStart = useRef<Point>({ x: 0, y: 0 });

  // Resize via a handle or edge of the selected shape
  const [resizing, setResizing] = useState<{
    shapeId: string;
    handle: ResizeHandle;
    startCanvasPointer: Point;
    initialBox: Box;
    currentBox: Box;
  } | null>(null);

  // Drawing a rectangle or ellipse by dragging out its box
  const [creating, setCreating] = useState<{ kind: "rectangle" | "ellipse"; start: Point; current: Point; square: boolean } | null>(null);

  // Freehand sketchpen stroke points
  const [penStroke, setPenStroke] = useState<Point[] | null>(null);

  // Eraser wiping stroke state
  const [erasingTrail, setErasingTrail] = useState<Point[] | null>(null);
  const isErasingRef = useRef(false);
  const erasedIdsInStroke = useRef<Set<string>>(new Set());

  // Selection box on empty canvas; `base` is the selection kept when Shift adds to it
  const [marquee, setMarquee] = useState<{ start: Point; current: Point; base: readonly string[] } | null>(null);

  // Text editor, and the text typed so far
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const textEditRef = useRef<TextEdit | null>(null);
  textEditRef.current = textEdit;
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const measureCtx = useRef<CanvasRenderingContext2D | null>(null);
  const measure = (text: string) => {
    measureCtx.current ??= document.createElement("canvas").getContext("2d");
    return measureText(measureCtx.current, text);
  };

  // Focus after the press has finished; focusing during pointerdown loses to the browser's own focus change.
  useEffect(() => {
    if (!textEdit) return;
    const frame = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
    return () => cancelAnimationFrame(frame);
  }, [textEdit]);

  // Shapes as this person just changed them, drawn until the server's entry has been applied, so a dropped, resized
  // or new shape does not flash back to its old state for one round trip. Refused changes are simply dropped.
  const [pending, setPending] = useState<ReadonlyArray<{ readonly key: number; readonly shapes: readonly Shape[]; readonly untilSeq?: number }>>([]);
  const pendingKey = useRef(0);
  const holdUntilApplied = (shapes: readonly Shape[], submitted: Promise<readonly ActionResult[]>) => {
    if (shapes.length === 0) return;
    const key = ++pendingKey.current;
    setPending((p) => [...p, { key, shapes }]);
    void submitted.then((results) => {
      const seqs = results.flatMap((r) => (r.ok ? [r.seq] : []));
      setPending((p) =>
        seqs.length === 0 ? p.filter((e) => e.key !== key) : p.map((e) => (e.key === key ? { ...e, untilSeq: Math.max(...seqs) } : e)),
      );
    });
  };
  useEffect(() => {
    const head = client.getHeadSeq();
    setPending((p) => {
      const next = p.filter((e) => e.untilSeq === undefined || e.untilSeq > head);
      return next.length === p.length ? p : next;
    });
  }, [client, state, pending]);
  const create = (shape: Shape) => holdUntilApplied([shape], client.createShape(shape).then((r) => [r]));


  // shortcut: no trailing send, so peers may see a cursor or ghost up to one gap behind where it stopped; add a trailing timer if that shows.
  const lastCursorSent = useRef(Number.NEGATIVE_INFINITY);
  const lastPreviewSent = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === " " && !isTypingInField()) {
        e.preventDefault();
        setSpaceDown(true);
      }
      if (e.key === "Escape") {
        setConnecting(null);
        setCreating(null);
        setMarquee(null);
        setPenStroke(null);
        setErasingTrail(null);
        isErasingRef.current = false;
        erasedIdsInStroke.current.clear();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === " ") setSpaceDown(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  // Convert screen coordinates to canvas space
  const screenToCanvas = useCallback(
    (clientX: number, clientY: number): Point => {
      if (!svgRef.current) return { x: 0, y: 0 };
      const rect = svgRef.current.getBoundingClientRect();
      return {
        x: Math.round((clientX - rect.left - pan.x) / zoom),
        y: Math.round((clientY - rect.top - pan.y) / zoom),
      };
    },
    [pan, zoom],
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

  const startPan = (e: React.PointerEvent) => {
    setIsPanning(true);
    setPanStart({ x: e.clientX - pan.x, y: e.clientY - pan.y });
  };

  // Shapes as drawn now: confirmed state with this person's not-yet-confirmed changes on top.
  const shown: Record<string, Shape> = { ...state.shapes };
  for (const entry of pending) for (const s of entry.shapes) shown[s.id] = s;

  // ---- Eraser handling ----------------------------------------------------------------------------------------

  const eraseAtPoint = useCallback(
    (pos: Point) => {
      if (readOnly) return;
      const hitRadius = Math.max(14, 16 / zoom);
      const shapesToDelete: string[] = [];

      // Shapes still waiting for the server are drawn, so the eraser must hit them too.
      for (const shape of Object.values(shown)) {
        if (erasedIdsInStroke.current.has(shape.id)) continue;
        if (hitTestShape(shape, pos, hitRadius, shown)) {
          shapesToDelete.push(shape.id);
        }
      }

      if (shapesToDelete.length === 0) return;

      const allGone = new Set(shapesToDelete);
      // Clean up connectors whose ends are deleted
      for (const s of Object.values(shown)) {
        if (s.kind === "connector" && (allGone.has(s.fromShapeId) || allGone.has(s.toShapeId))) {
          allGone.add(s.id);
        }
      }

      for (const id of allGone) {
        erasedIdsInStroke.current.add(id);
        void client.deleteShape(id);
      }
      onSelect(selectedIds.filter((id) => !allGone.has(id)));
    },
    [client, onSelect, readOnly, selectedIds, shown, zoom],
  );

  // ---- Text editing -------------------------------------------------------------------------------------------

  const openText = (edit: TextEdit) => {
    if (readOnly) return;
    setTextDraft(edit.mode === "edit" ? state.shapes[edit.id]?.label ?? "" : "");
    setTextEdit(edit);
  };

  /** Saves the open text editor once; blur and an outside click can both ask for it. */
  const commitText = () => {
    const edit = textEditRef.current;
    if (!edit) return;
    textEditRef.current = null;
    setTextEdit(null);
    const text = textDraft.replace(/\s+$/, "");
    if (edit.mode === "new") {
      if (!text) return;
      const size = measure(text);
      const id = `text-${globalThis.crypto.randomUUID()}`;
      create({
        id,
        kind: "text",
        x: edit.at.x,
        y: edit.at.y,
        ...size,
        color: "transparent",
        strokeColor: drawStyle.strokeColor,
        opacity: drawStyle.opacity,
        label: text,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      onSelect([id]);
      onToolChange("select");
      return;
    }
    const shape = state.shapes[edit.id];
    if (!shape) return;
    if (shape.kind === "text") {
      // An emptied text item is removed, as in Excalidraw.
      if (!text) {
        void client.deleteShape(shape.id);
        return;
      }
      const size = measure(text);
      const sent: Array<Promise<ActionResult>> = [];
      if (text !== shape.label) sent.push(client.labelShape(shape.id, text));
      if (size.width !== shape.width || size.height !== shape.height) sent.push(client.resizeShape(shape.id, size.width, size.height));
      if (sent.length > 0) holdUntilApplied([{ ...shape, label: text, ...size }], Promise.all(sent));
      return;
    }
    if (text !== (shape.label ?? "")) holdUntilApplied([{ ...shape, label: text }], client.labelShape(shape.id, text).then((r) => [r]));
  };

  // ---- Pointer handling ---------------------------------------------------------------------------------------

  /** What the active drawing tool does on a press at `pos` (on empty canvas or on top of a shape). */
  const startToolAction = (pos: Point, onShape?: Shape): boolean => {
    if (readOnly) return false;
    if (activeTool === "text" && onShape && onShape.kind !== "connector" && onShape.kind !== "sticky_note") {
      openText({ mode: "edit", id: onShape.id });
      return true;
    }
    if (activeTool === "pen") {
      setPenStroke([pos]);
      return true;
    }
    if (activeTool === "rectangle" || activeTool === "ellipse") {
      setCreating({ kind: activeTool, start: pos, current: pos, square: false });
      return true;
    }
    if (activeTool === "text") {
      openText({ mode: "new", at: pos });
      return true;
    }
    return false;
  };

  // Pointer Down on background
  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    // A press on empty canvas ends an unfinished connector or text (presses on shapes are handled by the shape).
    if (connecting) {
      setConnecting(null);
      return;
    }
    if (textEditRef.current) {
      commitText();
      return;
    }

    if (e.button === 1 || e.altKey || spaceDown || activeTool === "hand") {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    const pos = screenToCanvas(e.clientX, e.clientY);
    if (activeTool === "eraser") {
      isErasingRef.current = true;
      setErasingTrail([pos]);
      erasedIdsInStroke.current.clear();
      eraseAtPoint(pos);
      return;
    }
    if (activeTool === "select") {
      setMarquee({ start: pos, current: pos, base: e.shiftKey ? selectedIds : [] });
      if (!e.shiftKey) onSelect([]);
      return;
    }
    startToolAction(pos);
  };

  // Pointer Move
  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    // No button is down, so the release was missed (for example a press and release dispatched in one task): finish
    // it now instead of letting hover draw or drag. An arrow waiting for its second click is not a press.
    const pressing = isPanning || isErasingRef.current || penStroke || resizing || creating || marquee || dragging;
    if (e.buttons === 0 && pressing && !connecting) {
      void handlePointerUp(e);
      return;
    }

    if (isPanning) {
      setPan({
        x: e.clientX - panStart.x,
        y: e.clientY - panStart.y,
      });
      return;
    }

    const pos = screenToCanvas(e.clientX, e.clientY);

    if (activeTool === "eraser" && isErasingRef.current) {
      setErasingTrail((prev) => (prev ? [...prev.slice(-25), pos] : [pos]));
      eraseAtPoint(pos);
      return;
    }

    if (penStroke) {
      const last = penStroke[penStroke.length - 1];
      if (!last || Math.hypot(pos.x - last.x, pos.y - last.y) >= 2) {
        setPenStroke((prev) => (prev ? [...prev, pos] : null));
      }
      return;
    }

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

    if (creating) {
      setCreating((prev) => (prev ? { ...prev, current: pos, square: e.shiftKey } : null));
      return;
    }

    if (marquee) {
      setMarquee((prev) => (prev ? { ...prev, current: pos } : null));
      return;
    }

    if (dragging) {
      const offset = { x: pos.x - dragging.start.x, y: pos.y - dragging.start.y };
      setDragging((prev) => (prev ? { ...prev, offset } : null));
      // Throttled so drag_end and presence pings are not dropped by the room's ephemeral rate limit.
      // shortcut: peers get a ghost only for a single dragged shape; send one combined preview if group ghosts matter.
      const only = dragging.ids.length === 1 ? state.shapes[dragging.ids[0]!] : undefined;
      if (only && passesThrottle(lastPreviewSent.current, e.timeStamp)) {
        lastPreviewSent.current = e.timeStamp;
        client.sendDragPreview(only.id, only.x + offset.x, only.y + offset.y);
      }
      return;
    }

    if (connecting) {
      setConnecting((prev) => (prev ? { ...prev, currentPos: pos } : null));
    }

    if (passesThrottle(lastCursorSent.current, e.timeStamp)) {
      lastCursorSent.current = e.timeStamp;
      client.sendCursor(pos.x, pos.y, presenceColor);
    }
  };

  // Pointer Up
  const handlePointerUp = async (e: React.PointerEvent<SVGSVGElement>) => {
    if (isPanning) {
      setIsPanning(false);
      return;
    }

    if (isErasingRef.current) {
      isErasingRef.current = false;
      setErasingTrail(null);
      erasedIdsInStroke.current.clear();
      return;
    }

    if (penStroke) {
      const pts = penStroke;
      setPenStroke(null);
      if (pts.length > 0) {
        let minX = pts[0]!.x;
        let minY = pts[0]!.y;
        let maxX = pts[0]!.x;
        let maxY = pts[0]!.y;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        const width = Math.max(2, maxX - minX);
        const height = Math.max(2, maxY - minY);
        const relativePoints = pts.map((p) => ({ x: p.x - minX, y: p.y - minY }));
        const id = `pen-${globalThis.crypto.randomUUID()}`;
        create({
          id,
          kind: "freedraw",
          x: minX,
          y: minY,
          width,
          height,
          points: relativePoints,
          color: "transparent",
          strokeColor: drawStyle.strokeColor,
          strokeWidth: drawStyle.strokeWidth,
          strokeStyle: drawStyle.strokeStyle,
          opacity: drawStyle.opacity,
          createdAt: Date.now(),
          createdBy: client.actor,
        });
        onSelect([id]);
      }
      return;
    }

    if (connecting) {
      // Releasing over another shape completes a drag-from-anchor connector.
      const el = e.target as Element | null;
      const targetEl = el?.closest?.('g[id^="shape-"]');
      const target = targetEl ? state.shapes[targetEl.id.slice("shape-".length)] : undefined;
      const side = (el?.closest?.("[data-anchor]")?.getAttribute("data-anchor") ?? undefined) as AnchorSide | undefined;
      const pos = screenToCanvas(e.clientX, e.clientY);
      const moved = Math.hypot(pos.x - connectStart.current.x, pos.y - connectStart.current.y);
      finishConnector(target, true, moved, side);
      return;
    }

    if (creating) {
      const { kind, start, current, square } = creating;
      setCreating(null);
      // A click draws nothing; only a drag makes a shape.
      if (isClick(start, current)) return;
      const id = `${kind === "rectangle" ? "rect" : "ellipse"}-${globalThis.crypto.randomUUID()}`;
      create({
        id,
        kind,
        ...dragBox(start, current, square),
        ...drawStyle,
        createdAt: Date.now(),
        createdBy: client.actor,
      });
      onSelect([id]);
      onToolChange("select");
      return;
    }

    if (marquee) {
      const { start, current, base } = marquee;
      setMarquee(null);
      if (isClick(start, current)) return;
      const picked = shapesInBox(state.shapes, dragBox(start, current));
      onSelect([...new Set([...base, ...picked])]);
      return;
    }

    if (resizing) {
      const { shapeId, initialBox: a, currentBox: b } = resizing;
      setResizing(null);
      const shape = state.shapes[shapeId];
      if (shape && (a.x !== b.x || a.y !== b.y || a.width !== b.width || a.height !== b.height)) {
        // One action carries size and top-left, so a resize from the top or left never lands half done.
        const done = client.resizeShape(shapeId, b.width, b.height, b.x, b.y);
        holdUntilApplied([{ ...shape, ...b }], done.then((r) => [r]));
        await done;
      }
      void client.releaseElement(shapeId);
      return;
    }

    if (dragging) {
      const { ids, offset, clickedId } = dragging;
      setDragging(null);
      if (offset.x === 0 && offset.y === 0 && selectedIds.length > 1 && !e.shiftKey) onSelect([clickedId]);
      // Each shape settles with one move (when it moved) and gives its claim back.
      const done = Promise.all(ids.map((id) => client.endDrag(id, offset.x, offset.y)));
      if (offset.x !== 0 || offset.y !== 0) {
        const moved = ids.flatMap((id) => {
          const s = state.shapes[id];
          return s ? [{ ...s, x: s.x + offset.x, y: s.y + offset.y }] : [];
        });
        holdUntilApplied(moved, done);
      }
      await done;
    }
  };

  // Press on a shape: select it (Shift toggles), then move the whole selection
  const handleShapePointerDown = async (e: React.PointerEvent, shape: Shape) => {
    e.stopPropagation();
    if (connecting) {
      finishConnector(shape, false, 0);
      return;
    }
    if (textEditRef.current) commitText();
    if (e.button === 1 || spaceDown || activeTool === "hand") {
      startPan(e);
      return;
    }
    if (e.button !== 0) return;

    const pos = screenToCanvas(e.clientX, e.clientY);
    if (activeTool === "eraser") {
      isErasingRef.current = true;
      setErasingTrail([pos]);
      erasedIdsInStroke.current.clear();
      eraseAtPoint(pos);
      return;
    }
    // Drawing tools draw on top of shapes, as on empty canvas.
    if (activeTool !== "select") {
      startToolAction(pos, shape);
      return;
    }

    if (e.shiftKey) {
      onSelect(selectedIds.includes(shape.id) ? selectedIds.filter((id) => id !== shape.id) : [...selectedIds, shape.id]);
      return;
    }
    const selection = selectedIds.includes(shape.id) ? [...selectedIds] : [shape.id];
    if (!selectedIds.includes(shape.id)) onSelect(selection);
    if (readOnly) return;

    // Connectors follow their ends, so only boxes, ellipses and text are moved.
    const movable = selection.filter((id) => {
      const s = state.shapes[id];
      return s !== undefined && s.kind !== "connector";
    });
    if (movable.length === 0) return;

    // The drag starts at once and the claims go out alongside it, so the shape follows the pointer from the first
    // move. The server still decides (TTL, host override): a refused shape drops out of the drag and goes back.
    // The move and release sent on pointer-up queue behind the claim on the same connection, so a quick click still
    // leaves no claim behind, and a move on a refused shape is refused too.
    setDragging({ ids: movable, start: pos, offset: { x: 0, y: 0 }, clickedId: shape.id });
    movable.forEach((id) => {
      void client.startDrag(id).then((res) => {
        if (!res.ok) setDragging((d) => (d ? { ...d, ids: d.ids.filter((x) => x !== id) } : d));
      });
    });
  };

  // Start resizing from a handle of the one selected shape; claimed like a drag so peers cannot edit it meanwhile.
  const handleStartResize = async (e: React.PointerEvent, shape: Shape, handle: ResizeHandle) => {
    e.stopPropagation();
    if (readOnly || shape.kind === "connector") return;
    const pos = screenToCanvas(e.clientX, e.clientY);
    // As with a drag: resize at once, claim alongside; a refused claim ends the resize and the shape goes back.
    const initialBox = { x: shape.x, y: shape.y, width: shape.width, height: shape.height };
    setResizing({ shapeId: shape.id, handle, startCanvasPointer: pos, initialBox, currentBox: initialBox });
    const claimRes = await client.claimElement(shape.id);
    if (!claimRes.ok) setResizing((r) => (r?.shapeId === shape.id ? null : r));
  };

  // Double-click: edit a shape's text, or start a text item on empty canvas
  const handleDoubleClick = (e: React.MouseEvent<SVGSVGElement>) => {
    if (e.target !== svgRef.current || readOnly) return;
    openText({ mode: "new", at: screenToCanvas(e.clientX, e.clientY) });
  };

  // ---- Connectors ---------------------------------------------------------------------------------------------

  /** `pressAt` is where the pointer went down, to tell a click (keep waiting) from a drag-and-drop on release. */
  const startConnector = (shape: Shape, side: AnchorSide | undefined, pressAt: Point) => {
    if (readOnly) return;
    connectStart.current = pressAt;
    setConnecting({ fromShapeId: shape.id, fromAnchor: side, currentPos: pressAt });
  };

  const finishConnector = (target: Shape | undefined, isRelease: boolean, movedPx: number, side?: AnchorSide) => {
    if (!connecting) return;
    const step = connectorStep(connecting.fromShapeId, target, isRelease, movedPx);
    if (step === "connect" && target) handleEndConnectorTo(target.id, side);
    else if (step === "cancel") setConnecting(null);
  };

  // Connector tool: a dot starts or ends the connector on that side; the body leaves the side to face the other end.
  const handleAnchorPress = (e: React.PointerEvent, shape: Shape, side: AnchorSide) => {
    if (readOnly) return;
    if (connecting) finishConnector(shape, false, 0, side);
    else startConnector(shape, side, screenToCanvas(e.clientX, e.clientY));
  };
  const handleConnectorToolPress = (e: React.PointerEvent, shape: Shape) => {
    if (readOnly) return;
    if (connecting) finishConnector(shape, false, 0);
    else startConnector(shape, undefined, screenToCanvas(e.clientX, e.clientY));
  };

  const handleEndConnectorTo = (targetShapeId: string, toAnchor?: AnchorSide) => {
    if (readOnly) return;
    if (connecting && connecting.fromShapeId !== targetShapeId) {
      const from = state.shapes[connecting.fromShapeId];
      const to = state.shapes[targetShapeId];
      const minX = from && to ? Math.min(from.x, to.x) : 0;
      const minY = from && to ? Math.min(from.y, to.y) : 0;
      const maxX = from && to ? Math.max(from.x + from.width, to.x + to.width) : 100;
      const maxY = from && to ? Math.max(from.y + from.height, to.y + to.height) : 100;

      const connectorId = `conn-${globalThis.crypto.randomUUID()}`;
      create({
        id: connectorId,
        kind: "connector",
        fromShapeId: connecting.fromShapeId,
        toShapeId: targetShapeId,
        ...(connecting.fromAnchor ? { fromAnchor: connecting.fromAnchor } : {}),
        ...(toAnchor ? { toAnchor } : {}),
        x: minX,
        y: minY,
        width: Math.max(1, maxX - minX),
        height: Math.max(1, maxY - minY),
        // A connector's `color` is its line colour.
        color: drawStyle.strokeColor,
        strokeColor: drawStyle.strokeColor,
        strokeWidth: drawStyle.strokeWidth,
        strokeStyle: drawStyle.strokeStyle,
        opacity: drawStyle.opacity,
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

  // ---- Rendering ----------------------------------------------------------------------------------------------

  // Shapes as drawn now: local drag offset and resize box applied before the server confirms them.
  const dragged = new Set(dragging?.ids ?? []);
  const renderShapes = Object.values(shown).map((s) => {
    if (dragging && dragged.has(s.id)) return { ...s, x: s.x + dragging.offset.x, y: s.y + dragging.offset.y };
    if (resizing && resizing.shapeId === s.id && s.kind !== "connector") return { ...s, ...resizing.currentBox };
    return s;
  });
  const renderedById = new Map(renderShapes.map((s) => [s.id, s]));
  const singleSelected = selectedIds.length === 1 ? selectedIds[0] : undefined;
  const editingId = textEdit?.mode === "edit" ? textEdit.id : undefined;

  const cursor = isPanning
    ? "grabbing"
    : spaceDown || activeTool === "hand"
      ? "grab"
      : activeTool === "text"
        ? "text"
        : activeTool === "eraser"
          ? "crosshair"
          : activeTool === "select"
            ? "default"
            : "crosshair";

  // Text editor geometry: free text grows with its content; text in a shape fills the shape and is centred.
  const editorShape = editingId ? renderedById.get(editingId) : undefined;
  const draftSize = measure(textDraft);
  const editor = !textEdit
    ? undefined
    : textEdit.mode === "new" || editorShape?.kind === "text"
      ? {
          x: textEdit.mode === "new" ? textEdit.at.x : editorShape!.x,
          y: textEdit.mode === "new" ? textEdit.at.y : editorShape!.y,
          width: draftSize.width + TEXT_FONT_SIZE,
          height: draftSize.height,
          center: false,
          color: textEdit.mode === "new" ? drawStyle.strokeColor : styleOf(editorShape!).strokeColor,
        }
      : editorShape
        ? {
            x: editorShape.x,
            y: editorShape.y,
            width: editorShape.width,
            height: editorShape.height,
            center: true,
            color: styleOf(editorShape).strokeColor,
          }
        : undefined;

  const previewBox = creating ? dragBox(creating.start, creating.current, creating.square) : undefined;
  // Start of the connector being drawn: the pressed dot, or the side facing the pointer.
  const connectSource = connecting ? renderedById.get(connecting.fromShapeId) : undefined;
  const connectFrom =
    connecting && connectSource
      ? connecting.fromAnchor
        ? anchorPoint(connectSource, connecting.fromAnchor)
        : connectorEnds(connectSource, { ...connecting.currentPos, width: 0, height: 0 }).from
      : undefined;
  const marqueeBox = marquee ? dragBox(marquee.start, marquee.current) : undefined;

  return (
    <svg
      ref={svgRef}
      role="application"
      aria-label="Whiteboard canvas"
      style={{
        width: "100%",
        height: "100%",
        display: "block",
        backgroundColor: "#ffffff",
        cursor,
        touchAction: "none",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      // Leaving the canvas (window edge, toolbar, panel) ends a drag, but an arrow waiting for its second click stays.
      onPointerLeave={(e) => {
        if (isErasingRef.current) {
          isErasingRef.current = false;
          setErasingTrail(null);
          erasedIdsInStroke.current.clear();
        }
        if (!connecting) void handlePointerUp(e);
      }}
      onDoubleClick={handleDoubleClick}
    >
      <defs>
        {/* The arrowhead takes the colour of the line it ends */}
        <marker id="arrowhead" markerWidth={10} markerHeight={7} refX={9} refY={3.5} orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="context-stroke" />
        </marker>
      </defs>

      <g transform={`translate(${pan.x}, ${pan.y}) scale(${zoom})`}>
        {/* 1. Connectors first so geometric shapes render on top */}
        {renderShapes
          .filter((s) => s.kind === "connector")
          .map((shape) => (
            <ShapeItem
              key={shape.id}
              shape={shape}
              isSelected={selectedIds.includes(shape.id)}
              showHandles={false}
              isConnectorMode={activeTool === "connector"}
              isEraserMode={activeTool === "eraser"}
              readOnly={readOnly}
              isEditingText={false}
              isClaimedByPeer={false}
              zoom={zoom}
              onPointerDown={(e) => void handleShapePointerDown(e, shape)}
              onAnchorPress={(side, e) => handleAnchorPress(e, shape, side)}
              onConnectorToolPress={(e) => handleConnectorToolPress(e, shape)}
              onUpdateLabel={handleUpdateLabel}
              fromShape={shape.kind === "connector" ? renderedById.get(shape.fromShapeId) : undefined}
              toShape={shape.kind === "connector" ? renderedById.get(shape.toShapeId) : undefined}
            />
          ))}

        {/* 2. Boxes, ellipses and text */}
        {renderShapes
          .filter((s) => s.kind !== "connector")
          .map((shape) => {
            const claim = state.claims[shape.id];
            // Display only: wall clock vs the claim's server time, so an abandoned claim stops showing a lock.
            const isClaimedByPeer = Boolean(
              claim && claim.actor !== client.actor && isClaimActive(claim, { time: Date.now() }),
            );
            return (
              <ShapeItem
                key={shape.id}
                shape={shape}
                isSelected={selectedIds.includes(shape.id)}
                // Text sizes itself to its content, so it gets no resize handles.
                showHandles={singleSelected === shape.id && shape.kind !== "text" && activeTool === "select" && !editingId}
                isConnectorMode={activeTool === "connector"}
                isEraserMode={activeTool === "eraser"}
                readOnly={readOnly}
                isEditingText={editingId === shape.id}
                isClaimedByPeer={isClaimedByPeer}
                peerClaimant={claim?.actor}
                onPointerDown={(e) => void handleShapePointerDown(e, shape)}
                onDoubleClick={shape.kind === "sticky_note" ? undefined : () => openText({ mode: "edit", id: shape.id })}
                onStartResize={(e, handle) => void handleStartResize(e, shape, handle)}
                zoom={zoom}
                onAnchorPress={(side, e) => handleAnchorPress(e, shape, side)}
                onConnectorToolPress={(e) => handleConnectorToolPress(e, shape)}
                onUpdateLabel={handleUpdateLabel}
              />
            );
          })}

        {/* 3. Shape being drawn */}
        {previewBox && creating && (
          <g opacity={drawStyle.opacity / 100} style={{ pointerEvents: "none" }}>
            {creating.kind === "rectangle" ? (
              <rect
                {...previewBox}
                rx={Math.min(8, previewBox.width / 4, previewBox.height / 4)}
                fill={drawStyle.color}
                stroke={drawStyle.strokeColor}
                strokeWidth={drawStyle.strokeWidth}
                strokeDasharray={dashArray(drawStyle.strokeStyle, drawStyle.strokeWidth)}
              />
            ) : (
              <ellipse
                cx={previewBox.x + previewBox.width / 2}
                cy={previewBox.y + previewBox.height / 2}
                rx={previewBox.width / 2}
                ry={previewBox.height / 2}
                fill={drawStyle.color}
                stroke={drawStyle.strokeColor}
                strokeWidth={drawStyle.strokeWidth}
                strokeDasharray={dashArray(drawStyle.strokeStyle, drawStyle.strokeWidth)}
              />
            )}
          </g>
        )}

        {/* 4. Selection box */}
        {marqueeBox && (
          <rect
            {...marqueeBox}
            fill="rgba(105, 101, 219, 0.08)"
            stroke="#6965db"
            strokeWidth={1 / zoom}
            strokeDasharray={`${4 / zoom} ${3 / zoom}`}
            style={{ pointerEvents: "none" }}
          />
        )}

        {/* 5. Ghost Drag Previews from other peers */}
        <GhostPreview previews={client.getPeerDragPreviews()} shapes={state.shapes} />

        {/* 6. Live Multi-User Cursors */}
        <Cursors cursors={client.getPeerCursors()} />

        {/* 7. Active Connector Drag Preview Line */}
        {connecting && connectFrom && (
          <line
            x1={connectFrom.x}
            y1={connectFrom.y}
            x2={connecting.currentPos.x}
            y2={connecting.currentPos.y}
            stroke="#3b82f6"
            strokeWidth={2}
            strokeDasharray="5 5"
            markerEnd="url(#arrowhead)"
            style={{ pointerEvents: "none" }}
          />
        )}

        {/* 7b. Live Preview of Active Freehand Sketchpen Stroke */}
        {penStroke && penStroke.length > 0 && (
          <path
            d={pointsToSvgPath(penStroke, 0, 0)}
            fill="none"
            stroke={drawStyle.strokeColor}
            strokeWidth={drawStyle.strokeWidth}
            strokeDasharray={dashArray(drawStyle.strokeStyle, drawStyle.strokeWidth)}
            strokeLinecap="round"
            strokeLinejoin="round"
            opacity={drawStyle.opacity / 100}
            style={{ pointerEvents: "none" }}
          />
        )}

        {/* 7c. Live Preview of Eraser Wiping Trail & Head */}
        {erasingTrail && erasingTrail.length > 0 && (
          <g style={{ pointerEvents: "none" }}>
            <path
              d={pointsToSvgPath(erasingTrail, 0, 0)}
              fill="none"
              stroke="rgba(239, 68, 68, 0.35)"
              strokeWidth={Math.max(16, 20 / zoom)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle
              cx={erasingTrail[erasingTrail.length - 1]!.x}
              cy={erasingTrail[erasingTrail.length - 1]!.y}
              r={Math.max(8, 10 / zoom)}
              fill="rgba(239, 68, 68, 0.25)"
              stroke="#ef4444"
              strokeWidth={Math.max(1.5, 2 / zoom)}
            />
          </g>
        )}

        {/* 8. Text editor: plain text typed in place, no box around it */}
        {textEdit && editor && (
          <foreignObject x={editor.x} y={editor.y} width={editor.width} height={editor.height} style={{ overflow: "visible" }}>
            <textarea
              ref={textareaRef}
              aria-label="Text"
              value={textDraft}
              wrap={editor.center ? "soft" : "off"}
              onChange={(e) => setTextDraft(e.target.value)}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => e.stopPropagation()}
              onBlur={commitText}
              onKeyDown={(e) => {
                // Enter adds a line; Escape or Ctrl/Cmd+Enter finishes, as in Excalidraw.
                if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
                  e.preventDefault();
                  commitText();
                }
              }}
              style={{
                width: "100%",
                height: "100%",
                margin: 0,
                padding: editor.center
                  ? `${Math.max(0, (editor.height - draftSize.height) / 2)}px 4px 0`
                  : 0,
                border: "none",
                outline: "none",
                resize: "none",
                overflow: "hidden",
                background: "transparent",
                fontSize: TEXT_FONT_SIZE,
                lineHeight: TEXT_LINE_HEIGHT,
                fontFamily: TEXT_FONT_FAMILY,
                color: editor.color,
                textAlign: editor.center ? "center" : "left",
                whiteSpace: editor.center ? "pre-wrap" : "pre",
              }}
            />
          </foreignObject>
        )}
      </g>
    </svg>
  );
};
