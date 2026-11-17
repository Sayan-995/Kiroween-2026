export type FormTimerState =
  | { readonly kind: 'hidden' }
  /** In an animal form: seconds left of `totalSeconds`. */
  | { readonly kind: 'active'; readonly form: string; readonly secondsLeft: number; readonly totalSeconds: number }
  /** Back as the soldier, waiting for the next transformation. */
  | { readonly kind: 'cooldown'; readonly secondsLeft: number }
  /** T would work now. */
  | { readonly kind: 'ready'; readonly form: string };

export interface FormTimer {
  set(state: FormTimerState): void;
  dispose(): void;
}

const capital = (name: string): string => name.charAt(0).toUpperCase() + name.slice(1);

/** Top centre, under the room chip: how long the animal form lasts, or when T works again. Text only. */
export function createFormTimer(doc: Document, root: HTMLElement): FormTimer {
  const box = doc.createElement('div');
  box.id = 'hud-form-timer';
  box.style.cssText = 'position:absolute;top:40px;left:50%;transform:translateX(-50%);min-width:150px;padding:4px 10px;background:rgba(0,0,0,0.4);border-radius:4px;text-align:center;font:600 13px system-ui,sans-serif;display:none;';
  const text = doc.createElement('div');
  const track = doc.createElement('div');
  track.style.cssText = 'height:4px;margin-top:3px;background:rgba(255,255,255,0.2);border-radius:2px;overflow:hidden;';
  const fill = doc.createElement('div');
  fill.style.cssText = 'height:100%;background:#ffd66b;width:100%;';
  track.append(fill);
  box.append(text, track);
  root.append(box);
  let shown = '';

  return {
    set(state) {
      const key =
        state.kind === 'active' ? `a${state.form}${Math.ceil(state.secondsLeft * 10)}` : state.kind === 'cooldown' ? `c${Math.ceil(state.secondsLeft)}` : state.kind === 'ready' ? `r${state.form}` : 'h';
      // Called every frame: only touch the page when something visible changed.
      if (key === shown) return;
      shown = key;
      if (state.kind === 'hidden') {
        box.style.display = 'none';
        return;
      }
      box.style.display = 'block';
      track.style.display = state.kind === 'active' ? 'block' : 'none';
      if (state.kind === 'active') {
        text.textContent = `${capital(state.form)}  ${Math.ceil(state.secondsLeft)} s   (T soldier)`;
        fill.style.width = `${Math.max(0, Math.min(1, state.secondsLeft / state.totalSeconds)) * 100}%`;
        fill.style.background = state.secondsLeft <= 5 ? '#ff6b5a' : '#ffd66b';
        box.style.color = '#ffffff';
      } else if (state.kind === 'cooldown') {
        text.textContent = `Transform ready in ${Math.ceil(state.secondsLeft)} s`;
        box.style.color = '#b9c4cc';
      } else {
        text.textContent = `T  ${state.form}`;
        box.style.color = '#8fe3a8';
      }
    },
    dispose() {
      box.remove();
    },
  };
}
