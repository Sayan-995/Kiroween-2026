import React, { useEffect, useRef, useState } from "react";
import type { AnchorSide, Shape } from "../../domain/types.js";
import { ANCHOR_SIDES, RESIZE_HANDLES, anchorPoint, connectorEnds, dashArray, styleOf, type ResizeHandle } from "../types.js";
import { pointsToSvgPath } from "../air/air-math.js";

const HANDLE_CURSOR: Record<ResizeHandle, string> = {
  nw: "nwse-resize",
  se: "nwse-resize",
  ne: "nesw-resize",
  sw: "nesw-resize",
  n: "ns-resize",
  s: "ns-resize",
  e: "ew-resize",
  w: "ew-resize",
};

/** Font for free text and text inside shapes; the Canvas measures text with the same values. */
export const TEXT_FONT_SIZE = 20;
export const TEXT_LINE_HEIGHT = 1.25;
export const TEXT_FONT_FAMILY = `-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;

export interface ShapeItemProps {
  readonly shape: Shape;
  readonly isSelected: boolean;
  /** Resize handles: only when this is the one selected shape and the user may edit. */
  readonly showHandles: boolean;
  readonly isConnectorMode: boolean;
  readonly isEraserMode?: boolean;
  readonly isClaimedByPeer: boolean;
  readonly readOnly: boolean;
  /** True while the Canvas text editor is open on this shape, so its own text is hidden. */
  readonly isEditingText: boolean;
  readonly peerClaimant?: string | undefined;
  readonly onPointerDown: (e: React.PointerEvent) => void;
  readonly onDoubleClick?: (() => void) | undefined;
  readonly onStartResize?: ((e: React.PointerEvent, handle: ResizeHandle) => void) | undefined;
  /** Canvas zoom, so selection handles keep the same on-screen size. */
  readonly zoom?: number | undefined;
  /** Press on one of the four connector dots (connector tool only). */
  readonly onAnchorPress: (side: AnchorSide, e: React.PointerEvent) => void;
  readonly onConnectorToolPress: (e: React.PointerEvent) => void;
  readonly onUpdateLabel: (shapeId: string, label: string) => void;
  readonly fromShape?: Shape | undefined;
  readonly toShape?: Shape | undefined;
}

const textStyle = (color: string): React.CSSProperties => ({
  fontSize: TEXT_FONT_SIZE,
  lineHeight: TEXT_LINE_HEIGHT,
  fontFamily: TEXT_FONT_FAMILY,
  color,
  whiteSpace: "pre-wrap",
  overflowWrap: "break-word",
});

export const ShapeItem: React.FC<ShapeItemProps> = ({
  shape,
  isSelected,
  showHandles,
  isConnectorMode,
  isEraserMode,
  isClaimedByPeer,
  readOnly,
  isEditingText,
  peerClaimant,
  onPointerDown,
  onDoubleClick,
  onStartResize,
  zoom = 1,
  onAnchorPress,
  onConnectorToolPress,
  onUpdateLabel,
  fromShape,
  toShape,
}) => {
  // Legacy sticky notes type into a local draft and commit one label_shape per pause, not per keystroke.
  const [noteDraft, setNoteDraft] = useState(shape.label ?? "");
  const noteFocused = useRef(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const serverLabel = useRef(shape.label ?? "");
  serverLabel.current = shape.label ?? "";

  useEffect(() => {
    if (!noteFocused.current) setNoteDraft(shape.label ?? "");
  }, [shape.label]);
  useEffect(() => () => clearTimeout(noteTimer.current), []);

  const commitNote = (text: string) => {
    clearTimeout(noteTimer.current);
    if (text !== serverLabel.current) onUpdateLabel(shape.id, text);
  };

  const style = styleOf(shape);
  const stroke = isClaimedByPeer ? "#dc2626" : style.strokeColor;
  const dash = dashArray(style.strokeStyle, style.strokeWidth);
  const opacity = style.opacity / 100;

  // 1. Connector line between the attachment points on two shapes' sides
  if (shape.kind === "connector") {
    if (!fromShape || !toShape) return null;
    const ends = connectorEnds(fromShape, toShape, shape.fromAnchor, shape.toAnchor);
    const { x: x1, y: y1 } = ends.from;
    const { x: x2, y: y2 } = ends.to;
    return (
      <g onPointerDown={onPointerDown} style={{ cursor: isEraserMode ? "crosshair" : "pointer" }} opacity={opacity} className="whiteboard-shape">
        {isSelected && (
          <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#a5c8ff" strokeWidth={style.strokeWidth + 6 / zoom} strokeLinecap="round" />
        )}
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={style.strokeColor}
          strokeWidth={style.strokeWidth}
          strokeDasharray={dash}
          strokeLinecap="round"
          markerEnd="url(#arrowhead)"
        />
        {/* Invisible wider stroke for easier clicking */}
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="transparent" strokeWidth={14} />
        {shape.label && (
          <text
            x={(x1 + x2) / 2}
            y={(y1 + y2) / 2 - 8}
            textAnchor="middle"
            fill={style.strokeColor}
            fontSize={14}
            style={{ pointerEvents: "none" }}
          >
            {shape.label}
          </text>
        )}
      </g>
    );
  }

  // 2. Rectangle, ellipse, text and legacy sticky notes
  const { x, y, width, height } = shape;
  const fill = shape.color === "transparent" ? "transparent" : shape.color;


  // Selection box sits just outside the shape; sizes are divided by zoom to stay constant on screen.
  const pad = 4 / zoom;
  const box = { x: x - pad, y: y - pad, width: width + 2 * pad, height: height + 2 * pad };
  const handleSize = 8 / zoom;
  const edgeThickness = 8 / zoom;
  const handlePoint = (h: ResizeHandle) => ({
    x: h.includes("w") ? box.x : h.includes("e") ? box.x + box.width : box.x + box.width / 2,
    y: h.includes("n") ? box.y : h.includes("s") ? box.y + box.height : box.y + box.height / 2,
  });
  const edges: Array<{ handle: ResizeHandle; x: number; y: number; width: number; height: number }> = [
    { handle: "n", x: box.x, y: box.y - edgeThickness / 2, width: box.width, height: edgeThickness },
    { handle: "s", x: box.x, y: box.y + box.height - edgeThickness / 2, width: box.width, height: edgeThickness },
    { handle: "w", x: box.x - edgeThickness / 2, y: box.y, width: edgeThickness, height: box.height },
    { handle: "e", x: box.x + box.width - edgeThickness / 2, y: box.y, width: edgeThickness, height: box.height },
  ];
  const canResize = showHandles && !readOnly && !isConnectorMode && onStartResize !== undefined;

  // Text inside a rectangle or ellipse is centred in the shape (an ellipse uses its inner box).
  const inset = shape.kind === "ellipse" ? 0.15 : 0.05;
  const labelBox = { x: x + width * inset, y: y + height * inset, width: width * (1 - 2 * inset), height: height * (1 - 2 * inset) };

  return (
    <g
      id={`shape-${shape.id}`}
      onPointerDown={(e) => {
        if (isConnectorMode) {
          e.stopPropagation();
          onConnectorToolPress(e);
        } else {
          onPointerDown(e);
        }
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        if (!readOnly) onDoubleClick?.();
      }}
      style={{
        cursor: isConnectorMode || isEraserMode ? "crosshair" : isClaimedByPeer ? "not-allowed" : "move",
      }}
      className="whiteboard-shape"
    >
      <g opacity={opacity}>
        {shape.kind === "rectangle" && (
          <rect
            x={x}
            y={y}
            width={width}
            height={height}
            rx={Math.min(8, width / 4, height / 4)}
            fill={fill}
            stroke={stroke}
            strokeWidth={style.strokeWidth}
            strokeDasharray={dash}
            strokeLinecap="round"
          />
        )}

        {shape.kind === "ellipse" && (
          <ellipse
            cx={x + width / 2}
            cy={y + height / 2}
            rx={width / 2}
            ry={height / 2}
            fill={fill}
            stroke={stroke}
            strokeWidth={style.strokeWidth}
            strokeDasharray={dash}
            strokeLinecap="round"
          />
        )}

        {shape.kind === "freedraw" && shape.points && (
          <path
            d={pointsToSvgPath(shape.points, x, y)}
            fill="none"
            stroke={stroke}
            strokeWidth={style.strokeWidth}
            strokeDasharray={dash}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {shape.kind === "text" && (
          <>
            {/* Transparent hit area, so the whole text box can be clicked, not only the glyphs */}
            <rect x={x} y={y} width={width} height={height} fill="transparent" />
            {!isEditingText && (
              <foreignObject x={x} y={y} width={width + 4} height={height + 4} style={{ overflow: "visible" }}>
                <div style={{ ...textStyle(isClaimedByPeer ? "#dc2626" : style.strokeColor), whiteSpace: "pre" }}>
                  {shape.label}
                </div>
              </foreignObject>
            )}
          </>
        )}

        {shape.kind === "sticky_note" && (
          <g>
            <rect x={x} y={y} width={width} height={height} fill={fill || "#fef08a"} stroke={stroke} strokeWidth={1.5} />
            <polygon
              points={`${x + width - 14},${y} ${x + width},${y + 14} ${x + width - 14},${y + 14}`}
              fill="rgba(0,0,0,0.08)"
            />
          </g>
        )}

        {/* Text inside a rectangle or ellipse */}
        {(shape.kind === "rectangle" || shape.kind === "ellipse") && shape.label && !isEditingText && (
          <foreignObject {...labelBox} style={{ pointerEvents: "none", overflow: "visible" }}>
            <div
              style={{
                ...textStyle(style.strokeColor),
                width: "100%",
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
              }}
            >
              {shape.label}
            </div>
          </foreignObject>
        )}
      </g>

      {/* Legacy sticky note text */}
      {shape.kind === "sticky_note" && (
        <foreignObject x={x + 8} y={y + 8} width={width - 16} height={height - 16}>
          <textarea
            value={readOnly ? shape.label ?? "" : noteDraft}
            readOnly={readOnly}
            placeholder={readOnly ? "" : "Type note..."}
            aria-label="Sticky note text"
            onPointerDown={(e) => {
              // Typing must not start a drag or claim on the note.
              if (!readOnly) e.stopPropagation();
            }}
            onFocus={() => {
              noteFocused.current = true;
            }}
            onBlur={() => {
              noteFocused.current = false;
              commitNote(noteDraft);
            }}
            onChange={(e) => {
              const text = e.target.value;
              setNoteDraft(text);
              clearTimeout(noteTimer.current);
              noteTimer.current = setTimeout(() => commitNote(text), 500);
            }}
            style={{
              width: "100%",
              height: "100%",
              border: "none",
              background: "transparent",
              resize: "none",
              outline: "none",
              fontFamily: "inherit",
              fontSize: 14,
              color: "#1e293b",
              lineHeight: 1.4,
              cursor: "text",
            }}
          />
        </foreignObject>
      )}

      {/* Peer Claim Badge */}
      {isClaimedByPeer && (
        <g transform={`translate(${x}, ${y - 20})`}>
          <rect x={0} y={0} width={Math.max(60, (peerClaimant?.length ?? 4) * 8 + 12)} height={18} rx={4} fill="#ef4444" />
          <text x={6} y={13} fill="#ffffff" fontSize={10} fontWeight={600}>
            🔒 {peerClaimant}
          </text>
        </g>
      )}

      {/* Connector anchors: only while the connector tool is active */}
      {isConnectorMode && !readOnly &&
        ANCHOR_SIDES.map((side) => {
          const p = anchorPoint(shape, side);
          return (
            <circle
              key={side}
              data-anchor={side}
              cx={p.x}
              cy={p.y}
              r={5 / zoom}
              fill="#3b82f6"
              stroke="#ffffff"
              strokeWidth={1.5 / zoom}
              style={{ cursor: "crosshair" }}
              onPointerDown={(e) => {
                e.stopPropagation();
                onAnchorPress(side, e);
              }}
            />
          );
        })}

      {/* Selection box: outline on every selected shape; edges and 8 handles only on a single selection */}
      {isSelected && !isConnectorMode && (
        <rect {...box} fill="none" stroke="#2563eb" strokeWidth={1 / zoom} style={{ pointerEvents: "none" }} />
      )}
      {canResize &&
        edges.map((edge) => (
          <rect
            key={edge.handle}
            x={edge.x}
            y={edge.y}
            width={edge.width}
            height={edge.height}
            fill="transparent"
            style={{ cursor: HANDLE_CURSOR[edge.handle] }}
            onPointerDown={(e) => onStartResize?.(e, edge.handle)}
          />
        ))}
      {canResize &&
        RESIZE_HANDLES.map((handle) => {
          const p = handlePoint(handle);
          return (
            <rect
              key={handle}
              x={p.x - handleSize / 2}
              y={p.y - handleSize / 2}
              width={handleSize}
              height={handleSize}
              rx={2 / zoom}
              fill="#ffffff"
              stroke="#2563eb"
              strokeWidth={1.5 / zoom}
              style={{ cursor: HANDLE_CURSOR[handle] }}
              aria-label={`Resize ${handle}`}
              onPointerDown={(e) => onStartResize?.(e, handle)}
            />
          );
        })}
    </g>
  );
};
