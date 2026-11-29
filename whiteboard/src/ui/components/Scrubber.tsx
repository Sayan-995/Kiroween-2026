import React from "react";

export interface ScrubberProps {
  readonly headSeq: number;
  readonly viewingSeq: number | null;
  readonly onScrubTo: (seq: number) => void;
  readonly onViewLive: () => void;
  readonly onRestore: () => void;
  readonly onClose: () => void;
  /** Only the host may restore; others just browse history. */
  readonly canRestore: boolean;
  /** What happened at the step being shown, such as "Bob moved a rectangle · 3 min ago". */
  readonly stepLabel?: string | undefined;
}

export const Scrubber: React.FC<ScrubberProps> = ({
  headSeq,
  viewingSeq,
  onScrubTo,
  onViewLive,
  onRestore,
  onClose,
  canRestore,
  stepLabel,
}) => {
  const currentSeq = viewingSeq ?? headSeq;
  const isHistorical = viewingSeq !== null && viewingSeq < headSeq;

  return (
    <div
      style={{
        position: "absolute",
        bottom: 24,
        left: "50%",
        transform: "translateX(-50%)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 8,
        zIndex: 100,
      }}
    >
      {/* Historical Read-Only Notice & Restore Button */}
      {isHistorical && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 12,
            backgroundColor: "#fffbeb",
            border: "1px solid #fef3c7",
            padding: "6px 14px",
            borderRadius: 8,
            boxShadow: "0 2px 8px rgba(0,0,0,0.06)",
            fontSize: 13,
            color: "#92400e",
            fontWeight: 500,
          }}
        >
          <span>⏳ Viewing historical state at <strong>Seq {currentSeq}</strong> (Read Only)</span>
          {canRestore && (
            <button
              onClick={onRestore}
              style={{
                backgroundColor: "#10b981",
                color: "#ffffff",
                border: "none",
                padding: "4px 10px",
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12,
                cursor: "pointer",
              }}
            >
              ↺ Restore to This Point
            </button>
          )}
        </div>
      )}

      {/* Main Scrubber Control Bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 12,
          backgroundColor: "#ffffff",
          padding: "8px 16px",
          borderRadius: 12,
          boxShadow: "0 4px 16px rgba(0, 0, 0, 0.1), 0 1px 3px rgba(0, 0, 0, 0.05)",
          border: "1px solid #e2e8f0",
          minWidth: 420,
        }}
      >
        <span style={{ fontSize: 13, fontWeight: 600, color: "#334155" }}>
          ⏱ History
        </span>

        {/* Step Prev */}
        <button
          onClick={() => onScrubTo(Math.max(0, currentSeq - 1))}
          disabled={currentSeq <= 0}
          style={{
            border: "none",
            background: "none",
            cursor: currentSeq <= 0 ? "not-allowed" : "pointer",
            fontSize: 14,
            color: currentSeq <= 0 ? "#cbd5e1" : "#475569",
            padding: "2px 6px",
          }}
          title="Previous sequence"
        >
          ◀
        </button>

        {/* Range Slider */}
        <input
          type="range"
          min={0}
          max={headSeq || 1}
          value={currentSeq}
          onChange={(e) => onScrubTo(Number(e.target.value))}
          style={{
            flex: 1,
            cursor: "pointer",
            accentColor: "#3b82f6",
          }}
        />

        {/* Step Next */}
        <button
          onClick={() => onScrubTo(Math.min(headSeq, currentSeq + 1))}
          disabled={currentSeq >= headSeq}
          style={{
            border: "none",
            background: "none",
            cursor: currentSeq >= headSeq ? "not-allowed" : "pointer",
            fontSize: 14,
            color: currentSeq >= headSeq ? "#cbd5e1" : "#475569",
            padding: "2px 6px",
          }}
          title="Next sequence"
        >
          ▶
        </button>

        <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b", minWidth: 60, textAlign: "center" }}>
          {currentSeq} / {headSeq}
        </span>

        {/* Live Head Button */}
        <button
          onClick={onViewLive}
          style={{
            border: isHistorical ? "1px solid #3b82f6" : "1px solid #e2e8f0",
            backgroundColor: isHistorical ? "#eff6ff" : "#f8fafc",
            color: isHistorical ? "#2563eb" : "#94a3b8",
            fontSize: 12,
            fontWeight: 600,
            padding: "4px 8px",
            borderRadius: 6,
            cursor: "pointer",
          }}
        >
          ● Live
        </button>

        {/* Close */}
        <button
          onClick={onClose}
          style={{
            border: "none",
            background: "none",
            color: "#94a3b8",
            fontSize: 14,
            cursor: "pointer",
            padding: "2px 4px",
          }}
          title="Close history scrubber"
        >
          ✕
        </button>
      </div>
      {stepLabel && (
        <div
          aria-live="polite"
          style={{
            fontSize: 12,
            color: "#475569",
            backgroundColor: "#ffffff",
            border: "1px solid #e2e8f0",
            borderRadius: 8,
            padding: "3px 10px",
            boxShadow: "0 2px 8px rgba(0, 0, 0, 0.06)",
          }}
        >
          Step {viewingSeq ?? headSeq}: {stepLabel}
        </div>
      )}
    </div>
  );
};
