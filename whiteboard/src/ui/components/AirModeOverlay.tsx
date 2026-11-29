import React, { useState } from "react";
import type { HandPose } from "../air/air-math.js";
import { useAirTracking } from "../air/useAirTracking.js";

export interface AirModeOverlayProps {
  readonly active: boolean;
  readonly onClose: () => void;
}

const POSE_STYLE: Readonly<Record<HandPose, { color: string; bg: string; shadow: string; label: string; badge: string }>> = {
  hover: {
    color: "#3b82f6",
    bg: "rgba(59, 130, 246, 0.12)",
    shadow: "0 0 12px rgba(59, 130, 246, 0.35)",
    label: "HOVER",
    badge: "rgba(15, 23, 42, 0.75)",
  },
  point: {
    color: "#2563eb",
    bg: "rgba(37, 99, 235, 0.18)",
    shadow: "0 0 14px rgba(37, 99, 235, 0.5)",
    label: "POINT ☝️",
    badge: "#1d4ed8",
  },
  click: {
    color: "#f59e0b",
    bg: "rgba(245, 158, 11, 0.35)",
    shadow: "0 0 20px rgba(245, 158, 11, 0.8), inset 0 0 8px rgba(245, 158, 11, 0.4)",
    label: "CLICK ✌️",
    badge: "#d97706",
  },
  pinch: {
    color: "#f43f5e",
    bg: "rgba(244, 63, 94, 0.32)",
    shadow: "0 0 18px rgba(244, 63, 94, 0.75), inset 0 0 8px rgba(244, 63, 94, 0.4)",
    label: "PRESS 🤏",
    badge: "#e11d48",
  },
  pan: {
    color: "#06b6d4",
    bg: "rgba(6, 182, 212, 0.22)",
    shadow: "0 0 16px rgba(6, 182, 212, 0.6)",
    label: "PAN 🖐️",
    badge: "#0891b2",
  },
  pause: {
    color: "#94a3b8",
    bg: "rgba(148, 163, 184, 0.15)",
    shadow: "0 0 10px rgba(148, 163, 184, 0.3)",
    label: "PAUSED ✊",
    badge: "#64748b",
  },
};

