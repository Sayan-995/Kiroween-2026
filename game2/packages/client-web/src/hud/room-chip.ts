export interface RoomChip {
  /** `clock` is the match time left, for example "9:05", or undefined before the match. */
  update(info: { readonly room: string; readonly players: number; readonly status: string; readonly clock?: string | undefined }): void;
  dispose(): void;
}

/** Top centre: the room id, the number of players and the connection status. */
export function createRoomChip(doc: Document, root: HTMLElement): RoomChip {
  const chip = doc.createElement('div');
  chip.id = 'hud-room';
  chip.style.cssText = 'position:absolute;top:8px;left:50%;transform:translateX(-50%);padding:6px 12px;background:rgba(0,0,0,0.45);border-radius:4px;font:600 13px system-ui,sans-serif;white-space:nowrap;';
  root.append(chip);
  return {
    update({ room, players, status, clock }) {
      const text = `${clock === undefined ? '' : `${clock}  |  `}room ${room}  |  ${players} ${players === 1 ? 'player' : 'players'}  |  ${status}`;
      // Called every frame: only touch the page when the text changed.
      if (chip.textContent === text) return;
      chip.textContent = text;
      chip.style.color = status === 'connected' ? '#ffffff' : '#ffcc00';
    },
    dispose() {
      chip.remove();
    },
  };
}
