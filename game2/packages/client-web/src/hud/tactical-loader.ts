export interface TacticalLoaderOptions {
  readonly sectorName?: string;
  readonly missionTitle?: string;
  readonly operationCode?: string;
  readonly dropCoordinates?: string;
  readonly enableAudio?: boolean;
}

export interface TacticalLoader {
  /** Updates the loading progress (0.0 to 1.0) with an active stage and optional detail text. */
  setProgress(progress: number, stageTitle?: string, detail?: string): void;
  /** Logs an entry to the live combat telemetry stream. */
  logTelemetry(message: string): void;
  /** Completes loading with high-energy glitch/deployment sequence, resolving when transition completes. */
  finish(): Promise<void>;
  /** Removes the loader from the DOM immediately and cleans up timers/audio. */
  dispose(): void;
  readonly element: HTMLElement;
}

const DEFAULT_OPTIONS: Required<TacticalLoaderOptions> = {
  sectorName: 'SECTOR 04 // ATOLL PERIMETER',
  missionTitle: 'OPERATION KIROWEEN // COMBAT DROP',
  operationCode: 'OP-BR-2026',
  dropCoordinates: '34°14\'28"N  118°27\'12"W',
  enableAudio: true,
};

const STYLES_ID = 'tactical-loader-styles';

