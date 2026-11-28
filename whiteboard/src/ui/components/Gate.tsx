import React, { useState } from "react";

/* ─── styles ─────────────────────────────────────────────── */
const panelStyle: React.CSSProperties = {
  width: 380,
  padding: 24,
  backgroundColor: "#ffffff",
  borderRadius: 14,
  border: "1px solid #e2e8f0",
  boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.1)",
  display: "flex",
  flexDirection: "column",
  gap: 12,
  userSelect: "text",
  position: "relative",
  zIndex: 1,
};

/* ─── floating keyframe injection ───────────────────────── */
const injectKeyframes = (() => {
  let injected = false;
  return () => {
    if (injected) return;
    injected = true;
    const style = document.createElement("style");
    style.textContent = `
      @keyframes wbFloat {
        0%,100% { transform: translateY(0px) rotate(0deg); }
        33%      { transform: translateY(-8px) rotate(2deg); }
        66%      { transform: translateY(5px) rotate(-2deg); }
      }
      @keyframes wbFloatR {
        0%,100% { transform: translateY(0px) rotate(0deg); }
        33%      { transform: translateY(6px) rotate(-3deg); }
        66%      { transform: translateY(-7px) rotate(3deg); }
      }
      @keyframes wbPulse {
        0%,100% { opacity: 0.10; }
        50%      { opacity: 0.18; }
      }
    `;
    document.head.appendChild(style);
  };
})();

/* ─── individual svg shapes ─────────────────────────────── */
const BookSVG = () => (
  <svg width="68" height="52" viewBox="0 0 68 52" fill="none">
    {/* left page */}
    <path d="M4 6 C4 6 32 2 34 4 L34 48 C32 46 4 50 4 50 Z"
      stroke="#94a3b8" strokeWidth="1.5" fill="none" strokeLinejoin="round"/>
    {/* right page */}
    <path d="M64 6 C64 6 36 2 34 4 L34 48 C36 46 64 50 64 50 Z"
      stroke="#94a3b8" strokeWidth="1.5" fill="none" strokeLinejoin="round"/>
    {/* spine */}
    <line x1="34" y1="4" x2="34" y2="48" stroke="#94a3b8" strokeWidth="1.5"/>
    {/* text lines – left */}
    <line x1="10" y1="15" x2="28" y2="13" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="10" y1="21" x2="28" y2="19" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="10" y1="27" x2="28" y2="25" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="10" y1="33" x2="28" y2="31" stroke="#cbd5e1" strokeWidth="1"/>
    {/* text lines – right */}
    <line x1="40" y1="13" x2="58" y2="15" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="40" y1="19" x2="58" y2="21" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="40" y1="25" x2="58" y2="27" stroke="#cbd5e1" strokeWidth="1"/>
    <line x1="40" y1="31" x2="58" y2="33" stroke="#cbd5e1" strokeWidth="1"/>
  </svg>
);

const LightningBoltSVG = () => (
  <svg width="32" height="52" viewBox="0 0 32 52" fill="none">
    <polygon
      points="22,2 6,28 16,28 10,50 28,22 18,22"
      stroke="#93c5fd" strokeWidth="1.8" fill="none" strokeLinejoin="round"
    />
  </svg>
);

const SquiggleSVG = () => (
  <svg width="90" height="28" viewBox="0 0 90 28" fill="none">
    <path
      d="M4 14 Q14 4 24 14 Q34 24 44 14 Q54 4 64 14 Q74 24 84 14"
      stroke="#bfdbfe" strokeWidth="2" fill="none" strokeLinecap="round"
    />
  </svg>
);

const DotGridSVG = () => (
  <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
    {[0,1,2,3].flatMap(row =>
      [0,1,2,3].map(col => (
        <circle
          key={`${row}-${col}`}
          cx={8 + col * 16} cy={8 + row * 16} r="2"
          fill="#cbd5e1"
        />
      ))
    )}
  </svg>
);

const TriangleSVG = () => (
  <svg width="52" height="46" viewBox="0 0 52 46" fill="none">
    <polygon
      points="26,3 50,43 2,43"
      stroke="#a5b4fc" strokeWidth="1.8" fill="none" strokeLinejoin="round"
    />
  </svg>
);

const CircleRingSVG = () => (
  <svg width="58" height="58" viewBox="0 0 58 58" fill="none">
    <circle cx="29" cy="29" r="22" stroke="#bae6fd" strokeWidth="1.8" fill="none"/>
    <circle cx="29" cy="29" r="13" stroke="#e2e8f0" strokeWidth="1.2" fill="none" strokeDasharray="4 3"/>
  </svg>
);

