import React, { useState } from "react";
import { useAirTracking } from "../air/useAirTracking.js";

export interface AirModeOverlayProps {
  readonly active: boolean;
  readonly onClose: () => void;
  readonly onCycleColor?: (() => void) | undefined;
  readonly onClearCanvas?: (() => void) | undefined;
  readonly currentColor?: string | undefined;
  readonly activeTool?: string | undefined;
  readonly onSelectTool?: ((tool: "pen" | "eraser") => void) | undefined;
}

export const AirModeOverlay: React.FC<AirModeOverlayProps> = ({
  active,
  onClose,
  onCycleColor,
  onClearCanvas,
  currentColor = "#3b82f6",
  activeTool = "pen",
  onSelectTool,
}) => {
  const {
    status,
    error,
    cursor,
    videoRef,
    canvasRef,
  } = useAirTracking(active, { onCycleColor, onClearCanvas });

  const [showSkeleton, setShowSkeleton] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  if (!active) return null;

  const isTracking = status === "tracking" && cursor.isHandDetected;
  const isPointing = cursor.isPointing;
  const isPinched = cursor.isPinched;
  const isDragging = cursor.isDragging;
  const isOpenPalm = cursor.isOpenPalm;
  const isThumbsUp = cursor.isThumbsUp;
  const isFist = cursor.isFist;
  const isRockSign = cursor.isRockSign;
  const isDwelling = cursor.dwellProgress > 0;

  // Visual gesture color & label for cursor
  let cursorColor = "#3b82f6";
  let cursorBg = "rgba(59, 130, 246, 0.15)";
  let cursorShadow = "0 0 12px rgba(59, 130, 246, 0.4)";
  let labelText = "HOVER";
  let labelBg = "rgba(15, 23, 42, 0.85)";

  if (isPointing) {
    cursorColor = "#f59e0b";
    cursorBg = "rgba(245, 158, 11, 0.35)";
    cursorShadow = "0 0 20px rgba(245, 158, 11, 0.85), inset 0 0 8px rgba(245, 158, 11, 0.5)";
    labelText = "POINT / DRAW ✏️";
    labelBg = "#d97706";
  } else if (isRockSign) {
    cursorColor = "#ef4444";
    cursorBg = "rgba(239, 68, 68, 0.35)";
    cursorShadow = "0 0 18px rgba(239, 68, 68, 0.8)";
    labelText = "CLEAR 🤘";
    labelBg = "#dc2626";
  } else if (isPinched) {
    cursorColor = "#f43f5e";
    cursorBg = "rgba(244, 63, 94, 0.35)";
    cursorShadow = "0 0 18px rgba(244, 63, 94, 0.8), inset 0 0 8px rgba(244, 63, 94, 0.45)";
    labelText = "PINCH / DRAW";
    labelBg = "#e11d48";
  } else if (isDragging) {
    cursorColor = "#8b5cf6";
    cursorBg = "rgba(139, 92, 246, 0.3)";
    cursorShadow = "0 0 18px rgba(139, 92, 246, 0.75)";
    labelText = "DRAG";
    labelBg = "#7c3aed";
  } else if (isOpenPalm) {
    cursorColor = "#06b6d4";
    cursorBg = "rgba(6, 182, 212, 0.25)";
    cursorShadow = "0 0 16px rgba(6, 182, 212, 0.7)";
    labelText = "PAN CANVAS 🖐️";
    labelBg = "#0891b2";
  } else if (isThumbsUp) {
    cursorColor = "#10b981";
    cursorBg = "rgba(16, 185, 129, 0.28)";
    cursorShadow = "0 0 16px rgba(16, 185, 129, 0.65)";
    labelText = "UNDO 👍";
    labelBg = "#059669";
  } else if (isFist) {
    cursorColor = "#f59e0b";
    cursorBg = "rgba(245, 158, 11, 0.28)";
    cursorShadow = "0 0 14px rgba(245, 158, 11, 0.65)";
    labelText = "CYCLE COLOR ✊";
    labelBg = "#d97706";
  } else if (isDwelling) {
    cursorColor = "#f59e0b";
    cursorBg = "rgba(245, 158, 11, 0.2)";
    cursorShadow = "0 0 14px rgba(245, 158, 11, 0.55)";
    labelText = `HOLD (${Math.round(cursor.dwellProgress * 100)}%)`;
    labelBg = "#d97706";
  }

  const ringRadius = 20;
  const ringCircumference = 2 * Math.PI * ringRadius;

  return (
    <>
      {/* 1. Full-Screen Mirrored Camera Feed Background (Holo-Board Style) */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        style={{
          position: "fixed",
          inset: 0,
          width: "100vw",
          height: "100vh",
          objectFit: "cover",
          transform: "scaleX(-1)", // Horizontal mirror for natural reflection
          zIndex: 0,
          pointerEvents: "none",
          backgroundColor: "#0f172a",
          filter: "contrast(1.08) brightness(0.96)",
        }}
      />

      {/* 2. Optional Full-Screen Hand Skeleton Canvas Overlay */}
      {showSkeleton && (
        <canvas
          ref={canvasRef}
          style={{
            position: "fixed",
            inset: 0,
            width: "100vw",
            height: "100vh",
            transform: "scaleX(-1)",
            zIndex: 2,
            pointerEvents: "none",
          }}
        />
      )}

      {/* 3. Floating Air Cursor & Drawing Indicator */}
      {status !== "error" && (
        <div
          id="air-cursor"
          style={{
            position: "fixed",
            left: `${cursor.x}px`,
            top: `${cursor.y}px`,
            transform: "translate(-50%, -50%)",
            pointerEvents: "none",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            opacity: isTracking ? 1 : 0.45,
          }}
        >
          {/* Radial Dwell Progress Ring (when hovering over a button) */}
          {cursor.dwellProgress > 0 && (
            <svg
              style={{
                position: "absolute",
                width: 52,
                height: 52,
                transform: "rotate(-90deg)",
                pointerEvents: "none",
              }}
            >
              <circle
                cx={26}
                cy={26}
                r={ringRadius}
                fill="none"
                stroke="rgba(245, 158, 11, 0.25)"
                strokeWidth={3.5}
              />
              <circle
                cx={26}
                cy={26}
                r={ringRadius}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={3.5}
                strokeDasharray={ringCircumference}
                strokeDashoffset={ringCircumference * (1 - cursor.dwellProgress)}
                strokeLinecap="round"
                style={{ transition: "stroke-dashoffset 0.05s linear" }}
              />
            </svg>
          )}

          {/* Outer Pulsing Ring */}
          <div
            style={{
              position: "absolute",
              width: isDragging ? 28 : isDwelling ? 44 : 40,
              height: isDragging ? 28 : isDwelling ? 44 : 40,
              borderRadius: "50%",
              border: `2.5px solid ${cursorColor}`,
              backgroundColor: cursorBg,
              boxShadow: cursorShadow,
              pointerEvents: "none",
              transition: "all 0.12s cubic-bezier(0.16, 1, 0.3, 1)",
            }}
          />

          {/* Center Point */}
          <div
            style={{
              width: isPinched || isDragging ? 10 : 8,
              height: isPinched || isDragging ? 10 : 8,
              borderRadius: "50%",
              backgroundColor: isPinched ? "#f43f5e" : isDragging ? "#8b5cf6" : cursorColor,
              boxShadow: "0 0 8px rgba(0, 0, 0, 0.4)",
              pointerEvents: "none",
              transition: "background-color 0.12s ease",
            }}
          />

          {/* Gesture State Badge */}
          {isTracking && (
            <div
              style={{
                position: "absolute",
                top: 28,
                padding: "2px 8px",
                borderRadius: 12,
                backgroundColor: labelBg,
                color: "#ffffff",
                fontSize: 10,
                fontWeight: 700,
                letterSpacing: 0.5,
                whiteSpace: "nowrap",
                boxShadow: "0 2px 6px rgba(0, 0, 0, 0.35)",
                pointerEvents: "none",
                transition: "background-color 0.12s ease",
              }}
            >
              {labelText}
            </div>
          )}
        </div>
      )}

      {/* 4. Camera Startup / Status Banner */}
      {status !== "tracking" && (
        <div
          style={{
            position: "fixed",
            top: 76,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9998,
            backgroundColor: "rgba(15, 23, 42, 0.88)",
            backdropFilter: "blur(10px)",
            border: "1px solid rgba(255, 255, 255, 0.18)",
            borderRadius: 30,
            padding: "8px 20px",
            display: "flex",
            alignItems: "center",
            gap: 10,
            color: "#f8fafc",
            fontSize: 12.5,
            fontWeight: 500,
            boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
          }}
        >
          {status === "loading_model" && (
            <>
              <span>⏳</span>
              <span>Loading AI Vision Engine...</span>
            </>
          )}
          {status === "requesting_camera" && (
            <>
              <span>📷</span>
              <span>Starting Full-Screen Webcam Feed...</span>
            </>
          )}
          {status === "ready" && (
            <>
              <span>✋</span>
              <span>Bring your hand into view to start drawing</span>
            </>
          )}
          {status === "error" && (
            <>
              <span style={{ color: "#ef4444" }}>⚠️</span>
              <span style={{ color: "#fca5a5" }}>{error || "Hand tracking error"}</span>
            </>
          )}
        </div>
      )}

      {/* 5. Floating Holo-Board HUD Controls (Bottom-Center Glass Pill) */}
      <div
        style={{
          position: "fixed",
          bottom: 24,
          left: "50%",
          transform: "translateX(-50%)",
          zIndex: 9998,
          backgroundColor: "rgba(15, 23, 42, 0.85)",
          backdropFilter: "blur(12px)",
          border: "1px solid rgba(255, 255, 255, 0.16)",
          borderRadius: 36,
          padding: "6px 14px",
          display: "flex",
          alignItems: "center",
          gap: 10,
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.45)",
          userSelect: "none",
          color: "#f8fafc",
        }}
      >
        {/* Live Status */}
        <div style={{ display: "flex", alignItems: "center", gap: 6, paddingRight: 4 }}>
          <span style={{ fontSize: 15 }}>🖐️</span>
          <span style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: 0.3 }}>Holo-Board</span>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              backgroundColor: isTracking ? "#10b981" : "#f59e0b",
              boxShadow: isTracking ? "0 0 8px #10b981" : "none",
            }}
            title={isTracking ? "Hand tracking active" : "Searching for hand"}
          />
        </div>

        <div style={{ width: 1, height: 22, backgroundColor: "rgba(255, 255, 255, 0.18)" }} />

        {/* Current Gesture Badge */}
        <div
          style={{
            backgroundColor: isTracking ? labelBg : "rgba(255, 255, 255, 0.08)",
            color: "#ffffff",
            padding: "4px 10px",
            borderRadius: 20,
            fontSize: 11,
            fontWeight: 700,
            minWidth: 105,
            textAlign: "center",
            transition: "background-color 0.15s ease",
          }}
        >
          {isTracking ? labelText : "LOOKING..."}
        </div>

        {/* Ink Color Indicator & Cycle Button */}
        {onCycleColor && (
          <button
            type="button"
            onClick={onCycleColor}
            title="Current ink color (Fist gesture ✊ to cycle)"
            style={{
              display: "flex",
              alignItems: "center",
              gap: 5,
              background: "rgba(255, 255, 255, 0.1)",
              border: "1px solid rgba(255, 255, 255, 0.2)",
              color: "#f8fafc",
              padding: "4px 9px",
              borderRadius: 16,
              cursor: "pointer",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            <span
              style={{
                width: 12,
                height: 12,
                borderRadius: "50%",
                backgroundColor: currentColor,
                boxShadow: `0 0 6px ${currentColor}`,
                border: "1px solid rgba(255, 255, 255, 0.6)",
              }}
            />
            <span>Ink ✊</span>
          </button>
        )}

        {/* Tool Selector: Pen vs Eraser */}
        {onSelectTool && (
          <div style={{ display: "flex", gap: 3, background: "rgba(255, 255, 255, 0.08)", padding: 2, borderRadius: 16 }}>
            <button
              type="button"
              onClick={() => onSelectTool("pen")}
              title="Sketchpen (P)"
              style={{
                background: activeTool === "pen" ? "rgba(255, 255, 255, 0.22)" : "transparent",
                border: "none",
                color: "#ffffff",
                padding: "3px 8px",
                borderRadius: 14,
                cursor: "pointer",
                fontSize: 11,
                fontWeight: activeTool === "pen" ? 700 : 500,
              }}
            >
              ✏️ Pen
            </button>
            <button
              type="button"
              onClick={() => onSelectTool("eraser")}
              title="Eraser (E)"
              style={{
                background: activeTool === "eraser" ? "rgba(239, 68, 68, 0.4)" : "transparent",
                border: "none",
                color: "#ffffff",
                padding: "3px 8px",
                borderRadius: 14,
                cursor: "pointer",
                fontSize: 11,
                fontWeight: activeTool === "eraser" ? 700 : 500,
              }}
            >
              🧹 Eraser
            </button>
          </div>
        )}

        {/* Clear Action Button */}
        {onClearCanvas && (
          <button
            type="button"
            onClick={onClearCanvas}
            title="Clear canvas / delete drawing (Rock sign 🤘)"
            style={{
              background: "rgba(239, 68, 68, 0.2)",
              border: "1px solid rgba(239, 68, 68, 0.4)",
              color: "#fca5a5",
              padding: "4px 8px",
              borderRadius: 16,
              cursor: "pointer",
              fontSize: 11,
              fontWeight: 600,
            }}
          >
            🤘 Clear
          </button>
        )}

        {/* Skeleton Toggle */}
        <button
          type="button"
          onClick={() => setShowSkeleton((s) => !s)}
          title="Toggle hand skeleton overlay"
          style={{
            background: showSkeleton ? "rgba(99, 102, 241, 0.4)" : "rgba(255, 255, 255, 0.08)",
            border: "1px solid",
            borderColor: showSkeleton ? "#818cf8" : "rgba(255, 255, 255, 0.16)",
            color: showSkeleton ? "#c7d2fe" : "#94a3b8",
            padding: "4px 8px",
            borderRadius: 16,
            cursor: "pointer",
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          🦴 Skeleton
        </button>

        {/* Help Toggle */}
        <button
          type="button"
          onClick={() => setShowHelp((h) => !h)}
          title="Toggle gesture guide"
          style={{
            background: showHelp ? "rgba(245, 158, 11, 0.3)" : "rgba(255, 255, 255, 0.08)",
            border: "1px solid",
            borderColor: showHelp ? "#fbbf24" : "rgba(255, 255, 255, 0.16)",
            color: showHelp ? "#fde68a" : "#94a3b8",
            padding: "4px 8px",
            borderRadius: 16,
            cursor: "pointer",
            fontSize: 11,
            fontWeight: 600,
          }}
        >
          ❓ Guide
        </button>

        <div style={{ width: 1, height: 22, backgroundColor: "rgba(255, 255, 255, 0.18)" }} />

        {/* Close / Exit Button */}
        <button
          type="button"
          onClick={onClose}
          title="Exit Holo-Board Air Mode (Alt+A)"
          style={{
            background: "rgba(239, 68, 68, 0.25)",
            border: "1px solid rgba(239, 68, 68, 0.45)",
            color: "#ffffff",
            padding: "4px 10px",
            borderRadius: 16,
            cursor: "pointer",
            fontSize: 11,
            fontWeight: 700,
            display: "flex",
            alignItems: "center",
            gap: 4,
          }}
        >
          ✕ Exit
        </button>
      </div>

      {/* 6. Gesture Cheat Sheet Card (Floating above HUD when toggled) */}
      {showHelp && (
        <div
          style={{
            position: "fixed",
            bottom: 78,
            left: "50%",
            transform: "translateX(-50%)",
            zIndex: 9998,
            backgroundColor: "rgba(15, 23, 42, 0.92)",
            backdropFilter: "blur(14px)",
            border: "1px solid rgba(255, 255, 255, 0.2)",
            borderRadius: 18,
            padding: "14px 18px",
            boxShadow: "0 16px 40px rgba(0, 0, 0, 0.5)",
            fontSize: 11.5,
            color: "#e2e8f0",
            display: "flex",
            flexDirection: "column",
            gap: 6,
            minWidth: 290,
          }}
        >
          <div style={{ fontWeight: 700, color: "#f8fafc", fontSize: 13, borderBottom: "1px solid rgba(255, 255, 255, 0.15)", paddingBottom: 6, marginBottom: 2 }}>
            🖐️ Holo-Board Gesture Controls
          </div>
          <div><strong style={{ color: "#fbbf24" }}>☝️ Point (Index alone):</strong> Draw ink / write in mid-air</div>
          <div><strong style={{ color: "#38bdf8" }}>🖐️ Open Hand:</strong> Stop drawing / Pan canvas</div>
          <div><strong style={{ color: "#f59e0b" }}>✊ Fist (Hold ~400ms):</strong> Cycle ink color through palette</div>
          <div><strong style={{ color: "#f87171" }}>🤘 Rock Sign:</strong> Clear canvas / delete drawings</div>
          <div><strong style={{ color: "#34d399" }}>👍 Thumbs Up:</strong> Undo (`Ctrl+Z`)</div>
          <div><strong style={{ color: "#c084fc" }}>✌️ 2-Fingers / Pinch:</strong> Drag objects / Tap buttons</div>
        </div>
      )}
    </>
  );
};
