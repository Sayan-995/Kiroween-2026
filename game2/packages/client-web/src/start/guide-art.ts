/**
 * The pictures of the player guide: one SVG per stage (320 by 200), with one scene per action. The guide shows the scene
 * of the current action (`gd-on`) and the CSS in `guide-styles.ts` animates it. Fixed markup written here, never text
 * from outside, so it is safe to set as the SVG's content.
 */

/** A stick soldier with a rifle, feet at the origin, facing right. */
const soldier = (extra = ''): string => `
  <g class="gd-fig ${extra}">
    <ellipse class="gd-shadow" cx="0" cy="2" rx="16" ry="3"/>
    <g class="gd-body">
      <g transform="translate(0,-24)">
        <g class="gd-leg gd-leg-a"><path d="M0 0 L2 12 L0 24"/></g>
        <g class="gd-leg gd-leg-b"><path d="M0 0 L-2 12 L0 24"/></g>
      </g>
      <path class="gd-torso" d="M0 -24 L1 -52"/>
      <circle class="gd-head" cx="2" cy="-61" r="8"/>
      <path class="gd-visor" d="M4 -63 h6"/>
      <g class="gd-arms"><path d="M1 -48 L12 -40 L22 -42"/><path class="gd-rifle" d="M6 -41 h30 M10 -41 v6 M30 -43 v-3"/></g>
    </g>
  </g>`;

const ground = '<path class="gd-ground" d="M10 172 H310"/>';
const speedLines = '<g class="gd-speed"><path d="M40 120 h28"/><path d="M30 138 h36"/><path d="M46 156 h24"/></g>';

/** A plain mouse drawing for the look scenes. */
const cursorArrow = '<path class="gd-cursor" d="M0 0 L0 16 L4 12 L7 19 L10 18 L7 11 L12 11 Z"/>';