export const AirModeOverlay: React.FC<AirModeOverlayProps> = ({ active, onClose }) => {
  const { status, error, cursor, videoRef, canvasRef, stream } = useAirTracking(active);

  const [isMinimized, setIsMinimized] = useState(false);
  const [isGlassboard, setIsGlassboard] = useState(false);

  if (!active) return null;

  const isTracking = status === "tracking" && cursor.isHandDetected;
  const isPressed = cursor.isPressed;
  const isDwelling = cursor.dwellProgress > 0;
  const canDwell = cursor.pose === "hover" || cursor.pose === "point";
  const poseStyle = POSE_STYLE[cursor.pose];
  const cursorColor = isDwelling && canDwell ? "#f59e0b" : poseStyle.color;
  const cursorBg = poseStyle.bg;
  const cursorShadow = poseStyle.shadow;
  const labelText =
    isDwelling && canDwell ? `HOLD (${Math.round(cursor.dwellProgress * 100)}%)` : poseStyle.label;
  const labelBg = isDwelling && canDwell ? "#d97706" : poseStyle.badge;

  const ringRadius = 20;
  const ringCircumference = 2 * Math.PI * ringRadius;

  return (
    <>
      {/* 0. Holo-Board Glassboard Full-screen Mirrored Camera Background */}
      {isGlassboard && stream && (
        <video
          ref={(el) => {
            if (el && el.srcObject !== stream) {
              el.srcObject = stream;
              void el.play().catch(() => {});
            }
          }}
          autoPlay
          playsInline
          muted
          style={{
            position: "fixed",
            inset: 0,
            width: "100vw",
            height: "100vh",
            objectFit: "cover",
            transform: "scaleX(-1)",
            opacity: 0.22,
            pointerEvents: "none",
            zIndex: 0,
            filter: "contrast(1.15) brightness(0.95)",
          }}
        />
      )}

      {/* 1. Floating Air Cursor */}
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
              width: isPressed ? 28 : isDwelling ? 44 : 40,
              height: isPressed ? 28 : isDwelling ? 44 : 40,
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
              width: isPressed ? 10 : 8,
              height: isPressed ? 10 : 8,
              borderRadius: "50%",
              backgroundColor: cursorColor,
              boxShadow: "0 0 6px rgba(0, 0, 0, 0.3)",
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
                boxShadow: "0 2px 6px rgba(0, 0, 0, 0.25)",
                pointerEvents: "none",
                transition: "background-color 0.12s ease",
              }}
            >
              {labelText}
            </div>
          )}
        </div>
      )}

      {/* 2. Floating Picture-in-Picture (PIP) Camera Card */}
      <div
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          zIndex: 9998,
          backgroundColor: "#ffffff",
          borderRadius: 16,
          boxShadow: "0 10px 25px -5px rgba(0, 0, 0, 0.15), 0 8px 10px -6px rgba(0, 0, 0, 0.1)",
          border: "1px solid #e2e8f0",
          overflow: "hidden",
          width: isMinimized ? 220 : 270,
          transition: "width 0.2s ease, box-shadow 0.2s ease",
          userSelect: "none",
        }}
      >
        {/* Header */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "10px 14px",
            backgroundColor: "#f8fafc",
            borderBottom: "1px solid #f1f5f9",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 16 }}>🖐️</span>
            <span style={{ fontSize: 13, fontWeight: 700, color: "#1e293b" }}>Air Mode</span>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button
              type="button"
              title={isGlassboard ? "Disable Glassboard background" : "Enable Holo-Board Glassboard camera background"}
              onClick={() => setIsGlassboard((g) => !g)}
              style={{
                background: isGlassboard ? "#4f46e5" : "#f1f5f9",
                color: isGlassboard ? "#ffffff" : "#475569",
                border: "1px solid",
                borderColor: isGlassboard ? "#4338ca" : "#cbd5e1",
                cursor: "pointer",
                fontSize: 10.5,
                fontWeight: 600,
                padding: "2px 7px",
                borderRadius: 4,
                display: "flex",
                alignItems: "center",
                gap: 3,
                transition: "all 0.15s ease",
              }}
            >
              <span>🪞</span>
              <span>{isGlassboard ? "Glass ON" : "Glass"}</span>
            </button>
            <button
              type="button"
              title={isMinimized ? "Expand view" : "Minimize view"}
              onClick={() => setIsMinimized((m) => !m)}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#64748b",
                fontSize: 13,
                padding: "2px 6px",
                borderRadius: 4,
              }}
            >
              {isMinimized ? "▲" : "▼"}
            </button>
            <button
              type="button"
              title="Close Air Mode"
              onClick={onClose}
              style={{
                background: "none",
                border: "none",
                cursor: "pointer",
                color: "#94a3b8",
                fontSize: 16,
                lineHeight: 1,
                padding: "2px 4px",
                borderRadius: 4,
              }}
            >
              ✕
            </button>
          </div>
        </div>

        {/* Video & Skeleton View (height collapsed when minimized to keep camera active) */}
        <div
          style={{
            position: "relative",
            width: "100%",
            height: isMinimized ? 0 : 180,
            backgroundColor: "#0f172a",
            overflow: "hidden",
            transition: "height 0.2s ease",
          }}
        >
          {/* Active webcam video display & tracking source */}
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            width={640}
            height={480}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: "scaleX(-1)", // Mirror horizontal
              opacity: 0.88,
            }}
          />

          {/* Landmark Skeleton Canvas Overlay */}
          <canvas
            ref={canvasRef}
            width={270}
            height={180}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              height: "100%",
              transform: "scaleX(-1)", // Mirror to match video
              pointerEvents: "none",
            }}
          />

            {/* Live pose and pinch distance on the video, to see how well the pinch is read */}
            {isTracking && (
              <div
                style={{
                  position: "absolute",
                  bottom: 8,
                  left: 8,
                  right: 8,
                  backgroundColor: "rgba(15, 23, 42, 0.8)",
                  backdropFilter: "blur(4px)",
                  borderRadius: 6,
                  padding: "5px 10px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  color: "#e2e8f0",
                  fontSize: 10,
                  fontWeight: 600,
                }}
              >
                <span style={{ color: poseStyle.color, fontWeight: 700 }}>{poseStyle.label}</span>
                <span>
                  <span title="Thumb tip to index tip; a pinch starts below 0.24 and ends above 0.36">
                    Pinch {cursor.pinchDistance.toFixed(2)}
                  </span>
                  {" · "}
                  <span title="How far the middle finger is raised; a click needs it above 1.60, and below 1.30 to reset">
                    Middle {cursor.middleExtension.toFixed(2)}
                  </span>
                </span>
              </div>
            )}
          </div>

        {/* Gesture Cheat Sheet */}
        {!isMinimized && (
          <div
            style={{
              padding: "8px 12px",
              backgroundColor: "#f8fafc",
              borderTop: "1px solid #f1f5f9",
              borderBottom: "1px solid #f1f5f9",
              fontSize: 10.5,
              color: "#475569",
              display: "flex",
              flexDirection: "column",
              gap: 3,
            }}
          >
            <div><strong>☝️ Index up:</strong> Move the cursor</div>
            <div><strong>✌️ Raise the middle finger too:</strong> Click / select</div>
            <div><strong>🤏 Pinch and hold:</strong> Draw, drag, erase</div>
            <div><strong>🖐️ Open palm:</strong> Pan canvas</div>
            <div><strong>✊ Fist:</strong> Pause</div>
            <div><strong>Hold still on a button:</strong> Click it</div>
          </div>
        )}

        {/* Status Footer */}
        <div
          style={{
            padding: "8px 12px",
            fontSize: 11,
            display: "flex",
            alignItems: "center",
            gap: 6,
            color: "#475569",
            backgroundColor: "#ffffff",
          }}
        >
          {status === "loading_model" && (
            <>
              <span style={{ color: "#f59e0b" }}>⏳</span>
              <span>Loading MediaPipe AI model...</span>
            </>
          )}
          {status === "requesting_camera" && (
            <>
              <span style={{ color: "#3b82f6" }}>📷</span>
              <span>Starting webcam stream...</span>
            </>
          )}
          {status === "ready" && (
            <>
              <span style={{ color: "#f59e0b" }}>✋</span>
              <span>Bring your hand into camera view</span>
            </>
          )}
          {status === "tracking" && (
            <>
              <span style={{ color: "#10b981" }}>🟢</span>
              <span style={{ fontWeight: 600, color: "#15803d" }}>
                Hand tracking active
              </span>
            </>
          )}
          {status === "error" && (
            <>
              <span style={{ color: "#ef4444" }}>⚠️</span>
              <span style={{ color: "#b91c1c" }}>{error || "Tracking error"}</span>
            </>
          )}
        </div>
      </div>
    </>
  );
};
