export interface DiveIndicator {
  /**
   * Shows the state of the dive ability. `ticksLeft` of `ticksTotal` fixed steps remain on the cooldown.
   * `active` says whether the player is in a form that can dive; otherwise the indicator is dimmed, and hidden when nothing is running.
   */
  update(ticksLeft: number, ticksTotal: number, ticksPerSecond: number, active: boolean): void;
  dispose(): void;
}

/** A line of text and a thin bar at the bottom centre of the screen. */
export function createDiveIndicator(doc: Document, root: HTMLElement): DiveIndicator {
  const box = doc.createElement('div');
  box.id = 'hud-dive';
  box.style.cssText = 'position:absolute;left:50%;bottom:64px;transform:translateX(-50%);width:160px;text-align:center;font:600 14px system-ui,sans-serif;text-shadow:0 1px 2px #000;display:none;';
  const label = doc.createElement('div');
  const track = doc.createElement('div');
  track.style.cssText = 'height:4px;margin-top:4px;background:rgba(255,255,255,0.25);';
  const fill = doc.createElement('div');
  fill.style.cssText = 'height:100%;width:0;background:#7ee08a;';
  track.append(fill);
  box.append(label, track);
  root.append(box);

  let text = '';
  return {
    update(ticksLeft, ticksTotal, ticksPerSecond, active): void {
      const running = ticksLeft > 0;
      box.style.display = active || running ? 'block' : 'none';
      box.style.opacity = active ? '1' : '0.5';
      const next = running ? `Dive ${(Math.ceil((ticksLeft / ticksPerSecond) * 10) / 10).toFixed(1)} s` : 'Dive ready';
      if (next !== text) {
        text = next;
        label.textContent = next;
      }
      const share = ticksTotal > 0 ? 1 - ticksLeft / ticksTotal : 1;
      fill.style.width = `${Math.round(share * 100)}%`;
      fill.style.background = running ? '#e0b24a' : '#7ee08a';
    },
    dispose(): void {
      box.remove();
    },
  };
}
