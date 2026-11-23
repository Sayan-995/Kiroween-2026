import React, { useState } from "react";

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
};

const Centered: React.FC<{ readonly children: React.ReactNode }> = ({ children }) => (
  <div style={{ width: "100vw", height: "100vh", display: "flex", alignItems: "center", justifyContent: "center" }}>
    {children}
  </div>
);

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
