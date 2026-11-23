import type { ActorSnapshot } from '@game2/contracts';

export interface NpcPanel {
  update(npc: ActorSnapshot | undefined, hitsTaken: number, distance: number): void;
}

export interface NpcPanelHooks {
  readonly onRespawn: () => void;
}

/** Shows the NPC's health and a button that puts it back at its spawn, for testing. */
export function createNpcPanel(doc: Document, root: HTMLElement, hooks: NpcPanelHooks): NpcPanel {
  const panel = doc.createElement('div');
  panel.id = 'hud-npc';
  // A testing aid: shown in the debug view (F3) only, under the compass.
  panel.className = 'hud-debug-only';
  panel.style.cssText =
    'position:absolute;top:60px;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;font:600 13px system-ui,sans-serif;background:rgba(0,0,0,0.45);padding:6px 10px;border-radius:4px;';
  const label = doc.createElement('div');
  const bar = doc.createElement('div');
  bar.style.cssText = 'width:140px;height:8px;background:rgba(255,255,255,0.25);';
  const fill = doc.createElement('div');
  fill.style.cssText = 'height:100%;width:100%;background:#4cd964;';
  bar.append(fill);
  const hits = doc.createElement('div');
  hits.style.cssText = 'font-weight:400;opacity:0.85;';
  const button = doc.createElement('button');
  button.id = 'hud-npc-respawn';
  button.textContent = 'Respawn NPC (N)';
  button.style.cssText = 'font:12px system-ui,sans-serif;padding:3px 8px;';
  button.addEventListener('click', () => {
    hooks.onRespawn();
    // Keep the keyboard for the game, not for the button.
    button.blur();
  });
  panel.append(label, bar, hits, button);
  root.append(panel);

  return {
    update(npc, hitsTaken, distance): void {
      if (npc === undefined) {
        panel.style.display = 'none';
        return;
      }
      panel.style.display = 'flex';
      const fraction = npc.maxHealth > 0 ? Math.max(0, Math.min(1, npc.health / npc.maxHealth)) : 0;
      label.textContent = `NPC ${Math.ceil(npc.health)} / ${npc.maxHealth}${npc.alive ? '' : '  DEAD'}`;
      fill.style.width = `${fraction * 100}%`;
      fill.style.background = fraction > 0.5 ? '#4cd964' : fraction > 0.25 ? '#ffcc00' : '#ff3b30';
      hits.textContent = `${distance.toFixed(0)} m   hits on you: ${hitsTaken}`;
    },
  };
}
