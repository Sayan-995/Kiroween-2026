import type { TacticalLoader } from './tactical-loader.js';

/** What the game reports while it loads. */
export interface LoadReporter {
  /** How far loading has got, from 0 to 1, with the stage it is in. */
  setProgress(progress: number, stageTitle?: string, detail?: string): void;
  /** The game starts now. Resolves once the full-screen loader, if it is up, has gone. */
  finish(): Promise<void>;
  /** Loading failed. The full-screen loader, if it is up, goes at once so the problem can be read. */
  dispose(): void;
}

/** A screen that shows how far loading has got while it is up, for example the start screen or the lobby. */
export interface ProgressView {
  /** `stage` is the title of the stage being loaded, when one is known. */
  setProgress(progress: number, stage?: string): void;
  setLoadFailed(): void;
}

export interface LoadProgress extends LoadReporter {
  /** Shows the progress on `view` from now on, starting with what is known already. Returns the call that stops it. */
  follow(view: ProgressView): () => void;
  /**
   * The player now waits for the game. When no screen follows the progress (there is no lobby to wait in) and the
   * island is not loaded yet, the full-screen loader shows the rest of the loading.
   */
  showLoader(): void;
}

/**
 * The island loads from the moment the page opens, behind the start screen and the lobby. This keeps how far it has
 * got, hands it to those screens, and puts up the full-screen loader only when the player waits with nothing else on screen.
 */
export function createLoadProgress(makeLoader: () => TacticalLoader): LoadProgress {
  let progress = 0;
  let title: string | undefined;
  let detail: string | undefined;
  let state: 'loading' | 'finished' | 'failed' = 'loading';
  let loader: TacticalLoader | undefined;
  const views = new Set<ProgressView>();

  return {
    setProgress(next, stageTitle, stageDetail) {
      if (state !== 'loading') return;
      progress = Math.max(progress, Math.min(1, Math.max(0, next)));
      if (stageTitle !== undefined) title = stageTitle;
      if (stageDetail !== undefined) detail = stageDetail;
      loader?.setProgress(progress, stageTitle, stageDetail);
      for (const view of views) view.setProgress(progress, title);
    },
    async finish() {
      if (state !== 'loading') return;
      state = 'finished';
      progress = 1;
      for (const view of views) view.setProgress(1, title);
      const shown = loader;
      loader = undefined;
      if (shown !== undefined) await shown.finish();
    },
    dispose() {
      if (state !== 'loading') return;
      state = 'failed';
      loader?.dispose();
      loader = undefined;
      for (const view of views) view.setLoadFailed();
    },
    follow(view) {
      views.add(view);
      if (state === 'failed') view.setLoadFailed();
      else view.setProgress(progress, title);
      return () => void views.delete(view);
    },
    showLoader() {
      if (state !== 'loading' || progress >= 1 || views.size > 0 || loader !== undefined) return;
      loader = makeLoader();
      loader.setProgress(progress, title, detail);
    },
  };
}