const StarSVG = () => (
  <svg width="38" height="38" viewBox="0 0 38 38" fill="none">
    <path
      d="M19 3 L22 15 L34 15 L24 23 L27 35 L19 28 L11 35 L14 23 L4 15 L16 15 Z"
      stroke="#fcd34d" strokeWidth="1.5" fill="none" strokeLinejoin="round"
    />
  </svg>
);

const SpiralSVG = () => (
  <svg width="56" height="56" viewBox="0 0 56 56" fill="none">
    <path
      d="M28 28 Q38 18 38 28 Q38 42 24 42 Q10 42 10 28 Q10 12 28 12 Q46 12 46 28"
      stroke="#c4b5fd" strokeWidth="1.8" fill="none" strokeLinecap="round"
    />
  </svg>
);

const PencilSVG = () => (
  <svg width="44" height="44" viewBox="0 0 44 44" fill="none">
    <rect x="8" y="6" width="12" height="30" rx="2"
      transform="rotate(35 8 6)"
      stroke="#94a3b8" strokeWidth="1.5" fill="none"/>
    <polygon
      points="22,32 29,39 25,42"
      stroke="#94a3b8" strokeWidth="1.5" fill="none" strokeLinejoin="round"
    />
    <line x1="8" y1="10" x2="20" y2="10"
      transform="rotate(35 8 6)"
      stroke="#cbd5e1" strokeWidth="1"/>
  </svg>
);

const CrossSVG = () => (
  <svg width="30" height="30" viewBox="0 0 30 30" fill="none">
    <line x1="15" y1="3" x2="15" y2="27" stroke="#86efac" strokeWidth="2" strokeLinecap="round"/>
    <line x1="3" y1="15" x2="27" y2="15" stroke="#86efac" strokeWidth="2" strokeLinecap="round"/>
  </svg>
);

const WaveSVG = () => (
  <svg width="100" height="30" viewBox="0 0 100 30" fill="none">
    <path
      d="M2 20 Q12 6 22 20 Q32 34 42 20 Q52 6 62 20 Q72 34 82 20 Q92 6 98 14"
      stroke="#e2e8f0" strokeWidth="2" fill="none" strokeLinecap="round"
    />
  </svg>
);

const HexagonSVG = () => (
  <svg width="52" height="58" viewBox="0 0 52 58" fill="none">
    <polygon
      points="26,3 49,15.5 49,42.5 26,55 3,42.5 3,15.5"
      stroke="#bfdbfe" strokeWidth="1.8" fill="none" strokeLinejoin="round"
    />
  </svg>
);

/* ─── decoration spec type ───────────────────────────────── */
interface DecoSpec {
  el: React.ReactElement;
  top?: number | string;
  bottom?: number | string;
  left?: number | string;
  right?: number | string;
  opacity: number;
  animation: string;
}

