import type { Vec3 } from '@game2/contracts';

/** The ground area the map shows, in world metres. North (up on the map) is -Z, east (right) is +X, as on the compass. */
export interface MapArea {
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** sRGB colour 0..255 of the ground at (x, z), or undefined off the island. */
export type MapPainter = (x: number, z: number) => readonly [number, number, number] | undefined;

/** A dot drawn on the map, for example a health kit. */
export interface MapMarker {
  readonly x: number;
  readonly z: number;
  /** CSS colour. */
  readonly color: string;
}

export interface MiniMap {
  /** Moves the player arrow. `yaw` is the camera turn (0 looks north, positive turns left), as the compass takes it. */
  update(feet: Vec3, yaw: number): void;
  setMarkers(markers: readonly MapMarker[]): void;
  dispose(): void;
}

const SIZE_PX = 180;
const OFF_MAP: readonly [number, number, number] = [18, 32, 52];

/**
 * Top right: the whole island seen from above, painted once, with an arrow for the player that turns with the view.
 * The background is two canvases: the ground (drawn once) and the arrow and markers (drawn when they move).
 */
export function createMiniMap(doc: Document, root: HTMLElement, area: MapArea, paint: MapPainter): MiniMap {
  const frame = doc.createElement('div');
  frame.id = 'hud-minimap';
  frame.style.cssText = `position:absolute;top:8px;right:8px;width:${SIZE_PX}px;height:${SIZE_PX}px;border:2px solid rgba(255,255,255,0.35);border-radius:6px;overflow:hidden;background:#12203a;box-shadow:0 2px 10px rgba(0,0,0,0.5);pointer-events:none;`;
  const ground = doc.createElement('canvas');
  const overlay = doc.createElement('canvas');
  for (const canvas of [ground, overlay]) {
    canvas.width = SIZE_PX;
    canvas.height = SIZE_PX;
    canvas.style.cssText = `position:absolute;inset:0;width:${SIZE_PX}px;height:${SIZE_PX}px;`;
  }
  const north = doc.createElement('div');
  north.textContent = 'N';
  north.style.cssText = 'position:absolute;top:2px;left:50%;transform:translateX(-50%);font:700 11px system-ui,sans-serif;color:#ff6b5e;text-shadow:0 1px 2px #000;';
  frame.append(ground, overlay, north);
  root.append(frame);

  const width = Math.max(1e-6, area.maxX - area.minX);
  const depth = Math.max(1e-6, area.maxZ - area.minZ);
  const toPixel = (x: number, z: number): { readonly px: number; readonly py: number } => ({ px: ((x - area.minX) / width) * SIZE_PX, py: ((z - area.minZ) / depth) * SIZE_PX });

  const groundContext = ground.getContext('2d');
  if (groundContext !== null) {
    const image = groundContext.createImageData(SIZE_PX, SIZE_PX);
    for (let py = 0; py < SIZE_PX; py += 1) {
      for (let px = 0; px < SIZE_PX; px += 1) {
        const colour = paint(area.minX + ((px + 0.5) / SIZE_PX) * width, area.minZ + ((py + 0.5) / SIZE_PX) * depth) ?? OFF_MAP;
        const at = (py * SIZE_PX + px) * 4;
        image.data[at] = colour[0];
        image.data[at + 1] = colour[1];
        image.data[at + 2] = colour[2];
        image.data[at + 3] = 255;
      }
    }
    groundContext.putImageData(image, 0, 0);
  }

  const context = overlay.getContext('2d');
  let markers: readonly MapMarker[] = [];
  let drawnKey = '';

  const draw = (feet: Vec3, yaw: number): void => {
    if (context === null) return;
    const { px, py } = toPixel(feet.x, feet.z);
    const bearing = -yaw;
    const key = `${px.toFixed(1)},${py.toFixed(1)},${bearing.toFixed(2)},${markers.map((m) => `${m.x.toFixed(0)}:${m.z.toFixed(0)}`).join(';')}`;
    if (key === drawnKey) return;
    drawnKey = key;
    context.clearRect(0, 0, SIZE_PX, SIZE_PX);
    for (const marker of markers) {
      const at = toPixel(marker.x, marker.z);
      context.beginPath();
      context.arc(at.px, at.py, 3.5, 0, Math.PI * 2);
      context.fillStyle = marker.color;
      context.fill();
      context.lineWidth = 1;
      context.strokeStyle = '#000';
      context.stroke();
    }
    // The arrow points where the player looks: up on the map at bearing 0 (north), clockwise for east.
    context.save();
    context.translate(px, py);
    context.rotate(bearing);
    context.beginPath();
    context.moveTo(0, -8);
    context.lineTo(5.5, 6);
    context.lineTo(0, 3);
    context.lineTo(-5.5, 6);
    context.closePath();
    context.fillStyle = '#ffd54a';
    context.fill();
    context.lineWidth = 1.5;
    context.strokeStyle = '#000';
    context.stroke();
    context.restore();
  };

  return {
    update(feet, yaw) {
      draw(feet, yaw);
    },
    setMarkers(next) {
      markers = next;
    },
    dispose() {
      frame.remove();
    },
  };
}
