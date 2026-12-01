/**
 * The stylesheet of the player guide: the card, the stage transitions, the lit keys on the keyboard picture and the
 * action moments of the stage pictures. It uses the entrance theme's colours and fonts (its `--ent-*` variables).
 * Animations run only for the shown scene (`gd-on`, or the picture's `data-scene`) and stop for reduced motion.
 */
export const GUIDE_CSS = `
.gd-overlay {
  position: fixed;
  inset: 0;
  z-index: 32;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2vh 2vw;
  background: radial-gradient(circle at 50% 45%, rgba(8,24,20,0.72), rgba(3,9,8,0.9));
  opacity: 0;
  transition: opacity 320ms ease;
}
.gd-overlay.gd-open { opacity: 1; }
.gd-card {
  width: min(1000px, 96vw);
  max-height: 96vh;
  /* The plate's frame (::before/::after) covers only the visible box, so the card must not scroll; .gd-stage does. */
  overflow: visible;
  display: flex;
  flex-direction: column;
  gap: 12px;
  color: var(--ent-bone);
  font: clamp(13px, 0.35vw + 10px, 16px) var(--ent-text);
  transform: translateY(18px) scale(0.97);
  transition: transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.gd-open .gd-card { transform: none; }
.gd-top { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.gd-count { color: var(--ent-muted); font: 600 0.8em var(--ent-display); letter-spacing: 0.14em; text-transform: uppercase; }
.gd-top .ent-close { margin-left: auto; }
.gd-pips { display: flex; gap: 8px; }
.gd-pip {
  flex: 1;
  height: 6px;
  border: 0;
  padding: 0;
  cursor: pointer;
  background: rgba(239,230,207,0.14);
  clip-path: polygon(4px 0, 100% 0, calc(100% - 4px) 100%, 0 100%);
  transition: background 300ms ease, filter 300ms ease;
}
.gd-pip.gd-done { background: var(--ent-gold-deep); }
.gd-pip.gd-now { background: var(--ent-gold-bright); filter: var(--ent-glow); }
.gd-pip:focus-visible { outline: 1px solid var(--ent-gold-bright); outline-offset: 3px; }

/* Only the stage scrolls when space is short; the side padding leaves room for the shown step's shift and focus ring. */
.gd-stage {
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  margin-inline: -8px;
  padding-inline: 8px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scrollbar-width: thin;
  scrollbar-color: var(--ent-gold) rgba(6,16,13,0.8);
  transition: opacity 240ms ease, transform 240ms ease;
}
.gd-stage.gd-exit-l { opacity: 0; transform: translateX(-48px); }
.gd-stage.gd-exit-r { opacity: 0; transform: translateX(48px); }
.gd-stage.gd-enter-r { opacity: 0; transform: translateX(48px); transition: none; }
.gd-stage.gd-enter-l { opacity: 0; transform: translateX(-48px); transition: none; }
.gd-title { margin: 0; font: 700 clamp(20px, 2.2vw, 30px) var(--ent-display); letter-spacing: 0.1em; text-transform: uppercase; color: var(--ent-gold-bright); }
.gd-lead { margin: -6px 0 0; color: var(--ent-muted); }
.gd-body { display: grid; grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr); gap: 16px; align-items: stretch; }
@media (max-width: 760px) { .gd-body { grid-template-columns: 1fr; } }

.gd-art {
  width: 100%;
  height: auto;
  max-height: 34vh;
  aspect-ratio: 320 / 200;
  background: radial-gradient(circle at 50% 30%, rgba(30,70,58,0.55), rgba(6,16,13,0.85));
  border: 1px solid rgba(201,162,90,0.35);
  border-radius: 10px;
  overflow: hidden;
}
.gd-steps { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; list-style: none; }
.gd-step {
  position: relative;
  display: grid;
  grid-template-columns: 2em 1fr;
  gap: 10px;
  width: 100%;
  padding: 10px 12px 12px;
  border: 1px solid rgba(201,162,90,0.25);
  border-radius: 8px;
  background: rgba(10,26,22,0.7);
  color: var(--ent-bone);
  font: inherit;
  text-align: left;
  cursor: pointer;
  overflow: hidden;
  opacity: 0.62;
  animation: gd-rise 420ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
  transition: opacity 260ms ease, border-color 260ms ease, background 260ms ease, transform 260ms ease;
}
.gd-step:nth-child(2) { animation-delay: 90ms; }
.gd-step:nth-child(3) { animation-delay: 180ms; }
.gd-step:hover { opacity: 0.85; }
.gd-step.gd-now { opacity: 1; border-color: var(--ent-gold-bright); background: rgba(40,58,34,0.85); transform: translateX(4px); }
.gd-step:focus-visible { outline: 1px solid var(--ent-gold-bright); outline-offset: 2px; }
.gd-step-no { display: grid; place-items: center; width: 1.8em; height: 1.8em; border: 1px solid var(--ent-gold); border-radius: 50%; color: var(--ent-gold); font: 700 0.85em var(--ent-display); }
.gd-step.gd-now .gd-step-no { background: var(--ent-gold-fill); color: #1c160b; border-color: var(--ent-gold-bright); }
.gd-step-head { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font: 700 0.95em var(--ent-display); letter-spacing: 0.06em; text-transform: uppercase; }
.gd-step-text { margin-top: 4px; font-size: 0.92em; line-height: 1.4; color: rgba(239,230,207,0.9); }
.gd-cap {
  display: inline-grid;
  place-items: center;
  min-width: 1.7em;
  padding: 1px 6px;
  border: 1px solid rgba(239,230,207,0.5);
  border-bottom-width: 3px;
  border-radius: 4px;
  background: rgba(20,30,28,0.9);
  font: 700 0.78em ui-monospace, monospace;
  letter-spacing: 0;
  text-transform: none;
}
.gd-hold { color: var(--ent-gold); font-size: 0.7em; letter-spacing: 0.12em; }
.gd-step-bar { position: absolute; left: 0; bottom: 0; height: 3px; width: 100%; background: var(--ent-gold-bright); transform: scaleX(0); transform-origin: left; }
.gd-step.gd-now .gd-step-bar { animation: gd-fill var(--gd-step-ms, 4200ms) linear both; }

.gd-inputs { display: flex; gap: 18px; align-items: center; justify-content: center; }
/* Sized by height so the whole card (stage, keyboard and buttons) fits a laptop screen without scrolling. */
.gd-keyboard { flex: 0 1 auto; min-width: 0; width: min(100%, calc(26vh * 516 / 177)); height: auto; aspect-ratio: 516 / 177; filter: drop-shadow(0 6px 14px rgba(0,0,0,0.45)); }
.gd-mouse { flex: 0 0 auto; width: auto; height: min(20vh, 120px); aspect-ratio: 60 / 92; }
.gk-key { fill: rgba(246,214,138,0); stroke: rgba(246,214,138,0); stroke-width: 1.6; transform-box: fill-box; transform-origin: center; transition: fill 260ms ease, stroke 260ms ease; }
.gk-key.gk-on { fill: rgba(246,214,138,0.42); stroke: #f6d68a; filter: drop-shadow(0 0 3px rgba(246,214,138,0.95)); animation: gk-press 1.3s ease-in-out infinite; animation-delay: var(--gk-delay, 0s); }
.gk-key.gk-hold { animation: gk-hold 1.6s ease-in-out infinite; }
.gm-body { fill: rgba(20,30,28,0.95); stroke: rgba(239,230,207,0.55); stroke-width: 2; }
.gm-part { fill: rgba(239,230,207,0.08); stroke: rgba(239,230,207,0.55); stroke-width: 1.5; transition: fill 260ms ease, stroke 260ms ease; }
.gm-arrows path { fill: none; stroke: rgba(239,230,207,0.25); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; transition: stroke 260ms ease; }
.gm-on .gm-part.gm-lit { fill: rgba(246,214,138,0.55); stroke: #f6d68a; animation: gm-click 1.2s ease-in-out infinite; }
.gm-on.gm-hold .gm-part.gm-lit { animation: gk-hold 1.6s ease-in-out infinite; }
.gm-on .gm-arrows.gm-lit path { stroke: #f6d68a; animation: gm-nudge 1.6s ease-in-out infinite; }

.gd-foot { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.gd-keys-hint { margin-right: auto; color: var(--ent-muted); font-size: 0.75em; }

@keyframes gd-rise { from { opacity: 0; transform: translateY(14px); } }
@keyframes gd-fill { from { transform: scaleX(0); } to { transform: scaleX(1); } }
@keyframes gk-press { 0%, 55%, 100% { transform: scale(1); } 20% { transform: scale(0.84); fill: rgba(246,214,138,0.75); } }
@keyframes gk-hold { 0%, 100% { fill: rgba(246,214,138,0.35); } 50% { fill: rgba(246,214,138,0.7); } }
@keyframes gm-click { 0%, 55%, 100% { fill: rgba(246,214,138,0.4); } 20% { fill: rgba(246,214,138,0.9); } }
@keyframes gm-nudge { 0%, 100% { transform: translate(0, 0); } 25% { transform: translate(-2px, 0); } 75% { transform: translate(2px, 0); } }

/* The pictures. */
.gd-art path, .gd-art circle, .gd-art ellipse, .gd-art rect { stroke-linecap: round; stroke-linejoin: round; }
.gd-art text { font: 700 12px var(--ent-display); letter-spacing: 0.1em; text-anchor: middle; fill: var(--ent-gold-bright); stroke: none; text-transform: uppercase; }
.gd-tag-big { font-size: 15px; }
.gd-scene { opacity: 0; transform: translateY(8px); transition: opacity 420ms ease, transform 420ms ease; }
.gd-scene.gd-on { opacity: 1; transform: none; }
.gd-fig path, .gd-fig circle { fill: none; stroke: var(--ent-bone); stroke-width: 3; }
.gd-fig .gd-head { fill: var(--ent-pine); }
.gd-fig .gd-visor { stroke: var(--ent-gold-bright); stroke-width: 2.4; }
.gd-fig .gd-rifle { stroke: var(--ent-gold); stroke-width: 3.4; }
.gd-shadow { fill: rgba(0,0,0,0.35); stroke: none; }
.gd-leg, .gd-body, .gd-arms, .gd-scope, .gd-ring, .gd-cup, .gd-again, .gd-kit, .gd-wings, .gd-kong, .gd-slam ellipse, .gd-p1, .gd-p2, .gd-p3, .gd-free { transform-box: fill-box; }
.gd-leg { transform-origin: top center; }
.gd-body { transform-origin: bottom center; }
.gd-arms { transform-origin: left center; }
.gd-ground { stroke: rgba(239,230,207,0.3); stroke-width: 2; fill: none; }
.gd-tuft, .gd-dirs path, .gd-speed path, .gd-arc, .gd-dive-line { fill: none; stroke: rgba(239,230,207,0.35); stroke-width: 2; }
.gd-dirs path { stroke: var(--ent-gold); stroke-width: 2.5; }
.gd-arc, .gd-dive-line { stroke: rgba(246,214,138,0.55); stroke-dasharray: 5 6; }
.gd-rock { fill: rgba(239,230,207,0.18); stroke: rgba(239,230,207,0.4); stroke-width: 2; }

.gd-screen { fill: rgba(70,130,150,0.22); stroke: rgba(239,230,207,0.45); stroke-width: 2; }
.gd-hill { fill: rgba(20,60,44,0.95); stroke: rgba(239,230,207,0.25); stroke-width: 1.5; }
.gd-hill-far { fill: rgba(40,90,80,0.7); }
.gd-tree path { fill: rgba(12,40,28,1); stroke: rgba(239,230,207,0.2); stroke-width: 1; }
.gd-cross circle, .gd-cross path { fill: none; stroke: var(--ent-gold-bright); stroke-width: 2; }
.gd-cursor { fill: var(--ent-bone); stroke: #10201c; stroke-width: 1.2; }
.gd-arrow path { fill: rgba(246,214,138,0.2); stroke: rgba(246,214,138,0.5); stroke-width: 1.5; }
.gd-dim { fill: rgba(0,0,0,0.45); stroke: none; }

.gd-target circle, .gd-target path { fill: none; stroke: rgba(239,230,207,0.55); stroke-width: 2.5; }
.gd-target .gd-bull { fill: rgba(230,80,60,0.8); stroke: none; }
.gd-flash path { fill: #ffe39a; stroke: #ffb84d; stroke-width: 1; }
.gd-tracer { fill: none; stroke: #ffe39a; stroke-width: 2; stroke-dasharray: 18 400; stroke-dashoffset: 18; }
.gd-hit path { fill: none; stroke: #ff6a4d; stroke-width: 3; }
.gd-scope circle, .gd-scope path { fill: none; stroke: var(--ent-gold-bright); stroke-width: 2; }
.gd-scope { transform-origin: center; }
.gd-mag rect { fill: var(--ent-gold); stroke: none; }
.gd-pack rect { fill: #4f5a2a; stroke: #f2c230; stroke-width: 1.5; }
.gd-pack path { stroke: #f2c230; stroke-width: 3; fill: none; }
.gd-plus { fill: #8fe3a8 !important; }

.gd-ring-rim, .gd-ring-hole { fill: none; stroke: rgba(150,230,175,0.5); stroke-width: 2; }
.gd-ring { transform-origin: center; }
.gd-wedge path { fill: rgba(60,130,80,0.12); stroke: rgba(150,210,170,0.35); stroke-width: 1.5; transition: fill 200ms ease; }
.gd-glyph path { fill: none; stroke: #9fe8b8; stroke-width: 2.4; }
.gd-glyph text { fill: #caffdd; font-size: 11px; }
.gd-pointer-dot circle { fill: #caffdd; stroke: none; }

.gd-wings path, .gd-bird-body { fill: var(--ent-bone); stroke: none; }
.gd-wings { transform-origin: center; }
.gd-landing ellipse, .gd-bite-ring ellipse, .gd-slam ellipse { fill: none; stroke: #ff7a4d; stroke-width: 2; }
.gd-snake-body { fill: none; stroke: #9fd47a; stroke-width: 7; }
.gd-snake-head { fill: #9fd47a; stroke: none; }
.gd-kong path, .gd-kong circle { fill: rgba(60,48,40,0.95); stroke: var(--ent-bone); stroke-width: 2.5; }
.gd-kong { transform-origin: bottom center; }
.gd-slam ellipse { transform-origin: center; opacity: 0; }

.gd-podium rect { fill: rgba(201,162,90,0.25); stroke: var(--ent-gold); stroke-width: 2; transform-origin: bottom center; }
.gd-podium .gd-p1 { fill: rgba(246,214,138,0.4); }
.gd-podium text { font-size: 18px; }
.gd-cup path { fill: rgba(246,214,138,0.35); stroke: var(--ent-gold-bright); stroke-width: 2; }
.gd-cup { transform-origin: center; }
.gd-kit rect { fill: #f4f4f0; stroke: none; }
.gd-cross-red { stroke: #d8141c; stroke-width: 3.5; fill: none; }
.gd-kit { transform-origin: center; }
.gd-clock circle, .gd-clock path { fill: none; stroke: var(--ent-bone); stroke-width: 2.5; }
.gd-hand { transform-box: fill-box; transform-origin: bottom center; }
.gd-bite-ring { transform-box: fill-box; transform-origin: center; }
.gd-again path { fill: none; stroke: var(--ent-gold-bright); stroke-width: 3; }
.gd-again { transform-origin: center; }

/* Look around. */
.gd-art[data-scene="look-mouse"] .gd-pan { animation: gd-pan 3.2s ease-in-out infinite; }
.gd-on .gd-mouse-move { animation: gd-mouse 3.2s ease-in-out infinite; }
.gd-art[data-scene="look-arrows"] .gd-pan { animation: gd-pan-arrows 4s ease-in-out infinite; }
.gd-art[data-scene="look-arrows"] .gd-tilt { animation: gd-tilt-arrows 4s ease-in-out infinite; }
.gd-on .gd-arrow { opacity: 0.25; animation: gd-arrow 4s ease-in-out infinite; }
.gd-on .gd-arrow-r { animation-delay: -3s; }
.gd-on .gd-arrow-u { animation-delay: -2s; }
.gd-on .gd-arrow-d { animation-delay: -1s; }
.gd-art[data-scene="look-esc"] .gd-cross { opacity: 0.2; transition: opacity 300ms ease; }
.gd-on .gd-free { animation: gd-float 2.4s ease-in-out infinite; }
@keyframes gd-pan { 0%, 100% { transform: translateX(-50px); } 50% { transform: translateX(50px); } }
@keyframes gd-mouse { 0%, 100% { transform: translateX(-34px); } 50% { transform: translateX(34px); } }
@keyframes gd-pan-arrows { 0%, 100% { transform: translateX(0); } 12% { transform: translateX(60px); } 37% { transform: translateX(-60px); } 50%, 62% { transform: translateX(0); } }
@keyframes gd-tilt-arrows { 0%, 50% { transform: translateY(0); } 62% { transform: translateY(26px); } 87% { transform: translateY(-26px); } 100% { transform: translateY(0); } }
@keyframes gd-arrow { 0%, 25%, 100% { opacity: 0.25; } 6%, 18% { opacity: 1; } }
@keyframes gd-float { 0%, 100% { transform: translate(0, 0); } 50% { transform: translate(10px, -8px); } }

/* Move. */
.gd-art[data-scene="walk"] .gd-scroll { animation: gd-scroll 2.4s linear infinite; }
.gd-art[data-scene="sprint"] .gd-scroll { animation: gd-scroll 0.9s linear infinite; }
.gd-on .gd-walking .gd-leg-a { animation: gd-step 0.7s ease-in-out infinite alternate; }
.gd-on .gd-walking .gd-leg-b { animation: gd-step 0.7s ease-in-out infinite alternate-reverse; }
.gd-on .gd-sprinting .gd-leg-a { animation: gd-stride 0.34s ease-in-out infinite alternate; }
.gd-on .gd-sprinting .gd-leg-b { animation: gd-stride 0.34s ease-in-out infinite alternate-reverse; }
.gd-on .gd-sprinting .gd-body { transform: rotate(12deg); }
.gd-on .gd-sprinting .gd-arms { transform: rotate(28deg); }
.gd-on .gd-speed path { animation: gd-speed 0.5s linear infinite; }
.gd-on .gd-speed path:nth-child(2) { animation-delay: -0.2s; }
.gd-on .gd-speed path:nth-child(3) { animation-delay: -0.35s; }
.gd-on .gd-dirs path { animation: gd-blink 1.4s ease-in-out infinite; }
.gd-on .gd-dirs path:nth-child(2) { animation-delay: -0.45s; }
.gd-on .gd-dirs path:nth-child(3) { animation-delay: -0.9s; }
.gd-on .gd-hop { animation: gd-hop 1.9s cubic-bezier(0.4, 0, 0.6, 1) infinite; }
.gd-on .gd-jumping .gd-leg-a { animation: gd-tuck 1.9s ease-in-out infinite; }
.gd-on .gd-jumping .gd-leg-b { animation: gd-tuck 1.9s ease-in-out infinite reverse; }
.gd-on .gd-arc { animation: gd-dash 1.9s linear infinite; }
@keyframes gd-scroll { from { transform: translateX(0); } to { transform: translateX(-80px); } }
@keyframes gd-step { from { transform: rotate(-22deg); } to { transform: rotate(22deg); } }
@keyframes gd-stride { from { transform: rotate(-36deg); } to { transform: rotate(36deg); } }
@keyframes gd-speed { from { transform: translateX(30px); opacity: 0; } 40% { opacity: 1; } to { transform: translateX(-40px); opacity: 0; } }
@keyframes gd-blink { 0%, 100% { opacity: 0.25; } 50% { opacity: 1; } }
@keyframes gd-hop { 0%, 12% { transform: translate(0, 0); } 50% { transform: translate(50px, -66px); } 86%, 100% { transform: translate(100px, 0); } }
@keyframes gd-tuck { 0%, 12%, 86%, 100% { transform: rotate(0); } 50% { transform: rotate(30deg); } }
@keyframes gd-dash { to { stroke-dashoffset: -44; } }

/* Fight. */
.gd-on .gd-flash { animation: gd-flash 0.3s steps(1) infinite; }
.gd-on .gd-tracer { animation: gd-tracer 0.6s linear infinite; }
.gd-on .gd-tracer-b { animation-delay: -0.3s; }
.gd-on .gd-hit { animation: gd-flash 0.3s steps(1) infinite; animation-delay: -0.12s; }
.gd-on .gd-firing .gd-arms { animation: gd-recoil 0.3s ease-out infinite; }
.gd-on .gd-scope { animation: gd-zoom 2.6s cubic-bezier(0.2, 0.8, 0.2, 1) infinite; }
.gd-on .gd-aiming .gd-arms { transform: rotate(-4deg); }
.gd-on .gd-mag { animation: gd-mag 2.6s ease-in-out infinite; }
.gd-on .gd-pack { animation: gd-blink 2.6s ease-in-out infinite; }
.gd-on .gd-plus { animation: gd-up 2.6s ease-out infinite; }
@keyframes gd-flash { 0% { opacity: 1; } 50% { opacity: 0; } }
@keyframes gd-tracer { from { stroke-dashoffset: 18; } to { stroke-dashoffset: -180; } }
@keyframes gd-recoil { 0% { transform: translateX(-3px); } 100% { transform: translateX(0); } }
@keyframes gd-zoom { 0% { transform: scale(1.9); opacity: 0; } 30%, 85% { transform: scale(1); opacity: 1; } 100% { transform: scale(1); opacity: 0; } }
@keyframes gd-mag { 0%, 10% { transform: translateY(0); opacity: 1; } 35% { transform: translateY(26px); opacity: 0; } 55% { transform: translateY(26px); opacity: 0; } 75%, 100% { transform: translateY(0); opacity: 1; } }
@keyframes gd-up { 0% { transform: translateY(6px); opacity: 0; } 30% { opacity: 1; } 80% { transform: translateY(-8px); opacity: 1; } 100% { opacity: 0; } }

/* Transform. */
.gd-art[data-scene="ring-open"] .gd-ring { animation: gd-ring-open 3s cubic-bezier(0.2, 0.8, 0.2, 1) infinite; }
.gd-art[data-scene="ring-back"] .gd-ring { animation: gd-ring-close 3s cubic-bezier(0.6, 0, 0.4, 1) infinite; }
.gd-art[data-scene="ring-pick"] .gd-wedge-1 path { animation: gd-wedge 3.6s steps(1) infinite; }
.gd-art[data-scene="ring-pick"] .gd-wedge-2 path { animation: gd-wedge 3.6s steps(1) infinite; animation-delay: -2.4s; }
.gd-art[data-scene="ring-pick"] .gd-wedge-3 path { animation: gd-wedge 3.6s steps(1) infinite; animation-delay: -1.2s; }
.gd-on .gd-pointer-dot { animation: gd-point 3.6s ease-in-out infinite; }
.gd-art[data-scene="ring-open"] .gd-wedge-1 path { fill: rgba(70,205,125,0.3); stroke: #caffdd; }
@keyframes gd-ring-open { 0% { transform: scale(0.1) rotate(-120deg); opacity: 0; } 35%, 85% { transform: none; opacity: 1; } 100% { transform: none; opacity: 0; } }
@keyframes gd-ring-close { 0%, 30% { transform: none; opacity: 1; } 65% { transform: scale(0.1) rotate(120deg); opacity: 0; } 100% { transform: scale(0.1); opacity: 0; } }
@keyframes gd-wedge { 0% { fill: rgba(70,205,125,0.45); stroke: #caffdd; } 33.3% { fill: rgba(60,130,80,0.12); stroke: rgba(150,210,170,0.35); } }
@keyframes gd-point { 0%, 28% { transform: translate(45px, -26px); } 33%, 61% { transform: translate(0, 52px); } 66%, 95% { transform: translate(-45px, -26px); } 100% { transform: translate(45px, -26px); } }

/* Animal powers. */
.gd-on .gd-eagle { animation: gd-eagle 3.6s ease-in-out infinite; }
.gd-on .gd-wings { animation: gd-flap 0.45s ease-in-out infinite alternate; }
.gd-on .gd-dive-line, .gd-on .gd-landing { animation: gd-blink 3.6s ease-in-out infinite; }
.gd-on .gd-snake { animation: gd-strike 3.4s cubic-bezier(0.5, 0, 0.2, 1) infinite; }
.gd-on .gd-bite-ring { animation: gd-aim 3.4s ease-in-out infinite; }
.gd-on .gd-kong { animation: gd-leap 3s ease-in-out infinite; }
.gd-art[data-scene="kong"] .gd-arc { animation: gd-dash 1.5s linear infinite; }
.gd-on .gd-slam ellipse { animation: gd-slam 3s ease-out infinite; }
.gd-on .gd-slam .gd-slam-2 { animation-delay: 0.15s; }
@keyframes gd-eagle { 0% { transform: translate(40px, 60px); } 40% { transform: translate(120px, 44px); } 55% { transform: translate(110px, 52px) rotate(30deg); } 80% { transform: translate(228px, 150px) rotate(40deg); } 100% { transform: translate(260px, 60px); } }
@keyframes gd-flap { from { transform: scaleY(1); } to { transform: scaleY(-0.4); } }
@keyframes gd-strike { 0%, 55% { transform: translateX(0); } 66% { transform: translateX(96px); } 80% { transform: translateX(96px); } 100% { transform: translateX(0); } }
@keyframes gd-aim { 0% { transform: translateX(-60px); opacity: 0.4; } 50% { transform: translateX(0); opacity: 1; } 66% { opacity: 1; transform: scale(1.4); } 80%, 100% { opacity: 0; } }
@keyframes gd-leap { 0%, 10% { transform: translate(0, 0) scaleY(1); } 25% { transform: translate(0, 0) scaleY(0.78); } 50% { transform: translate(80px, -96px) scaleY(1.05); } 72% { transform: translate(160px, 0) scaleY(0.85); } 85%, 100% { transform: translate(160px, 0) scaleY(1); } }
@keyframes gd-slam { 0%, 70% { transform: scale(1); opacity: 0; } 72% { opacity: 1; } 100% { transform: scale(4.5); opacity: 0; } }

/* In a match. */
.gd-on .gd-p2 { animation: gd-grow 3.2s ease-out infinite; animation-delay: 0.15s; }
.gd-on .gd-p1 { animation: gd-grow 3.2s ease-out infinite; animation-delay: 0.3s; }
.gd-on .gd-p3 { animation: gd-grow 3.2s ease-out infinite; }
.gd-on .gd-cup { animation: gd-cup 3.2s ease-in-out infinite; }
.gd-on .gd-going { animation: gd-go 3.4s ease-in-out infinite; }
.gd-on .gd-kit { animation: gd-bob 1.2s ease-in-out infinite alternate; }
.gd-on .gd-kit .gd-plus { animation: gd-up 3.4s ease-out infinite; animation-delay: 1.4s; }
.gd-on .gd-hand { animation: gd-tick 2.4s linear infinite; }
.gd-on .gd-again { animation: gd-turn 2.4s cubic-bezier(0.5, 0, 0.5, 1) infinite; }
@keyframes gd-grow { 0% { transform: scaleY(0); } 30%, 100% { transform: scaleY(1); } }
@keyframes gd-cup { 0%, 30% { transform: translateY(-30px); opacity: 0; } 45% { transform: translateY(4px); opacity: 1; } 55%, 100% { transform: translateY(0); opacity: 1; } }
@keyframes gd-go { 0%, 10% { transform: translateX(0); } 55%, 100% { transform: translateX(130px); } }
@keyframes gd-bob { from { transform: translateY(-3px); } to { transform: translateY(3px); } }
@keyframes gd-tick { to { transform: rotate(360deg); } }
@keyframes gd-turn { 0% { transform: rotate(0); } 60%, 100% { transform: rotate(360deg); } }

@media (prefers-reduced-motion: reduce) {
  .gd-overlay, .gd-card, .gd-stage, .gd-step, .gd-scene { transition: none !important; }
  .gd-overlay *, .gd-overlay *::before, .gd-overlay *::after { animation: none !important; }
}
`;

const STYLE_ID = 'player-guide-style';

/** Adds the guide's stylesheet once (and refreshes its text after a dev-server reload). */
export function installGuideStyles(doc: Document): void {
  const existing = doc.getElementById(STYLE_ID);
  const style = existing ?? doc.createElement('style');
  if (style.textContent !== GUIDE_CSS) style.textContent = GUIDE_CSS;
  if (existing === null) {
    style.id = STYLE_ID;
    (doc.head ?? doc.documentElement).append(style);
  }
}
