/** What the entrance needs from a panel (Settings, Credits): show it, hide it, flip it, and hear when it closes. */
export interface PanelHandle {
  open(): void;
  close(): void;
  toggle(): void;
  readonly isOpen: boolean;
  /** Calls `listener` each time the panel closes. Returns a function that removes it. */
  onClose(listener: () => void): () => void;
}

/** The two panels the entrance can open from Home. */
export interface EntrancePanels {
  readonly settings: PanelHandle;
  readonly credits: PanelHandle;
}

/** The open state and close listeners every panel shares. `show` and `hide` change the element. */
export function createPanelState(show: () => void, hide: () => void): PanelHandle {
  let open = false;
  const listeners = new Set<() => void>();
  const handle: PanelHandle = {
    open(): void {
      if (open) return;
      open = true;
      show();
    },
    close(): void {
      if (!open) return;
      open = false;
      hide();
      for (const listener of [...listeners]) listener();
    },
    toggle(): void {
      if (open) handle.close();
      else handle.open();
    },
    get isOpen(): boolean {
      return open;
    },
    onClose(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
  return handle;
}