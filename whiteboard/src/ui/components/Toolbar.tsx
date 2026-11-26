import React from "react";
import type { ToolMode } from "../types.js";

export interface ToolbarProps {
  readonly activeTool: ToolMode;
  readonly onSelectTool: (tool: ToolMode) => void;
  readonly zoom: number;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomReset: () => void;
  readonly actor: string;
  readonly connectionState: string;
  readonly isScrubberOpen: boolean;
  readonly onToggleScrubber: () => void;
  readonly onOpenSummary: () => void;
  readonly isAirModeOpen?: boolean;
  readonly onToggleAirMode?: () => void;
  /** False for viewers: only the select and hand tools are offered. */
  readonly canEdit: boolean;
}

/** Tools and their Excalidraw shortcuts (letter and number keys). */
export const TOOLS: ReadonlyArray<{ id: ToolMode; label: string; icon: string; keys: readonly string[]; edit: boolean }> = [
  { id: "hand", label: "Hand (H)", icon: "✋", keys: ["h"], edit: false },
  { id: "select", label: "Selection (V or 1)", icon: "↖", keys: ["v", "1"], edit: false },
  { id: "pen", label: "Sketchpen (P or 3)", icon: "✏️", keys: ["p", "3"], edit: true },
  { id: "eraser", label: "Eraser (E or 0)", icon: "🧹", keys: ["e", "0"], edit: true },
  { id: "rectangle", label: "Rectangle (R or 2)", icon: "▭", keys: ["r", "2"], edit: true },
  { id: "ellipse", label: "Ellipse (O or 4)", icon: "◯", keys: ["o", "4"], edit: true },
  { id: "connector", label: "Arrow (A or 5)", icon: "➔", keys: ["a", "5", "c"], edit: true },
  { id: "text", label: "Text (T or 8)", icon: "A", keys: ["t", "8"], edit: true },
];

const divider = <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />;

const plainButton: React.CSSProperties = {
  border: "none",
  background: "none",
  cursor: "pointer",
  padding: "4px 6px",
  color: "#64748b",
  fontSize: 14,
};

const pillButton = (active: boolean): React.CSSProperties => ({
  display: "flex",
  alignItems: "center",
  gap: 4,
  padding: "5px 8px",
  borderRadius: 6,
  border: active ? "1px solid #6965db" : "1px solid #cbd5e1",
  backgroundColor: active ? "#e0dfff" : "#f8fafc",
  color: "#334155",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
});

export const Toolbar: React.FC<ToolbarProps> = ({
  activeTool,
  onSelectTool,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  actor,
  connectionState,
  isScrubberOpen,
  onToggleScrubber,
  onOpenSummary,
  isAirModeOpen,
  onToggleAirMode,
  canEdit,
}) => (
  <div
    role="toolbar"
    aria-label="Tools"
    style={{
      position: "absolute",
      top: 16,
      left: "50%",
      transform: "translateX(-50%)",
      display: "flex",
      alignItems: "center",
      gap: 12,
      backgroundColor: "#ffffff",
      padding: "6px 14px",
      borderRadius: 12,
      boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05)",
      zIndex: 100,
      border: "1px solid #e2e8f0",
    }}
  >
    <div style={{ display: "flex", gap: 4 }}>
      {TOOLS.filter((t) => canEdit || !t.edit).map((t) => (
        <button
          key={t.id}
          title={t.label}
          aria-label={t.label}
          aria-pressed={activeTool === t.id}
          onClick={() => onSelectTool(t.id)}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            width: 36,
            height: 36,
            borderRadius: 8,
            border: "none",
            backgroundColor: activeTool === t.id ? "#e0dfff" : "transparent",
            color: activeTool === t.id ? "#4338ca" : "#334155",
            fontSize: t.id === "text" ? 16 : 18,
            fontWeight: t.id === "text" ? 700 : 400,
            cursor: "pointer",
          }}
        >
          {t.icon}
        </button>
      ))}
    </div>

    {!canEdit && (
      <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }} title="You joined with a viewer link">
        👁 View only
      </span>
    )}

    {divider}

    <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
      <button onClick={onZoomOut} style={plainButton} title="Zoom out (Ctrl -)" aria-label="Zoom out">
        −
      </button>
      <button
        onClick={onZoomReset}
        title="Reset zoom (Ctrl 0)"
        style={{ ...plainButton, fontSize: 12, color: "#475569", minWidth: 44, fontWeight: 600 }}
      >
        {Math.round(zoom * 100)}%
      </button>
      <button onClick={onZoomIn} style={plainButton} title="Zoom in (Ctrl +)" aria-label="Zoom in">
        +
      </button>
    </div>

    {divider}

    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
      {onToggleAirMode && (
        <button
          onClick={onToggleAirMode}
          title="Air Mode: Mid-air gesture tracking via webcam (Alt+A)"
          aria-pressed={Boolean(isAirModeOpen)}
          style={{
            ...pillButton(Boolean(isAirModeOpen)),
            backgroundColor: isAirModeOpen ? "#e0dfff" : "#f1f5f9",
            borderColor: isAirModeOpen ? "#6965db" : "#cbd5e1",
            color: isAirModeOpen ? "#4338ca" : "#1e293b",
          }}
        >
          🖐️ Air Mode
        </button>
      )}
      <button onClick={onOpenSummary} title="Export diagram outline and summary" style={pillButton(false)}>
        📋 Outline
      </button>
      <button onClick={onToggleScrubber} title="Time-travel history scrubber" style={pillButton(isScrubberOpen)}>
        ⏱ History
      </button>
    </div>

    {divider}

    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <span
        style={{
          width: 8,
          height: 8,
          borderRadius: "50%",
          backgroundColor: connectionState === "joined" ? "#10b981" : "#f59e0b",
        }}
        title={`Connection: ${connectionState}`}
      />
      <span style={{ fontSize: 13, color: "#334155", fontWeight: 500 }}>{actor}</span>
    </div>
  </div>
);