const ART: Readonly<Record<string, string>> = Object.freeze({
  look: `
    <defs><clipPath id="gd-view-clip"><rect x="40" y="30" width="240" height="130" rx="10"/></clipPath></defs>
    <rect class="gd-screen" x="40" y="30" width="240" height="130" rx="10"/>
    <g clip-path="url(#gd-view-clip)">
      <g class="gd-tilt"><g class="gd-pan">
        <path class="gd-hill gd-hill-far" d="M-120 130 L-80 88 L-40 112 L10 72 L60 110 L110 80 L160 118 L210 70 L260 108 L310 84 L360 116 L410 76 L460 130 Z"/>
        <path class="gd-hill" d="M-120 190 L-60 118 L0 140 L70 108 L140 146 L200 112 L270 142 L330 110 L400 150 L460 120 L460 190 Z"/>
        <g class="gd-tree"><path d="M120 128 l10 -26 l10 26 z"/><path d="M226 120 l8 -20 l8 20 z"/><path d="M-20 126 l9 -22 l9 22 z"/><path d="M330 124 l9 -22 l9 22 z"/></g>
      </g></g>
    </g>
    <g class="gd-cross"><circle cx="160" cy="95" r="9"/><path d="M160 80 v8 M160 102 v8 M145 95 h8 M167 95 h8"/></g>
    <g class="gd-scene" data-scene="look-mouse">
      <g transform="translate(152,168)"><g class="gd-mouse-move">${cursorArrow}</g></g>
      <text class="gd-tag" x="160" y="22">move the mouse</text>
    </g>
    <g class="gd-scene" data-scene="look-arrows">
      <g class="gd-arrow gd-arrow-l"><path d="M22 95 l12 -10 v20 z"/></g>
      <g class="gd-arrow gd-arrow-r"><path d="M298 95 l-12 -10 v20 z"/></g>
      <g class="gd-arrow gd-arrow-u"><path d="M160 14 l-10 10 h20 z"/></g>
      <g class="gd-arrow gd-arrow-d"><path d="M160 186 l-10 -10 h20 z"/></g>
    </g>
    <g class="gd-scene" data-scene="look-esc">
      <rect class="gd-dim" x="40" y="30" width="240" height="130" rx="10"/>
      <g transform="translate(150,84)"><g class="gd-free">${cursorArrow}</g></g>
      <text class="gd-tag gd-tag-big" x="160" y="138">pointer free</text>
    </g>`,

  move: `
    ${ground}
    <g class="gd-scroll"><path class="gd-tuft" d="M20 172 l4 -6 l4 6 M90 172 l4 -7 l4 7 M170 172 l4 -6 l4 6 M250 172 l4 -7 l4 7 M330 172 l4 -6 l4 6 M410 172 l4 -7 l4 7"/></g>
    <g class="gd-scene" data-scene="walk">
      <g transform="translate(160,172)">${soldier('gd-walking')}</g>
      <g class="gd-dirs"><path d="M160 70 v-16 m-6 6 l6 -6 l6 6"/><path d="M118 120 h-16 m6 -6 l-6 6 l6 6"/><path d="M202 120 h16 m-6 -6 l6 6 l-6 6"/></g>
    </g>
    <g class="gd-scene" data-scene="sprint">
      ${speedLines}
      <g transform="translate(170,172)">${soldier('gd-sprinting')}</g>
    </g>
    <g class="gd-scene" data-scene="jump">
      <path class="gd-rock" d="M196 172 q14 -22 30 0 z"/>
      <g transform="translate(150,172)"><g class="gd-hop">${soldier('gd-jumping')}</g></g>
      <path class="gd-arc" d="M150 150 Q200 70 250 150"/>
    </g>`,

  fight: `
    ${ground}
    <g class="gd-target" transform="translate(262,110)"><circle r="26"/><circle r="16"/><circle class="gd-bull" r="6"/><path d="M0 26 v36"/></g>
    <g class="gd-scene" data-scene="fire">
      <g transform="translate(70,172)">${soldier('gd-firing')}</g>
      <g class="gd-flash" transform="translate(108,131)"><path d="M0 0 l14 -6 l-4 6 l4 6 z"/></g>
      <path class="gd-tracer gd-tracer-a" d="M110 131 L256 112"/>
      <path class="gd-tracer gd-tracer-b" d="M110 131 L262 108"/>
      <g class="gd-hit" transform="translate(262,110)"><path d="M-8 -8 l16 16 M8 -8 l-16 16"/></g>
    </g>
    <g class="gd-scene" data-scene="aim">
      <g transform="translate(70,172)">${soldier('gd-aiming')}</g>
      <g transform="translate(262,110)"><g class="gd-scope"><circle r="40"/><path d="M-40 0 h28 M12 0 h28 M0 -40 v28 M0 12 v28"/></g></g>
      <text class="gd-tag" x="262" y="44">steady</text>
    </g>
    <g class="gd-scene" data-scene="reload">
      <g transform="translate(70,172)">${soldier('gd-reloading')}</g>
      <g transform="translate(84,140)"><g class="gd-mag"><rect x="-4" y="0" width="8" height="16" rx="2"/></g></g>
      <g class="gd-pack" transform="translate(170,150)"><rect x="-16" y="-10" width="32" height="20" rx="3"/><path d="M-16 -2 h32"/><text class="gd-plus" x="0" y="-18">+20</text></g>
      <text class="gd-tag" x="70" y="40">50 rounds</text>
    </g>`,

  transform: `
    <g transform="translate(160,100)"><g class="gd-ring">
      <circle class="gd-ring-rim" r="74"/>
      <circle class="gd-ring-hole" r="30"/>
      <g class="gd-wedge gd-wedge-1"><path d="M0 -74 A74 74 0 0 1 64.1 37 L26 15 A30 30 0 0 0 0 -30 Z"/></g>
      <g class="gd-wedge gd-wedge-2"><path d="M64.1 37 A74 74 0 0 1 -64.1 37 L-26 15 A30 30 0 0 0 26 15 Z"/></g>
      <g class="gd-wedge gd-wedge-3"><path d="M-64.1 37 A74 74 0 0 1 0 -74 L0 -30 A30 30 0 0 0 -26 15 Z"/></g>
      <g class="gd-glyph" transform="translate(40,-22)"><path d="M-14 2 q8 -12 14 -2 q6 -10 14 2 q-8 -2 -14 4 q-6 -6 -14 -4 z"/><text x="0" y="22">1</text></g>
      <g class="gd-glyph" transform="translate(0,50)"><path d="M-14 0 q7 -10 14 0 t14 0"/><text x="0" y="16">2</text></g>
      <g class="gd-glyph" transform="translate(-40,-22)"><path d="M-9 8 v-10 q9 -10 18 0 v10 M-5 -4 h10"/><text x="0" y="24">3</text></g>
    </g></g>
    <g class="gd-scene" data-scene="ring-open"><text class="gd-tag gd-tag-big" x="160" y="196">T</text></g>
    <g class="gd-scene" data-scene="ring-pick"><g class="gd-pointer" transform="translate(160,100)"><g class="gd-pointer-dot"><circle r="5"/></g></g></g>
    <g class="gd-scene" data-scene="ring-back"><text class="gd-tag gd-tag-big" x="160" y="196">T  /  Esc</text></g>`,

  animals: `
    ${ground}
    <g class="gd-scene" data-scene="eagle">
      <g class="gd-eagle"><g class="gd-wings"><path d="M0 0 q-20 -18 -42 -6 q20 2 30 12 z"/><path d="M0 0 q20 -18 42 -6 q-20 2 -30 12 z"/></g><path class="gd-bird-body" d="M-6 2 q6 -8 12 0 q-6 10 -12 0 z"/></g>
      <path class="gd-dive-line" d="M90 50 L230 160"/>
      <g class="gd-landing" transform="translate(232,168)"><ellipse rx="14" ry="4"/></g>
    </g>
    <g class="gd-scene" data-scene="snake">
      <g transform="translate(70,166)"><g class="gd-snake"><path class="gd-snake-body" d="M0 0 q12 -10 24 0 t24 0 t24 0"/><circle class="gd-snake-head" cx="76" cy="-2" r="5"/></g></g>
      <g transform="translate(176,168)"><g class="gd-bite-ring"><ellipse rx="12" ry="4"/></g></g>
      <text class="gd-tag" x="176" y="140">hold, aim, release</text>
    </g>
    <g class="gd-scene" data-scene="kong">
      <g class="gd-kong-wrap" transform="translate(80,172)"><g class="gd-kong"><path d="M-16 0 v-20 q0 -22 16 -24 q16 2 16 24 v20 M-16 -26 l-8 18 M16 -26 l8 18"/><circle cx="0" cy="-50" r="9"/></g></g>
      <path class="gd-arc" d="M80 140 Q160 30 240 160"/>
      <g class="gd-slam" transform="translate(240,170)"><ellipse rx="10" ry="3"/><ellipse class="gd-slam-2" rx="10" ry="3"/></g>
    </g>`,

  match: `
    <g class="gd-scene" data-scene="scores">
      <g class="gd-podium"><rect class="gd-p2" x="82" y="110" width="52" height="62"/><rect class="gd-p1" x="134" y="84" width="52" height="88"/><rect class="gd-p3" x="186" y="126" width="52" height="46"/>
      <text x="108" y="150">2</text><text x="160" y="134">1</text><text x="212" y="156">3</text></g>
      <g transform="translate(160,56)"><g class="gd-cup"><path d="M-14 -16 h28 v8 q0 14 -14 16 q-14 -2 -14 -16 z M-4 8 h8 v6 h-8 z M-10 16 h20"/></g></g>
      <path class="gd-ground" d="M60 172 H260"/>
    </g>
    <g class="gd-scene" data-scene="pickups">
      ${ground}
      <g transform="translate(70,172)">${soldier('gd-walking gd-going')}</g>
      <g transform="translate(214,140)"><g class="gd-kit"><rect x="-14" y="-12" width="28" height="22" rx="3"/><path class="gd-cross-red" d="M0 -7 v12 M-6 -1 h12"/><text class="gd-plus" x="0" y="-20">+25</text></g></g>
      <g class="gd-pack" transform="translate(270,150)"><rect x="-14" y="-9" width="28" height="18" rx="3"/><path d="M-14 -1 h28"/></g>
      <text class="gd-tag" x="160" y="30">only you see yours</text>
    </g>
    <g class="gd-scene" data-scene="rematch">
      <g class="gd-clock" transform="translate(160,100)"><circle r="48"/><g class="gd-hand"><path d="M0 0 v-36"/></g><path d="M0 0 h22"/></g>
      <g transform="translate(160,100)"><g class="gd-again"><path d="M-62 -8 a62 62 0 0 1 112 -26 m2 -14 v16 h-16"/></g></g>
      <text class="gd-tag gd-tag-big" x="160" y="186">new game</text>
    </g>`,
});

/** The picture markup of a stage, or an empty picture for an unknown one. */
export function artMarkup(art: string): string {
  return ART[art] ?? '';
}
