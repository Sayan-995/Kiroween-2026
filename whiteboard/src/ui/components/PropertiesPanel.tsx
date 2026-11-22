import React, { useEffect, useState } from "react";
import type { StrokeStyle } from "../../domain/types.js";
import { BACKGROUND_COLORS, STROKE_COLORS, STROKE_WIDTHS, type DrawStyle } from "../types.js";

export interface PropertiesPanelProps {
  /** Style shown: the first selected shape's, or the style the next shape will be drawn with. */
  readonly style: DrawStyle;
  /** Which sections apply: text has no fill or line options; connectors have lines but no fill. */
  readonly show: { readonly background: boolean; readonly lines: boolean };
  readonly onChange: (change: Partial<DrawStyle>) => void;
  /** Present when shapes are selected. */
  readonly actions?: { readonly onDuplicate: () => void; readonly onDelete: () => void } | undefined;
}

const sectionTitle: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: "#64748b", margin: "10px 0 6px" };
const row: React.CSSProperties = { display: "flex", gap: 6, flexWrap: "wrap" };

const optionStyle = (active: boolean): React.CSSProperties => ({
  minWidth: 30,
  height: 30,
  borderRadius: 6,
  border: active ? "2px solid #6965db" : "1px solid #e2e8f0",
  backgroundColor: active ? "#e0dfff" : "#f8fafc",
  cursor: "pointer",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "0 6px",
  fontSize: 12,
  color: "#1e293b",
});

const Swatch: React.FC<{ readonly color: string; readonly active: boolean; readonly label: string; readonly onClick: () => void }> = ({
  color,
  active,
  label,
  onClick,
}) => (
  <button
    type="button"
    title={label}
    aria-label={label}
    aria-pressed={active}
    onClick={onClick}
    style={{
      width: 26,
      height: 26,
      borderRadius: 6,
      padding: 0,
      cursor: "pointer",
      border: active ? "2px solid #6965db" : "1px solid #cbd5e1",
      outline: active ? "2px solid #e0dfff" : "none",
      // Checkerboard shows "transparent".
      background:
        color === "transparent"
          ? "repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 50% / 10px 10px"
          : color,
    }}
  />
);

const STROKE_STYLES: Array<{ id: StrokeStyle; label: string; dash?: string }> = [
  { id: "solid", label: "Solid" },
  { id: "dashed", label: "Dashed", dash: "6 4" },
  { id: "dotted", label: "Dotted", dash: "1.5 4" },
];

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({ style, show, onChange, actions }) => {
  // The slider previews locally and commits once on release, so dragging it writes one log entry, not dozens.
  const [opacity, setOpacity] = useState(style.opacity);
  useEffect(() => setOpacity(style.opacity), [style.opacity]);
  const commitOpacity = () => {
    if (opacity !== style.opacity) onChange({ opacity });
  };

  return (
    <aside
      aria-label="Shape properties"
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        top: 80,
        left: 16,
        width: 196,
        padding: "4px 12px 12px",
        backgroundColor: "#ffffff",
        borderRadius: 10,
        border: "1px solid #e2e8f0",
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
        zIndex: 100,
      }}
    >
      <div style={sectionTitle}>Stroke</div>
      <div style={row}>
        {STROKE_COLORS.map((c) => (
          <Swatch key={c} color={c} label={`Stroke ${c}`} active={style.strokeColor === c} onClick={() => onChange({ strokeColor: c })} />
        ))}
      </div>

      {show.background && (
        <>
          <div style={sectionTitle}>Background</div>
          <div style={row}>
            {BACKGROUND_COLORS.map((c) => (
              <Swatch key={c} color={c} label={`Background ${c}`} active={style.color === c} onClick={() => onChange({ color: c })} />
            ))}
          </div>
        </>
      )}

      {show.lines && (
        <>
          <div style={sectionTitle}>Stroke width</div>
          <div style={row}>
            {STROKE_WIDTHS.map((w) => (
              <button
                key={w}
                type="button"
                title={`Stroke width ${w}`}
                aria-label={`Stroke width ${w}`}
                aria-pressed={style.strokeWidth === w}
                style={optionStyle(style.strokeWidth === w)}
                onClick={() => onChange({ strokeWidth: w })}
              >
                <svg width={18} height={18} aria-hidden="true">
                  <line x1={2} y1={9} x2={16} y2={9} stroke="#1e293b" strokeWidth={w} strokeLinecap="round" />
                </svg>
              </button>
            ))}
          </div>

          <div style={sectionTitle}>Stroke style</div>
          <div style={row}>
            {STROKE_STYLES.map((s) => (
              <button
                key={s.id}
                type="button"
                title={s.label}
                aria-label={`Stroke style ${s.label}`}
                aria-pressed={style.strokeStyle === s.id}
                style={optionStyle(style.strokeStyle === s.id)}
                onClick={() => onChange({ strokeStyle: s.id })}
              >
                <svg width={18} height={18} aria-hidden="true">
                  <line x1={2} y1={9} x2={16} y2={9} stroke="#1e293b" strokeWidth={2} strokeDasharray={s.dash} strokeLinecap="round" />
                </svg>
              </button>
            ))}
          </div>
        </>
      )}

      <div style={sectionTitle}>
        <label htmlFor="wb-opacity">Opacity</label>
      </div>
      <input
        id="wb-opacity"
        type="range"
        min={0}
        max={100}
        step={10}
        value={opacity}
        onChange={(e) => setOpacity(Number(e.target.value))}
        onPointerUp={commitOpacity}
        onKeyUp={commitOpacity}
        onBlur={commitOpacity}
        style={{ width: "100%", accentColor: "#6965db" }}
      />

      {actions && (
        <>
          <div style={sectionTitle}>Actions</div>
          <div style={row}>
            <button type="button" title="Duplicate (Ctrl+D)" style={optionStyle(false)} onClick={actions.onDuplicate}>
              ⧉ Duplicate
            </button>
            <button type="button" title="Delete (Delete)" style={optionStyle(false)} onClick={actions.onDelete}>
              🗑 Delete
            </button>
          </div>
        </>
      )}
    </aside>
  );
};
