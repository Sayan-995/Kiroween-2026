import React, { useState } from "react";
import type { WhiteboardState } from "../../domain/types.js";
import { generateDiagramOutline } from "../../domain/summary.js";

export interface SummaryModalProps {
  readonly state: WhiteboardState;
  readonly onClose: () => void;
}

export const SummaryModal: React.FC<SummaryModalProps> = ({ state, onClose }) => {
  const [copied, setCopied] = useState(false);
  const outline = generateDiagramOutline(state);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(outline);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback
    }
  };

  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100vw",
        height: "100vh",
        backgroundColor: "rgba(15, 23, 42, 0.45)",
        backdropFilter: "blur(2px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 200,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 580,
          maxHeight: "80vh",
          backgroundColor: "#ffffff",
          borderRadius: 14,
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)",
          display: "flex",
          flexDirection: "column",
          overflow: "hidden",
          border: "1px solid #e2e8f0",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "16px 20px",
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 18 }}>📋</span>
            <h3 style={{ margin: 0, fontSize: 16, color: "#1e293b", fontWeight: 600 }}>
              Diagram Outline & Summary
            </h3>
          </div>
          <button
            onClick={onClose}
            style={{
              border: "none",
              background: "none",
              fontSize: 16,
              color: "#94a3b8",
              cursor: "pointer",
            }}
          >
            ✕
          </button>
        </div>

        {/* Modal Content */}
        <div
          style={{
            padding: "16px 20px",
            overflowY: "auto",
            flex: 1,
          }}
        >
          <pre
            style={{
              fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
              fontSize: 13,
              lineHeight: 1.6,
              backgroundColor: "#f8fafc",
              padding: 14,
              borderRadius: 8,
              border: "1px solid #e2e8f0",
              color: "#334155",
              whiteSpace: "pre-wrap",
              margin: 0,
            }}
          >
            {outline}
          </pre>
        </div>

        {/* Modal Footer */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 10,
            padding: "12px 20px",
            borderTop: "1px solid #f1f5f9",
            backgroundColor: "#fafafa",
          }}
        >
          <button
            onClick={handleCopy}
            style={{
              backgroundColor: copied ? "#10b981" : "#3b82f6",
              color: "#ffffff",
              border: "none",
              padding: "7px 14px",
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
              transition: "background-color 0.2s ease",
            }}
          >
            {copied ? "✓ Copied to Clipboard!" : "📋 Copy Outline"}
          </button>
          <button
            onClick={onClose}
            style={{
              backgroundColor: "#ffffff",
              color: "#475569",
              border: "1px solid #cbd5e1",
              padding: "7px 14px",
              borderRadius: 6,
              fontSize: 13,
              fontWeight: 500,
              cursor: "pointer",
            }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
