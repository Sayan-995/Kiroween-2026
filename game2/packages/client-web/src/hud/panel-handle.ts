/** What the entrance needs from a corner panel (Settings, Credits): show it, hide it, or flip it. */
export interface PanelHandle {
  open(): void;
  close(): void;
  toggle(): void;
}

/** The two panels the entrance can open from Home. */
export interface EntrancePanels {
  readonly settings: PanelHandle;
  readonly credits: PanelHandle;
}

/**
 * The handle of a panel. A panel that does not offer one yet gets a handle that does nothing, so the entrance can be
 * wired before every panel returns its own.
 */
export function panelHandleOf(panel: object | void): PanelHandle {
  const source: Partial<PanelHandle> = panel ?? {};
  return {
    open: () => source.open?.(),
    close: () => source.close?.(),
    toggle: () => source.toggle?.(),
  };
}
