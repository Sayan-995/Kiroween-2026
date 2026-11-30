import type { BufferGeometry, InstancedBufferGeometry, InstancedMesh, Object3D } from 'three';

/** What one group of the scene cost in the last frame. Shadow figures are the draws into the sun's shadow map. */
export interface RenderStatEntry {
  readonly label: string;
  readonly calls: number;
  readonly triangles: number;
  readonly shadowCalls: number;
  readonly shadowTriangles: number;
}

export interface RenderStats {
  /**
   * Counts the meshes under `root` (that pass `filter`) as part of the group `label`. Several roots may share a label.
   * Meshes that appear later are picked up by `refresh`.
   */
  track(label: string, root: Object3D, filter?: (mesh: Object3D) => boolean): void;
  /** Hooks the meshes added to the tracked roots since the last call. Call it now and then, not every frame. */
  refresh(): void;
  /** Clears the counters. Call it just before the frame is drawn. */
  beginFrame(): void;
  /** Works out what the tracked groups did not account for (glow, colour grade, untracked meshes) from the renderer's totals. */
  endFrame(totals: { readonly calls: number; readonly triangles: number }): void;
  /** The groups of the last frame, the most triangles first. The array and its entries are reused from frame to frame. */
  readonly ranked: readonly RenderStatEntry[];
  /** Removes the hooks from the meshes. */
  dispose(): void;
}

interface MutableEntry {
  label: string;
  calls: number;
  triangles: number;
  shadowCalls: number;
  shadowTriangles: number;
}

interface Track {
  readonly entry: MutableEntry;
  readonly root: Object3D;
  readonly filter: ((mesh: Object3D) => boolean) | undefined;
}

interface Undo {
  readonly object: Object3D;
  readonly before: Object3D['onBeforeRender'];
  readonly beforeShadow: Object3D['onBeforeShadow'];
}

interface DrawRange {
  readonly start: number;
  readonly count: number;
}

export const OTHER_LABEL = 'post-processing and untracked';

/** The triangles one draw call sends: the same arithmetic the renderer uses for its own total. */
function trianglesOf(object: Object3D, geometry: BufferGeometry, group: DrawRange | null): number {
  const flags = object as { isMesh?: boolean; isSprite?: boolean };
  if (flags.isSprite === true) return 2;
  if (flags.isMesh !== true) return 0;
  const position = geometry.attributes['position'];
  const dataCount = geometry.index !== null ? geometry.index.count : position === undefined ? 0 : position.count;
  let start = geometry.drawRange.start;
  let end = Math.min(dataCount, start + geometry.drawRange.count);
  if (group !== null) {
    start = Math.max(start, group.start);
    end = Math.min(end, group.start + group.count);
  }
  const instanced = (object as { isInstancedMesh?: boolean }).isInstancedMesh === true;
  const instances = instanced ? (object as InstancedMesh).count : Math.max(1, (geometry as Partial<InstancedBufferGeometry>).instanceCount ?? 1);
  return (Math.max(0, end - start) / 3) * (Number.isFinite(instances) ? instances : 1);
}