const CSS_RULES = `
@keyframes tac-radar-sweep {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}
@keyframes tac-reticle-spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}
@keyframes tac-reticle-counter {
  0% { transform: rotate(360deg); }
  100% { transform: rotate(0deg); }
}
@keyframes tac-chevron-pulse {
  0%, 100% { opacity: 0.3; transform: translateX(0); }
  50% { opacity: 1; transform: translateX(4px); }
}
@keyframes tac-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.2; }
}
@keyframes tac-scanline {
  0% { background-position: 0 0; }
  100% { background-position: 0 100%; }
}
@keyframes tac-glitch-bar {
  0% { transform: scaleX(1); }
  50% { transform: scaleX(0.98); }
  100% { transform: scaleX(1); }
}
@keyframes tac-finish-flash {
  0% { filter: brightness(1) contrast(1); opacity: 1; }
  20% { filter: brightness(2.5) contrast(1.8); background: rgba(0, 240, 255, 0.4); }
  50% { filter: brightness(3) invert(0.2); }
  100% { opacity: 0; transform: scale(1.08); }
}

.tac-loader-root {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  background: radial-gradient(circle at 50% 50%, #0d151e 0%, #06090d 85%, #020406 100%);
  color: #e0f0ff;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, monospace;
  overflow: hidden;
  user-select: none;
  pointer-events: auto;
  box-sizing: border-box;
}

.tac-scanlines {
  position: absolute;
  inset: 0;
  background: linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.35) 50%), linear-gradient(90deg, rgba(255, 0, 0, 0.03), rgba(0, 255, 0, 0.01), rgba(0, 0, 255, 0.03));
  background-size: 100% 4px, 6px 100%;
  pointer-events: none;
  z-index: 2;
  opacity: 0.7;
}

.tac-grid-bg {
  position: absolute;
  inset: 0;
  background-image: 
    linear-gradient(rgba(0, 240, 255, 0.04) 1px, transparent 1px),
    linear-gradient(90deg, rgba(0, 240, 255, 0.04) 1px, transparent 1px);
  background-size: 40px 40px;
  background-position: center center;
  pointer-events: none;
  z-index: 1;
}

.tac-corner-bracket {
  position: absolute;
  width: 24px;
  height: 24px;
  border: 2px solid #ffaa00;
  pointer-events: none;
  z-index: 3;
}
.tac-bracket-tl { top: 16px; left: 16px; border-right: none; border-bottom: none; }
.tac-bracket-tr { top: 16px; right: 16px; border-left: none; border-bottom: none; }
.tac-bracket-bl { bottom: 16px; left: 16px; border-right: none; border-top: none; }
.tac-bracket-br { bottom: 16px; right: 16px; border-left: none; border-top: none; }

.tac-header {
  position: relative;
  z-index: 4;
  padding: 24px 32px 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-bottom: 1px solid rgba(0, 240, 255, 0.15);
  background: linear-gradient(180deg, rgba(0, 240, 255, 0.04) 0%, transparent 100%);
}

.tac-badge-group {
  display: flex;
  align-items: center;
  gap: 12px;
}

.tac-status-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: rgba(255, 170, 0, 0.15);
  border: 1px solid #ffaa00;
  color: #ffaa00;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 2px;
  text-transform: uppercase;
}

.tac-indicator-dot {
  width: 7px;
  height: 7px;
  background: #ffaa00;
  border-radius: 50%;
  box-shadow: 0 0 8px #ffaa00;
  animation: tac-blink 1.2s infinite;
}

.tac-operation-id {
  font-size: 13px;
  letter-spacing: 2px;
  color: #8ea8c3;
  font-weight: 600;
}

.tac-telemetry-readout {
  font-size: 12px;
  letter-spacing: 2px;
  color: #00f0ff;
  font-family: ui-monospace, monospace;
  text-shadow: 0 0 6px rgba(0, 240, 255, 0.5);
}

.tac-center-stage {
  position: relative;
  z-index: 4;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  margin: auto 0;
  padding: 0 20px;
}

.tac-radar-housing {
  position: relative;
  width: 220px;
  height: 220px;
  margin-bottom: 24px;
}

.tac-radar-ring {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  border: 1px dashed rgba(0, 240, 255, 0.35);
}

.tac-radar-ring-inner {
  position: absolute;
  inset: 25px;
  border-radius: 50%;
  border: 1px solid rgba(255, 170, 0, 0.35);
}

.tac-radar-ring-core {
  position: absolute;
  inset: 60px;
  border-radius: 50%;
  border: 2px solid rgba(0, 240, 255, 0.7);
  box-shadow: 0 0 16px rgba(0, 240, 255, 0.25);
}

.tac-radar-ticks {
  position: absolute;
  inset: -10px;
  border-radius: 50%;
  border: 2px dashed rgba(255, 255, 255, 0.15);
  animation: tac-reticle-spin 40s linear infinite;
}

.tac-radar-sweep-beam {
  position: absolute;
  inset: 0;
  border-radius: 50%;
  background: conic-gradient(from 0deg, rgba(0, 240, 255, 0.45) 0deg, rgba(0, 240, 255, 0) 65deg, transparent 65deg);
  animation: tac-radar-sweep 3s linear infinite;
  pointer-events: none;
}

.tac-reticle-center {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tac-reticle-crosshair {
  position: absolute;
  width: 100%;
  height: 1px;
  background: linear-gradient(90deg, transparent, rgba(0, 240, 255, 0.5), transparent);
}
.tac-reticle-crosshair-v {
  position: absolute;
  height: 100%;
  width: 1px;
  background: linear-gradient(180deg, transparent, rgba(0, 240, 255, 0.5), transparent);
}

.tac-drop-icon {
  position: relative;
  z-index: 2;
  width: 32px;
  height: 32px;
  fill: #ffaa00;
  filter: drop-shadow(0 0 8px rgba(255, 170, 0, 0.8));
}

.tac-progress-container {
  width: min(620px, 90vw);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.tac-progress-stats {
  display: flex;
  justify-content: space-between;
  align-items: flex-end;
}

.tac-stage-tag {
  font-size: 12px;
  letter-spacing: 2px;
  font-weight: 700;
  color: #ffaa00;
  text-transform: uppercase;
}

.tac-percentage-digits {
  font-family: ui-monospace, monospace;
  font-size: 42px;
  font-weight: 800;
  line-height: 1;
  color: #fff;
  letter-spacing: 2px;
  text-shadow: 0 0 15px rgba(0, 240, 255, 0.6);
}

.tac-percentage-unit {
  font-size: 20px;
  color: #00f0ff;
  margin-left: 2px;
}

.tac-bar-track {
  position: relative;
  height: 18px;
  background: rgba(0, 20, 35, 0.85);
  border: 1px solid rgba(0, 240, 255, 0.4);
  box-shadow: inset 0 0 12px rgba(0, 0, 0, 0.8), 0 0 10px rgba(0, 240, 255, 0.15);
  overflow: hidden;
  clip-path: polygon(0 0, calc(100% - 10px) 0, 100% 10px, 100% 100%, 10px 100%, 0 calc(100% - 10px));
}

.tac-bar-fill {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #ff4400 0%, #ffaa00 45%, #00f0ff 95%, #ffffff 100%);
  box-shadow: 0 0 16px rgba(0, 240, 255, 0.8);
  transition: width 0.25s cubic-bezier(0.1, 0.7, 0.1, 1);
  position: relative;
}

.tac-bar-flare {
  position: absolute;
  top: 0;
  right: 0;
  width: 12px;
  height: 100%;
  background: #fff;
  box-shadow: 0 0 14px 4px #00f0ff;
}

.tac-bar-hashmarks {
  position: absolute;
  inset: 0;
  background-image: repeating-linear-gradient(90deg, transparent, transparent 18px, rgba(0, 0, 0, 0.45) 18px, rgba(0, 0, 0, 0.45) 20px);
  pointer-events: none;
}

.tac-stage-title {
  font-size: 15px;
  font-weight: 700;
  letter-spacing: 2px;
  color: #e0f0ff;
  text-transform: uppercase;
  min-height: 22px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.tac-stage-detail {
  font-size: 12px;
  letter-spacing: 1px;
  color: #7997b5;
  font-family: ui-monospace, monospace;
  min-height: 18px;
}

.tac-footer {
  position: relative;
  z-index: 4;
  padding: 16px 32px 24px;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 24px;
  border-top: 1px solid rgba(0, 240, 255, 0.15);
  background: linear-gradient(0deg, rgba(0, 240, 255, 0.04) 0%, transparent 100%);
}

@media (max-width: 680px) {
  .tac-footer { grid-template-columns: 1fr; }
  .tac-header { padding: 16px 20px; }
  .tac-radar-housing { width: 170px; height: 170px; margin-bottom: 16px; }
  .tac-percentage-digits { font-size: 32px; }
}

.tac-terminal-panel {
  background: rgba(4, 10, 16, 0.75);
  border: 1px solid rgba(0, 240, 255, 0.2);
  padding: 10px 14px;
  border-radius: 4px;
  font-family: ui-monospace, monospace;
  font-size: 11px;
  line-height: 1.5;
  height: 64px;
  overflow: hidden;
  display: flex;
  flex-direction: column-reverse;
}

.tac-log-line {
  color: #6bb0d6;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.tac-log-line:first-child {
  color: #00f0ff;
  font-weight: bold;
}

.tac-briefing-panel {
  background: rgba(4, 10, 16, 0.75);
  border: 1px solid rgba(255, 170, 0, 0.25);
  padding: 10px 14px;
  border-radius: 4px;
  font-size: 11px;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
}

.tac-briefing-title {
  color: #ffaa00;
  font-weight: 700;
  letter-spacing: 1.5px;
  text-transform: uppercase;
}

.tac-briefing-tip {
  color: #a0bad4;
  font-family: ui-monospace, monospace;
  letter-spacing: 0.5px;
  margin-top: 4px;
}
`;

