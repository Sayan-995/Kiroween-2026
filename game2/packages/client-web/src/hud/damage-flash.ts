export interface DamageFlash {
  /** Flashes the screen edge red for about 200 ms. */
  flash(): void;
  dispose(): void;
}

export function createDamageFlash(doc: Document, root: HTMLElement): DamageFlash {
  const edge = doc.createElement('div');
  edge.id = 'hud-damage';
  edge.style.cssText = 'position:absolute;inset:0;opacity:0;box-shadow:inset 0 0 140px 50px rgba(255,0,0,0.65);';
  root.append(edge);
  let timer: number | undefined;
  const view = doc.defaultView;
  return {
    flash() {
      if (view === null) return;
      if (timer !== undefined) view.clearTimeout(timer);
      edge.style.transition = 'none';
      edge.style.opacity = '1';
      timer = view.setTimeout(() => {
        edge.style.transition = 'opacity 0.2s';
        edge.style.opacity = '0';
      }, 60);
    },
    dispose() {
      if (timer !== undefined) view?.clearTimeout(timer);
      edge.remove();
    },
  };
}
