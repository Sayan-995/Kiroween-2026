import React from "react";
import type { PeerCursor } from "../../client/whiteboard-client.js";

export interface CursorsProps {
  readonly cursors: ReadonlyMap<string, PeerCursor>;
}

export const Cursors: React.FC<CursorsProps> = ({ cursors }) => {
  const now = Date.now();

  return (
    <g className="whiteboard-peer-cursors" style={{ pointerEvents: "none" }}>
      {Array.from(cursors.values()).map((c) => {
        const age = now - (c.lastSeen || now);
        if (age > 8000) return null; // Inactive / disconnected

        const opacity = age > 3000 ? 0.45 : 1.0;
        const color = c.color || "#3b82f6";
        const textWidth = Math.max(40, c.actor.length * 7.5 + 12);

        return (
          <g
            key={c.actor}
            transform={`translate(${c.x}, ${c.y})`}
            opacity={opacity}
            style={{
              transition: "transform 0.08s linear, opacity 0.3s ease",
            }}
          >
            {/* Figma-like cursor pointer SVG */}
            <path
              d="M0,0 L0,18 L4.5,14 L8.5,22 L11.5,20.5 L7.5,12.5 L13,12.5 Z"
              fill={color}
              stroke="#ffffff"
              strokeWidth={1.5}
              strokeLinejoin="round"
              filter="drop-shadow(0 2px 3px rgba(0,0,0,0.2))"
            />
            {/* Username Badge */}
            <g transform="translate(12, 16)">
              <rect
                x={0}
                y={0}
                width={textWidth}
                height={18}
                rx={4}
                fill={color}
                filter="drop-shadow(0 1px 2px rgba(0,0,0,0.15))"
              />
              <text
                x={6}
                y={13}
                fill="#ffffff"
                fontSize={11}
                fontWeight={600}
                fontFamily="inherit"
              >
                {c.actor}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
};