/* ─── background decorations layer ──────────────────────── */
const BackgroundDecorations: React.FC = () => {
  // Call side-effect once on first render
  React.useEffect(injectKeyframes, []);

  const decorations: DecoSpec[] = [
    // top-left cluster
    { el: <BookSVG />,       top: "4%",  left: "3%",   opacity: 0.93, animation: "wbFloat 7s ease-in-out infinite" },
    { el: <SquiggleSVG />,   top: "12%", left: "7%",   opacity: 0.92, animation: "wbFloatR 9s ease-in-out infinite" },
    { el: <CrossSVG />,      top: "20%", left: "2%",   opacity: 0.94, animation: "wbFloat 11s ease-in-out infinite 1s" },

    // top-right cluster
    { el: <LightningBoltSVG />, top: "3%",  right: "5%",  opacity: 0.95, animation: "wbFloatR 8s ease-in-out infinite" },
    { el: <CircleRingSVG />, top: "8%",  right: "2%",  opacity: 0.92, animation: "wbFloat 10s ease-in-out infinite 2s" },
    { el: <StarSVG />,       top: "18%", right: "7%",  opacity: 0.93, animation: "wbPulse 6s ease-in-out infinite" },

    // mid-left
    { el: <DotGridSVG />,    top: "38%", left: "2%",   opacity: 0.94, animation: "wbFloat 12s ease-in-out infinite 0.5s" },
    { el: <WaveSVG />,       top: "52%", left: "1%",   opacity: 0.91, animation: "wbFloatR 8s ease-in-out infinite 1.5s" },

    // mid-right
    { el: <TriangleSVG />,   top: "35%", right: "3%",  opacity: 0.92, animation: "wbFloat 9s ease-in-out infinite 3s" },
    { el: <SpiralSVG />,     top: "50%", right: "2%",  opacity: 0.93, animation: "wbFloatR 11s ease-in-out infinite" },

    // bottom-left cluster
    { el: <HexagonSVG />,    bottom: "8%",  left: "4%", opacity: 0.92, animation: "wbFloat 10s ease-in-out infinite 2s" },
    { el: <PencilSVG />,     bottom: "16%", left: "2%", opacity: 0.93, animation: "wbFloatR 7s ease-in-out infinite" },
    { el: <SquiggleSVG />,   bottom: "4%",  left: "12%",opacity: 0.90, animation: "wbPulse 9s ease-in-out infinite" },

    // bottom-right cluster
    { el: <BookSVG />,       bottom: "5%",  right: "5%", opacity: 0.92, animation: "wbFloatR 8s ease-in-out infinite 1s" },
    { el: <StarSVG />,       bottom: "14%", right: "3%", opacity: 0.94, animation: "wbFloat 6s ease-in-out infinite" },
    { el: <LightningBoltSVG />, bottom: "22%", right: "8%", opacity: 0.91, animation: "wbPulse 10s ease-in-out infinite 2s" },

    // scattered mid-area (not too close to center card)
    { el: <CrossSVG />,      top: "28%", left: "18%",  opacity: 0.89, animation: "wbFloatR 13s ease-in-out infinite" },
    { el: <DotGridSVG />,    top: "65%", right: "16%", opacity: 0.80, animation: "wbFloat 14s ease-in-out infinite 1s" },
    { el: <CircleRingSVG />, bottom: "30%", left: "13%", opacity: 0.99, animation: "wbPulse 11s ease-in-out infinite 3s" },
    { el: <WaveSVG />,       top: "75%", right: "14%", opacity: 0.89, animation: "wbFloatR 12s ease-in-out infinite 2s" },
  ];

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        pointerEvents: "none",
        overflow: "hidden",
      }}
      aria-hidden="true"
    >
      {decorations.map((d, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            top: d.top,
            bottom: d.bottom,
            left: d.left,
            right: d.right,
            opacity: d.opacity,
            animation: d.animation,
            lineHeight: 0,
          }}
        >
          {d.el}
        </div>
      ))}
    </div>
  );
};

/* ─── centered wrapper ───────────────────────────────────── */
const Centered: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <div style={{ width: "100vw", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center", position: "relative", backgroundColor: "#f8fafc" }}>
    <BackgroundDecorations />
    {children}
  </div>
);

/* ─── name prompt ────────────────────────────────────────── */
export const NamePrompt: React.FC<{ readonly onSubmit: (name: string) => void }> = ({ onSubmit }) => {
  const [name, setName] = useState("");
  const trimmed = name.trim();
  return (
    <Centered>
      <form
        style={panelStyle}
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onSubmit(trimmed);
        }}
      >
        <h1 style={{ fontSize: 18, color: "#0f172a" }}>Join the whiteboard</h1>
        <label htmlFor="wb-name" style={{ fontSize: 13, color: "#475569", fontWeight: 600 }}>
          Your name
        </label>
        <input
          id="wb-name"
          autoFocus
          maxLength={32}
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={{ padding: "8px 10px", fontSize: 14, borderRadius: 6, border: "1px solid #cbd5e1" }}
        />
        <button
          type="submit"
          disabled={!trimmed}
          style={{
            padding: "8px 12px",
            borderRadius: 6,
            border: "none",
            backgroundColor: trimmed ? "#3b82f6" : "#cbd5e1",
            color: "#ffffff",
            fontWeight: 600,
            cursor: trimmed ? "pointer" : "not-allowed",
          }}
        >
          Continue
        </button>
      </form>
    </Centered>
  );
};

/* ─── notice ─────────────────────────────────────────────── */
export const Notice: React.FC<{ readonly title: string; readonly message: string }> = ({ title, message }) => (
  <Centered>
    <div role="alert" style={panelStyle}>
      <h1 style={{ fontSize: 18, color: "#0f172a" }}>{title}</h1>
      <p style={{ fontSize: 14, color: "#475569" }}>{message}</p>
      <div style={{ display: "flex", gap: 16 }}>
        <a href={window.location.href} style={{ fontSize: 14, color: "#2563eb", fontWeight: 600 }}>
          Try again
        </a>
        <a href={window.location.pathname} style={{ fontSize: 14, color: "#2563eb", fontWeight: 600 }}>
          Create a new canvas
        </a>
      </div>
    </div>
  </Centered>
);
