import React, { useState } from "react";
import type { ToolMode } from "../types.js";
import { PALETTE } from "../types.js";

export interface ToolbarProps {
  readonly activeTool: ToolMode;
  readonly onSelectTool: (tool: ToolMode) => void;
  readonly activeColor: string;
  readonly onSelectColor: (color: string) => void;
  readonly selectedShapeId: string | null;
  readonly onDeleteSelected: () => void;
  readonly zoom: number;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onZoomReset: () => void;
  readonly actor: string;
  readonly connectionState: string;
  readonly isScrubberOpen: boolean;
  readonly onToggleScrubber: () => void;
  readonly onOpenSummary: () => void;
  /** False for viewers: drawing tools, colours and delete are hidden. */
  readonly canEdit: boolean;
  /** Host only: invite links to copy and share. */
  readonly shareLinks?: { readonly editor: string; readonly viewer: string } | undefined;
}

const shareButtonStyle: React.CSSProperties = {
  padding: "5px 8px",
  borderRadius: 6,
  border: "1px solid #bbf7d0",
  backgroundColor: "#f0fdf4",
  color: "#166534",
  fontSize: 12,
  fontWeight: 600,
  cursor: "pointer",
};

export const Toolbar: React.FC<ToolbarProps> = ({
  activeTool,
  onSelectTool,
  activeColor,
  onSelectColor,
  selectedShapeId,
  onDeleteSelected,
  zoom,
  onZoomIn,
  onZoomOut,
  onZoomReset,
  actor,
  connectionState,
  isScrubberOpen,
  onToggleScrubber,
  onOpenSummary,
  canEdit,
  shareLinks,
}) => {
  const [copied, setCopied] = useState<"editor" | "viewer" | null>(null);
  const copyLink = async (kind: "editor" | "viewer", url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(kind);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      // Clipboard can be blocked; let the host copy the link by hand.
      window.prompt(`Copy this ${kind} link`, url);
    }
  };

  const tools: Array<{ id: ToolMode; label: string; icon: string }> = [
    { id: "select", label: "Select (V)", icon: "↖" },
    { id: "rectangle", label: "Rectangle (R)", icon: "▭" },
    { id: "ellipse", label: "Ellipse (O)", icon: "⬭" },
    { id: "sticky_note", label: "Sticky Note (S)", icon: "📝" },
    { id: "connector", label: "Connector (C)", icon: "➔" },
  ];

  return (
    <div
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
      {canEdit && (
        <>
          {/* Tool buttons */}
          <div style={{ display: "flex", gap: 4 }}>
            {tools.map((t) => (
              <button
                key={t.id}
                title={t.label}
                onClick={() => onSelectTool(t.id)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: 38,
                  height: 38,
                  borderRadius: 8,
                  border: activeTool === t.id ? "2px solid #3b82f6" : "1px solid transparent",
                  backgroundColor: activeTool === t.id ? "#eff6ff" : "transparent",
                  color: activeTool === t.id ? "#1d4ed8" : "#334155",
                  fontSize: 18,
                  cursor: "pointer",
                  transition: "all 0.15s ease",
                }}
              >
                {t.icon}
              </button>
            ))}
          </div>

          <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />

          {/* Color Palette */}
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            {PALETTE.slice(0, 6).map((c) => (
              <button
                key={c}
                onClick={() => onSelectColor(c)}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: "50%",
                  backgroundColor: c,
                  border: activeColor === c ? "2px solid #0f172a" : "2px solid #ffffff",
                  boxShadow: activeColor === c ? "0 0 0 1px #94a3b8" : "none",
                  cursor: "pointer",
                  padding: 0,
                }}
                title={c}
              />
            ))}
          </div>

          {selectedShapeId && (
            <>
              <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />
              <button
                onClick={onDeleteSelected}
                title="Delete selected shape (Del/Backspace)"
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 4,
                  padding: "6px 10px",
                  borderRadius: 6,
                  border: "1px solid #fecaca",
                  backgroundColor: "#fef2f2",
                  color: "#b91c1c",
                  fontSize: 13,
                  cursor: "pointer",
                  fontWeight: 500,
                }}
              >
                🗑 Delete
              </button>
            </>
          )}
        </>
      )}

      {!canEdit && (
        <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }} title="You joined with a viewer link">
          👁 View only
        </span>
      )}

      <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />

      {/* Zoom controls */}
      <div style={{ display: "flex", gap: 2, alignItems: "center" }}>
        <button
          onClick={onZoomOut}
          style={{
            border: "none",
            background: "none",
            cursor: "pointer",
            padding: "4px 6px",
            color: "#64748b",
            fontSize: 14,
          }}
        >
          -
        </button>
        <span
          onClick={onZoomReset}
          title="Reset zoom"
          style={{
            fontSize: 12,
            color: "#475569",
            minWidth: 40,
            textAlign: "center",
            cursor: "pointer",
            fontWeight: 600,
          }}
        >
          {Math.round(zoom * 100)}%
        </span>
        <button
          onClick={onZoomIn}
          style={{
            border: "none",
            background: "none",
            cursor: "pointer",
            padding: "4px 6px",
            color: "#64748b",
            fontSize: 14,
          }}
        >
          +
        </button>
      </div>

      <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />

      {/* Summary and History Buttons */}
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <button
          onClick={onOpenSummary}
          title="Export Diagram Outline & Summary"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "5px 8px",
            borderRadius: 6,
            border: "1px solid #cbd5e1",
            backgroundColor: "#f8fafc",
            color: "#334155",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          📋 Outline
        </button>
        <button
          onClick={onToggleScrubber}
          title="Time-travel history scrubber"
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "5px 8px",
            borderRadius: 6,
            border: isScrubberOpen ? "1px solid #3b82f6" : "1px solid #cbd5e1",
            backgroundColor: isScrubberOpen ? "#eff6ff" : "#f8fafc",
            color: isScrubberOpen ? "#1d4ed8" : "#334155",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          ⏱ History
        </button>
      </div>

      <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />

      {shareLinks && (
        <>
          <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <button
              onClick={() => void copyLink("editor", shareLinks.editor)}
              title="Copy a link that lets people edit this canvas"
              style={shareButtonStyle}
            >
              {copied === "editor" ? "✓ Copied" : "🔗 Copy editor link"}
            </button>
            <button
              onClick={() => void copyLink("viewer", shareLinks.viewer)}
              title="Copy a link that lets people only watch this canvas"
              style={shareButtonStyle}
            >
              {copied === "viewer" ? "✓ Copied" : "🔗 Copy viewer link"}
            </button>
          </div>
          <div style={{ width: 1, height: 24, backgroundColor: "#e2e8f0" }} />
        </>
      )}

      {/* User & Connection Indicator */}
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
        <span style={{ fontSize: 13, color: "#334155", fontWeight: 500 }}>
          {actor}
        </span>
      </div>
    </div>
  );
};
