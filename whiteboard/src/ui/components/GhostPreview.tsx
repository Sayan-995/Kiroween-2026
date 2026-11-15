import React from "react";
import type { PeerDragPreview } from "../../client/whiteboard-client.js";
import type { Shape } from "../../domain/types.js";

export interface GhostPreviewProps {
  readonly previews: ReadonlyMap<string, PeerDragPreview>;
  readonly shapes: Record<string, Shape>;
}

export const GhostPreview: React.FC<GhostPreviewProps> = ({ previews, shapes }) => {
  return (
    <g className="whiteboard-ghost-previews" style={{ pointerEvents: "none" }}>
      {Array.from(previews.values()).map((p) => {
        const originalShape = shapes[p.id];
        if (!originalShape || originalShape.kind === "connector") return null;

        const width = originalShape.width;
        const height = originalShape.height;

        return (
          <g key={p.id} opacity={0.65}>
            {originalShape.kind === "rectangle" || originalShape.kind === "sticky_note" ? (
              <rect
                x={p.x}
                y={p.y}
                width={width}
                height={height}
                rx={8}
                ry={8}
                fill={originalShape.color}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            ) : (
              <ellipse
                cx={p.x + width / 2}
                cy={p.y + height / 2}
                rx={width / 2}
                ry={height / 2}
                fill={originalShape.color}
                stroke="#2563eb"
                strokeWidth={2}
                strokeDasharray="6 4"
              />
            )}
            <g transform={`translate(${p.x}, ${p.y - 18})`}>
              <rect
                x={0}
                y={0}
                width={Math.max(50, p.actor.length * 8 + 8)}
                height={16}
                rx={3}
                fill="#2563eb"
              />
              <text x={4} y={12} fill="#ffffff" fontSize={10} fontWeight={600}>
                {p.actor}
              </text>
            </g>
          </g>
        );
      })}
    </g>
  );
};
