import type { ConnectorShape, WhiteboardState } from "./types.js";

export interface DiagramStats {
  readonly totalShapes: number;
  readonly rectangleCount: number;
  readonly ellipseCount: number;
  readonly stickyCount: number;
  readonly connectorCount: number;
}

/**
 * Calculates high-level structural statistics for a whiteboard state.
 */
export function getDiagramStats(state: WhiteboardState): DiagramStats {
  const shapes = Object.values(state.shapes);
  let rectangleCount = 0;
  let ellipseCount = 0;
  let stickyCount = 0;
  let connectorCount = 0;

  for (const s of shapes) {
    if (s.kind === "rectangle") rectangleCount++;
    else if (s.kind === "ellipse") ellipseCount++;
    else if (s.kind === "sticky_note") stickyCount++;
    else if (s.kind === "connector") connectorCount++;
  }

  return {
    totalShapes: shapes.length,
    rectangleCount,
    ellipseCount,
    stickyCount,
    connectorCount,
  };
}

/**
 * Converts a whiteboard diagram into a clean, human-readable plain-text outline.
 * Groups connected components, visual nodes, notes, and connector links.
 */
export function generateDiagramOutline(state: WhiteboardState): string {
  const allShapes = Object.values(state.shapes);
  if (allShapes.length === 0) {
    return "# Whiteboard Diagram Outline\n\n(Empty canvas — no shapes created yet)\n";
  }

  const connectors = allShapes.filter((s): s is ConnectorShape => s.kind === "connector");
  const nonConnectors = allShapes.filter((s) => s.kind !== "connector");
  const stickyNotes = allShapes.filter((s) => s.kind === "sticky_note");
  const texts = allShapes.filter((s) => s.kind === "text");
  const diagramShapes = nonConnectors.filter((s) => s.kind !== "sticky_note" && s.kind !== "text");

  const lines: string[] = ["# Whiteboard Diagram Outline", ""];

  // 1. Diagram Components & Connections
  if (diagramShapes.length > 0) {
    lines.push("## Components & Relationships");
    for (const shape of diagramShapes) {
      const label = shape.label?.trim() || `Unnamed ${shape.kind}`;
      const shapeType = shape.kind === "rectangle" ? "Box" : "Node";
      lines.push(`- [${shapeType}] "${label}" (at ${shape.x}, ${shape.y})`);

      // Find outbound connections from this shape
      const outbound = connectors.filter((c) => c.fromShapeId === shape.id);
      for (const conn of outbound) {
        const target = state.shapes[conn.toShapeId];
        const targetLabel = target?.label?.trim() || (target ? `Unnamed ${target.kind}` : conn.toShapeId);
        const connLabel = conn.label ? ` via "${conn.label}"` : "";
        lines.push(`    └── connects to ──> "${targetLabel}"${connLabel}`);
      }
    }
    lines.push("");
  }

  // 2. Standalone Connectors (connectors between shapes not listed above)
  const orphanConnectors = connectors.filter((c) => !state.shapes[c.fromShapeId] || !state.shapes[c.toShapeId]);
  if (orphanConnectors.length > 0) {
    lines.push("## Unlinked Connectors");
    for (const c of orphanConnectors) {
      lines.push(`- Connector: ${c.fromShapeId} ──> ${c.toShapeId}`);
    }
    lines.push("");
  }

  // 3. Sticky Notes & Annotations
  if (stickyNotes.length > 0) {
    lines.push("## Sticky Notes & Team Annotations");
    for (const note of stickyNotes) {
      const text = note.label?.trim() || "(Empty note)";
      lines.push(`- [Sticky Note] "${text}" (${note.color || "#fef08a"})`);
    }
    lines.push("");
  }

  // 4. Free text on the canvas
  if (texts.length > 0) {
    lines.push("## Text");
    for (const t of texts) lines.push(`- "${t.label?.trim() || "(empty)"}" (at ${t.x}, ${t.y})`);
    lines.push("");
  }

  // 5. Summary metrics
  const stats = getDiagramStats(state);
  lines.push("## Summary Stats");
  lines.push(`- Total Elements: ${stats.totalShapes}`);
  lines.push(`- Nodes & Boxes: ${stats.rectangleCount + stats.ellipseCount}`);
  lines.push(`- Connectors: ${stats.connectorCount}`);
  lines.push(`- Sticky Notes: ${stats.stickyCount}`);

  return lines.join("\n");
}