/** Per-group triangle and draw-call counts, filled by hooks the renderer calls for every draw. Nothing is allocated while a frame is drawn. */
export function createRenderStats(): RenderStats {
  const tracks: Track[] = [];
  const entries = new Map<string, MutableEntry>();
  const hooked = new WeakSet<Object3D>();
  const undo: Undo[] = [];
  const newEntry = (label: string): MutableEntry => {
    const entry: MutableEntry = { label, calls: 0, triangles: 0, shadowCalls: 0, shadowTriangles: 0 };
    entries.set(label, entry);
    return entry;
  };
  const other = newEntry(OTHER_LABEL);
  const ranked: MutableEntry[] = [other];

  const hook = (object: Object3D, entry: MutableEntry): void => {
    hooked.add(object);
    const before = object.onBeforeRender;
    const beforeShadow = object.onBeforeShadow;
    undo.push({ object, before, beforeShadow });
    object.onBeforeRender = (renderer, scene, camera, geometry, material, group): void => {
      entry.calls += 1;
      entry.triangles += trianglesOf(object, geometry, group as unknown as DrawRange | null);
      before.call(object, renderer, scene, camera, geometry, material, group);
    };
    object.onBeforeShadow = (renderer, scene, camera, shadowCamera, geometry, depthMaterial, group): void => {
      // The mesh's own hook may change what is drawn (the instance count), so it runs before the count is read.
      beforeShadow.call(object, renderer, scene, camera, shadowCamera, geometry, depthMaterial, group);
      entry.shadowCalls += 1;
      entry.shadowTriangles += trianglesOf(object, geometry, group as unknown as DrawRange | null);
    };
  };

  const visit = (track: Track): void => {
    track.root.traverse((child) => {
      if (hooked.has(child)) return;
      const flags = child as { isMesh?: boolean; isSprite?: boolean; isPoints?: boolean; isLine?: boolean };
      if (flags.isMesh !== true && flags.isSprite !== true && flags.isPoints !== true && flags.isLine !== true) return;
      if (track.filter !== undefined && !track.filter(child)) return;
      hook(child, track.entry);
    });
  };

  return {
    track(label, root, filter): void {
      const entry = entries.get(label) ?? newEntry(label);
      if (!ranked.includes(entry)) ranked.push(entry);
      const track: Track = { entry, root, filter };
      tracks.push(track);
      visit(track);
    },
    refresh(): void {
      for (const track of tracks) visit(track);
    },
    beginFrame(): void {
      for (const entry of entries.values()) {
        entry.calls = 0;
        entry.triangles = 0;
        entry.shadowCalls = 0;
        entry.shadowTriangles = 0;
      }
    },
    endFrame(totals): void {
      let calls = 0;
      let triangles = 0;
      for (const entry of ranked) {
        if (entry === other) continue;
        calls += entry.calls + entry.shadowCalls;
        triangles += entry.triangles + entry.shadowTriangles;
      }
      other.calls = Math.max(0, totals.calls - calls);
      other.triangles = Math.max(0, totals.triangles - triangles);
      // Insertion sort in place: the list is short and mostly in order from one frame to the next.
      for (let i = 1; i < ranked.length; i += 1) {
        const item = ranked[i];
        if (item === undefined) continue;
        const cost = item.triangles + item.shadowTriangles;
        let j = i - 1;
        for (;;) {
          const previous = ranked[j];
          if (previous === undefined || previous.triangles + previous.shadowTriangles >= cost) break;
          ranked[j + 1] = previous;
          j -= 1;
        }
        ranked[j + 1] = item;
      }
    },
    ranked,
    dispose(): void {
      for (const { object, before, beforeShadow } of undo) {
        object.onBeforeRender = before;
        object.onBeforeShadow = beforeShadow;
      }
      undo.length = 0;
      tracks.length = 0;
    },
  };
}

/** One line per group, most expensive first, for the debug panel. Allocates, so call it only when the panel is shown and not every frame. */
export function formatRenderStats(stats: RenderStats, maxLines = 12): string[] {
  const lines = ['cost by group (tris incl. shadow pass, draw calls)'];
  const visible = stats.ranked.slice(0, maxLines);
  for (const entry of visible) {
    const triangles = entry.triangles + entry.shadowTriangles;
    const calls = entry.calls + entry.shadowCalls;
    if (triangles === 0 && calls === 0) continue;
    const shadow = entry.shadowTriangles > 0 ? ` (shadow ${(entry.shadowTriangles / 1000).toFixed(0)}k)` : '';
    lines.push(`  ${entry.label.padEnd(30)} ${(triangles / 1000).toFixed(0).padStart(5)}k  ${String(calls).padStart(4)} calls${shadow}`);
  }
  return lines;
}