const SURVIVAL_TIPS: readonly string[] = [
  'SURVIVAL RULE: Maintain high-ground advantage for extended engagement arcs.',
  'ACOUSTIC SIGNATURE: Full sprint generates seismic pulses detectable by nearby rivals.',
  'BALLISTICS INTEL: Rapier physics trimesh tracks authentic ricochet angles across rock surfaces.',
  'SUPPLY RECON: Eliminate hostile targets to reclaim tactical ordinance and ammo reserves.',
  'HAZARD WARNING: Boundary shrinkage accelerates in late-phase combat rings.',
];

/**
 * Creates and mounts a custom high-energy tactical loader screen into the provided container.
 */
export function createTacticalLoader(
  doc: Document,
  container: HTMLElement = doc.body,
  options?: TacticalLoaderOptions,
): TacticalLoader {
  const config = { ...DEFAULT_OPTIONS, ...options };

  // Inject styles if not present
  if (!doc.getElementById(STYLES_ID)) {
    const styleEl = doc.createElement('style');
    styleEl.id = STYLES_ID;
    styleEl.textContent = CSS_RULES;
    doc.head.append(styleEl);
  }

  // Web Audio procedural synthesizer
  let audioCtx: AudioContext | undefined;
  if (config.enableAudio && typeof window !== 'undefined' && 'AudioContext' in window) {
    try {
      audioCtx = new window.AudioContext();
    } catch {
      // Audio autoplay restrictions or headless environment
    }
  }

  const playChirp = (freq = 880, duration = 0.05): void => {
    if (!audioCtx || audioCtx.state === 'suspended') return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.04, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch {
      // Audio error ignored
    }
  };

  const playDeployBoom = (): void => {
    if (!audioCtx || audioCtx.state === 'suspended') return;
    try {
      const t = audioCtx.currentTime;
      // Sub-bass hit
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(140, t);
      osc.frequency.exponentialRampToValueAtTime(32, t + 0.6);
      gain.gain.setValueAtTime(0.2, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + 0.8);

      // High cyber riser
      const riser = audioCtx.createOscillator();
      const riserGain = audioCtx.createGain();
      riser.type = 'sawtooth';
      riser.frequency.setValueAtTime(300, t);
      riser.frequency.exponentialRampToValueAtTime(1800, t + 0.4);
      riserGain.gain.setValueAtTime(0.05, t);
      riserGain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      riser.connect(riserGain);
      riserGain.connect(audioCtx.destination);
      riser.start(t);
      riser.stop(t + 0.45);
    } catch {
      // Audio error ignored
    }
  };

  // Build DOM
  const root = doc.createElement('div');
  root.className = 'tac-loader-root';

  root.innerHTML = `
    <div class="tac-scanlines"></div>
    <div class="tac-grid-bg"></div>
    
    <div class="tac-corner-bracket tac-bracket-tl"></div>
    <div class="tac-corner-bracket tac-bracket-tr"></div>
    <div class="tac-corner-bracket tac-bracket-bl"></div>
    <div class="tac-corner-bracket tac-bracket-br"></div>

    <div class="tac-header">
      <div class="tac-badge-group">
        <div class="tac-status-pill">
          <div class="tac-indicator-dot"></div>
          <span>PROTOCOL ACTIVE</span>
        </div>
        <div class="tac-operation-id">${config.missionTitle}</div>
      </div>
      <div class="tac-telemetry-readout">GPS: ${config.dropCoordinates}</div>
    </div>

    <div class="tac-center-stage">
      <div class="tac-radar-housing">
        <div class="tac-radar-ticks"></div>
        <div class="tac-radar-ring"></div>
        <div class="tac-radar-ring-inner"></div>
        <div class="tac-radar-ring-core"></div>
        <div class="tac-radar-sweep-beam"></div>
        <div class="tac-reticle-center">
          <div class="tac-reticle-crosshair"></div>
          <div class="tac-reticle-crosshair-v"></div>
          <svg class="tac-drop-icon" viewBox="0 0 24 24">
            <path d="M12 2L4 7v6c0 5.55 3.84 10.74 8 12 4.16-1.26 8-6.45 8-12V7l-8-5zm0 4.5l5 3.12v4.38c0 3.25-2.14 6.32-5 7.4-2.86-1.08-5-4.15-5-7.4V9.62l5-3.12z"/>
          </svg>
        </div>
      </div>

      <div class="tac-progress-container">
        <div class="tac-progress-stats">
          <div class="tac-stage-tag" id="tac-stage-tag">PHASE 01 / 06</div>
          <div class="tac-percentage-digits">
            <span id="tac-percent-val">0</span><span class="tac-percentage-unit">%</span>
          </div>
        </div>

        <div class="tac-bar-track">
          <div class="tac-bar-fill" id="tac-bar-fill">
            <div class="tac-bar-flare"></div>
          </div>
          <div class="tac-bar-hashmarks"></div>
        </div>

        <div class="tac-stage-title" id="tac-stage-title">INITIALIZING COMBAT DROP UPLINK</div>
        <div class="tac-stage-detail" id="tac-stage-detail">Synchronizing orbital telemetry with island coordinates...</div>
      </div>
    </div>

    <div class="tac-footer">
      <div class="tac-terminal-panel" id="tac-terminal">
        <div class="tac-log-line">> [SYS] Tactical downlink established (256-bit GCM)</div>
      </div>
      <div class="tac-briefing-panel">
        <div class="tac-briefing-title">${config.sectorName}</div>
        <div class="tac-briefing-tip" id="tac-tip">${SURVIVAL_TIPS[0]}</div>
      </div>
    </div>
  `;

  container.append(root);

  const percentVal = root.querySelector('#tac-percent-val') as HTMLElement;
  const barFill = root.querySelector('#tac-bar-fill') as HTMLElement;
  const stageTag = root.querySelector('#tac-stage-tag') as HTMLElement;
  const stageTitle = root.querySelector('#tac-stage-title') as HTMLElement;
  const stageDetail = root.querySelector('#tac-stage-detail') as HTMLElement;
  const terminal = root.querySelector('#tac-terminal') as HTMLElement;
  const tipEl = root.querySelector('#tac-tip') as HTMLElement;

  let currentPercent = 0;
  let tipIndex = 0;
  const tipTimer = typeof window !== 'undefined' ? window.setInterval(() => {
    tipIndex = (tipIndex + 1) % SURVIVAL_TIPS.length;
    if (tipEl) tipEl.textContent = SURVIVAL_TIPS[tipIndex] ?? '';
  }, 4000) : 0;

  const logTelemetry = (message: string): void => {
    const time = new Date().toTimeString().slice(0, 8);
    const line = doc.createElement('div');
    line.className = 'tac-log-line';
    line.textContent = `> [${time}] ${message}`;
    terminal.prepend(line);
    // Keep max 5 lines
    while (terminal.children.length > 5) {
      terminal.lastElementChild?.remove();
    }
  };

  const setProgress = (progress: number, title?: string, detail?: string): void => {
    const clamped = Math.min(1, Math.max(0, progress));
    const nextPercent = Math.round(clamped * 100);

    if (nextPercent !== currentPercent) {
      currentPercent = nextPercent;
      percentVal.textContent = String(currentPercent);
      barFill.style.width = `${currentPercent}%`;

      // Pitch-scaled audio feedback on milestone leaps
      if (currentPercent % 10 === 0) {
        playChirp(600 + currentPercent * 8, 0.04);
      }
    }

    // Compute stage tag
    const stageNum = Math.min(6, Math.max(1, Math.ceil(clamped * 6) || 1));
    stageTag.textContent = `PHASE 0${stageNum} / 06`;

    if (title) stageTitle.textContent = title;
    if (detail) {
      stageDetail.textContent = detail;
      logTelemetry(detail);
    }
  };

  const finish = async (): Promise<void> => {
    setProgress(1, 'DEPLOYMENT AUTHORIZED // DROPPING IN NOW', 'All combat subsystems green. Commencing insertion.');
    playDeployBoom();

    root.style.animation = 'tac-finish-flash 0.75s cubic-bezier(0.2, 0.8, 0.2, 1) forwards';

    return new Promise((resolve) => {
      setTimeout(() => {
        dispose();
        resolve();
      }, 700);
    });
  };

  const dispose = (): void => {
    if (tipTimer) clearInterval(tipTimer);
    if (audioCtx && audioCtx.state !== 'closed') {
      void audioCtx.close();
    }
    root.remove();
  };

  return {
    setProgress,
    logTelemetry,
    finish,
    dispose,
    element: root,
  };
}
