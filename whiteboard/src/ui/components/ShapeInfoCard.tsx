import React, { useState } from "react";
import type { Seq } from "@syncengine/contracts";
import type { BoardHistory, BoardStep } from "../../client/board-history.js";
import { changeName } from "../../client/board-history.js";
import type { Shape, ShapeKind } from "../../domain/types.js";
import { colorFor } from "../types.js";

export interface ShapeInfoCardProps {
  readonly shape: Shape;
  readonly history: BoardHistory;
  /** Step being viewed in the history bar; absent for the live board. */
  readonly at?: Seq | undefined;
  /** Wall-clock milliseconds, for "2 min ago". */
  readonly now: number;
}

const KIND_TITLES: Readonly<Record<ShapeKind, string>> = {
  rectangle: "Rectangle",
  ellipse: "Ellipse",
  sticky_note: "Sticky note",
  text: "Text",
  freedraw: "Drawing",
  connector: "Arrow",
};

/** "just now", "3 min ago", "2 h ago" or "4 d ago" for a server time in milliseconds. */
export function timeAgo(time: number, now: number): string {
  const s = Math.max(0, Math.floor((now - time) / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

const Person: React.FC<{ readonly actor: string }> = ({ actor }) => (
  <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 600, color: "#1e293b" }}>
    <span aria-hidden="true" style={{ width: 8, height: 8, borderRadius: "50%", backgroundColor: colorFor(actor) }} />
    {actor}
  </span>
);

const muted: React.CSSProperties = { color: "#64748b" };

/** Who created the selected shape, who last changed it, and its full history on request. */
export const ShapeInfoCard: React.FC<ShapeInfoCardProps> = ({ shape, history, at, now }) => {
  const [expanded, setExpanded] = useState(false);
  const steps = history.shapeHistory(shape, at);
  const created: BoardStep | undefined = steps.find((s) => s.type === "create_shape") ?? steps[steps.length - 1];
  const latest = steps[0];
  const changed = latest && latest !== created ? latest : undefined;

  return (
    <section
      aria-label="Shape history"
      style={{
        position: "absolute",
        left: 16,
        bottom: 24,
        width: 240,
        maxHeight: "40vh",
        overflowY: "auto",
        backgroundColor: "#ffffff",
        border: "1px solid #e2e8f0",
        borderRadius: 12,
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08)",
        padding: "10px 12px",
        fontSize: 12,
        color: "#334155",
        zIndex: 100,
        display: "flex",
        flexDirection: "column",
        gap: 6,
      }}
    >
      <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{KIND_TITLES[shape.kind]}</div>
      {created ? (
        <div>
          <span style={muted}>Created by </span>
          <Person actor={created.actor} />
          <span style={muted}> · {timeAgo(created.time, now)}</span>
        </div>
      ) : (
        <div style={muted}>No history recorded yet.</div>
      )}
      {changed ? (
        <div>
          <span style={muted}>Last changed by </span>
          <Person actor={changed.actor} />
          <span style={muted}>
            {" "}
            · {changeName(changed.type)} · {timeAgo(changed.time, now)}
          </span>
        </div>
      ) : (
        created && <div style={muted}>Not changed since it was created.</div>
      )}
      {steps.length > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((e) => !e)}
          style={{
            alignSelf: "flex-start",
            border: "none",
            background: "none",
            padding: 0,
            color: "#2563eb",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {expanded ? "Hide history" : `Show history (${steps.length})`}
        </button>
      )}
      {expanded && (
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
          {steps.map((s) => (
            <li key={s.seq}>
              <Person actor={s.actor} />
              <span style={muted}>
                {" "}
                · {changeName(s.type)} · {timeAgo(s.time, now)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
};
