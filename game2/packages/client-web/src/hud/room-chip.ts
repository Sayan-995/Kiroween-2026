export interface RoomChip {
  /** `clock` is the match time left, for example "9:05", or undefined before the match. */
  update(info: { readonly room: string; readonly players: number; readonly status: string; readonly clock?: string | undefined }): void;
  dispose(): void;
}

/** Top centre, under the compass: the match clock, the room id, the number of players and the connection status. */
export function createRoomChip(doc: Document, root: HTMLElement): RoomChip {
  const chip = doc.createElement('div');
  chip.id = 'hud-room';
  chip.style.cssText =
    'position:absolute;top:60px;left:50%;transform:translateX(-50%);padding:4px 14px;background:rgba(16,36,31,0.82);border:1px solid rgba(227,184,102,0.6);border-radius:3px;' +
    'font:600 13px Georgia,"Times New Roman",serif;letter-spacing:0.4px;white-space:nowrap;text-shadow:0 1px 2px #000;pointer-events:none;';
  root.append(chip);
  return {
    update({ room, players, status, clock }) {
      const text = `${clock === undefined ? '' : `${clock}  |  `}room ${room}  |  ${players} ${players === 1 ? 'player' : 'players'}  |  ${status}`;
      // Called every frame: only touch the page when the text changed.
      if (chip.textContent === text) return;
      chip.textContent = text;
      chip.style.color = status === 'connected' ? '#f1e6c8' : '#ffcc00';
    },
    dispose() {
      chip.remove();
    },
  };
}
