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
