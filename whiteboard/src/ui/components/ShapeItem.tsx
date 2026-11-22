import React, { useEffect, useRef, useState } from "react";
import type { Shape } from "../../domain/types.js";

export interface ShapeItemProps {
  readonly shape: Shape;
  readonly isSelected: boolean;
  readonly isConnectorMode: boolean;
  readonly isClaimedByPeer: boolean;
  readonly readOnly: boolean;
  readonly peerClaimant?: string | undefined;
  readonly onSelect: (e: React.PointerEvent) => void;
  readonly onStartResize?: ((e: React.PointerEvent) => void) | undefined;
  readonly onStartConnectorFrom: (shapeId: string, point: { x: number; y: number }) => void;
  readonly onEndConnectorTo: (shapeId: string) => void;
  readonly onUpdateLabel: (shapeId: string, label: string) => void;
  readonly fromShape?: Shape | undefined;
  readonly toShape?: Shape | undefined;
}

export const ShapeItem: React.FC<ShapeItemProps> = ({
  shape,
  isSelected,
  isConnectorMode,
  isClaimedByPeer,
  readOnly,
  peerClaimant,
  onSelect,
  onStartResize,
  onStartConnectorFrom,
  onEndConnectorTo,
  onUpdateLabel,
  fromShape,
  toShape,
}) => {
  const [isEditingLabel, setIsEditingLabel] = useState(false);
  const [labelDraft, setLabelDraft] = useState(shape.label ?? "");

  // Sticky notes type into a local draft and commit one label_shape per pause, not per keystroke.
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

  const handleLabelBlur = () => {
    setIsEditingLabel(false);
    if (labelDraft !== (shape.label ?? "")) {
      onUpdateLabel(shape.id, labelDraft);
    }
  };

  const handleLabelKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) {
      handleLabelBlur();
    } else if (e.key === "Escape") {
      setLabelDraft(shape.label ?? "");
      setIsEditingLabel(false);
    }
  };

  // 1. Render Connector Line
  if (shape.kind === "connector") {
    if (!fromShape || !toShape) return null;
    const x1 = fromShape.x + fromShape.width / 2;
    const y1 = fromShape.y + fromShape.height / 2;
    const x2 = toShape.x + toShape.width / 2;
    const y2 = toShape.y + toShape.height / 2;

    return (
      <g
        onPointerDown={onSelect}
        style={{ cursor: "pointer" }}
        className="whiteboard-shape"
      >
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke={shape.color || "#64748b"}
          strokeWidth={isSelected ? 4 : 2.5}
          markerEnd="url(#arrowhead)"
        />
        {/* Invisible wider stroke for easier clicking */}
        <line
          x1={x1}
          y1={y1}
          x2={x2}
          y2={y2}
          stroke="transparent"
          strokeWidth={14}
        />
        {shape.label && (
          <text
            x={(x1 + x2) / 2}
            y={(y1 + y2) / 2 - 8}
            textAnchor="middle"
            fill="#334155"
            fontSize={12}
            fontWeight={500}
            style={{ pointerEvents: "none" }}
          >
            {shape.label}
          </text>
        )}
      </g>
    );
  }

  // 2. Geometric Shapes: Rectangle, Ellipse, Sticky Note
  const { x, y, width, height, color } = shape;

  // Anchor points for connector snapping
  const anchors = [
    { x: x + width / 2, y, pos: "top" },
    { x: x + width, y: y + height / 2, pos: "right" },
    { x: x + width / 2, y: y + height, pos: "bottom" },
    { x, y: y + height / 2, pos: "left" },
  ];

  const strokeColor = isSelected ? "#2563eb" : isClaimedByPeer ? "#dc2626" : "#334155";
  const strokeWidth = isSelected || isClaimedByPeer ? 2.5 : 1.5;

  return (
    <g
      id={`shape-${shape.id}`}
      onPointerDown={(e) => {
        if (isConnectorMode) {
          e.stopPropagation();
          onEndConnectorTo(shape.id);
        } else {
          onSelect(e);
        }
      }}
      onDoubleClick={() => {
        if (readOnly) return;
        setLabelDraft(shape.label ?? "");
        setIsEditingLabel(true);
      }}
      style={{
        cursor: isConnectorMode ? "crosshair" : isClaimedByPeer ? "not-allowed" : "move",
      }}
      className="whiteboard-shape"
    >
      {/* Visual Shape */}
      {shape.kind === "rectangle" && (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={8}
          ry={8}
          fill={color}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          filter="drop-shadow(0 2px 4px rgba(0,0,0,0.06))"
        />
      )}

      {shape.kind === "ellipse" && (
        <ellipse
          cx={x + width / 2}
          cy={y + height / 2}
          rx={width / 2}
          ry={height / 2}
          fill={color}
          stroke={strokeColor}
          strokeWidth={strokeWidth}
          filter="drop-shadow(0 2px 4px rgba(0,0,0,0.06))"
        />
      )}

      {shape.kind === "sticky_note" && (
        <g>
          <rect
            x={x}
            y={y}
            width={width}
            height={height}
            fill={color || "#fef08a"}
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            filter="drop-shadow(0 4px 6px rgba(0,0,0,0.08))"
          />
          {/* Folded corner decorative touch */}
          <polygon
            points={`${x + width - 14},${y} ${x + width},${y + 14} ${x + width - 14},${y + 14}`}
            fill="rgba(0,0,0,0.08)"
          />
        </g>
      )}

      {/* Label / Content Display */}
      {shape.kind === "sticky_note" ? (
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
      ) : isEditingLabel ? (
        <foreignObject x={x + 10} y={y + height / 2 - 16} width={width - 20} height={32}>
          <input
            autoFocus
            type="text"
            value={labelDraft}
            onChange={(e) => setLabelDraft(e.target.value)}
            onBlur={handleLabelBlur}
            onKeyDown={handleLabelKeyDown}
            style={{
              width: "100%",
              height: "100%",
              fontSize: 14,
              textAlign: "center",
              borderRadius: 4,
              border: "1px solid #3b82f6",
              outline: "none",
              background: "#ffffff",
              color: "#0f172a",
            }}
          />
        </foreignObject>
      ) : (
        shape.label && (
          <text
            x={x + width / 2}
            y={y + height / 2 + 5}
            textAnchor="middle"
            fill="#ffffff"
            fontSize={14}
            fontWeight={600}
            style={{
              pointerEvents: "none",
              textShadow: "0 1px 2px rgba(0,0,0,0.35)",
            }}
          >
            {shape.label}
          </text>
        )
      )}

      {/* Peer Claim Badge */}
      {isClaimedByPeer && (
        <g transform={`translate(${x}, ${y - 20})`}>
          <rect
            x={0}
            y={0}
            width={Math.max(60, (peerClaimant?.length ?? 4) * 8 + 12)}
            height={18}
            rx={4}
            fill="#ef4444"
          />
          <text x={6} y={13} fill="#ffffff" fontSize={10} fontWeight={600}>
            🔒 {peerClaimant}
          </text>
        </g>
      )}

      {/* Anchor Handles (when in connector tool mode or selected) */}
      {(isConnectorMode || isSelected) && !readOnly &&
        anchors.map((anchor) => (
          <circle
            key={anchor.pos}
            cx={anchor.x}
            cy={anchor.y}
            r={5}
            fill="#3b82f6"
            stroke="#ffffff"
            strokeWidth={1.5}
            style={{ cursor: "crosshair" }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartConnectorFrom(shape.id, { x: anchor.x, y: anchor.y });
            }}
          />
        ))}

      {/* Resize handle (bottom-right corner) */}
      {isSelected && !readOnly && !isConnectorMode && onStartResize && (
        <rect
          x={x + width - 6}
          y={y + height - 6}
          width={12}
          height={12}
          rx={2}
          fill="#ffffff"
          stroke="#2563eb"
          strokeWidth={1.5}
          style={{ cursor: "nwse-resize" }}
          aria-label="Resize shape"
          onPointerDown={onStartResize}
        />
      )}
    </g>
  );
};
