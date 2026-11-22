import React, { useEffect, useRef, useState } from "react";

export interface ShareDialogProps {
  readonly links: { readonly editor: string; readonly viewer: string };
  readonly onClose: () => void;
}

const LinkRow: React.FC<{ readonly id: string; readonly title: string; readonly hint: string; readonly url: string }> = ({
  id,
  title,
  hint,
  url,
}) => {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the field is selectable, so the link can still be copied by hand.
      (document.getElementById(id) as HTMLInputElement | null)?.select();
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <label htmlFor={id} style={{ fontSize: 13, fontWeight: 600, color: "#1e293b" }}>
        {title}
      </label>
      <span style={{ fontSize: 12, color: "#64748b" }}>{hint}</span>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id={id}
          readOnly
          value={url}
          onFocus={(e) => e.target.select()}
          style={{ flex: 1, padding: "8px 10px", fontSize: 12, borderRadius: 8, border: "1px solid #cbd5e1", color: "#334155" }}
        />
        <button
          type="button"
          onClick={() => void copy()}
          style={{
            padding: "8px 14px",
            borderRadius: 8,
            border: "none",
            backgroundColor: copied ? "#2f9e44" : "#6965db",
            color: "#ffffff",
            fontWeight: 600,
            fontSize: 13,
            cursor: "pointer",
            minWidth: 88,
          }}
        >
          {copied ? "✓ Copied" : "Copy link"}
        </button>
      </div>
    </div>
  );
};

/** Host-only dialog with the two invite links, opened from the Share button. */
export const ShareDialog: React.FC<ShareDialogProps> = ({ links, onClose }) => {
  // Registered once: re-registering on every render would drop the listener mid-event when another Escape
  // handler re-renders the board first, and the dialog would not close.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed",
        inset: 0,
        backgroundColor: "rgba(15, 23, 42, 0.35)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 300,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wb-share-title"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 480,
          padding: 24,
          backgroundColor: "#ffffff",
          borderRadius: 14,
          boxShadow: "0 20px 25px -5px rgba(0, 0, 0, 0.15)",
          display: "flex",
          flexDirection: "column",
          gap: 18,
          userSelect: "text",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 id="wb-share-title" style={{ fontSize: 18, color: "#1e1e1e" }}>
            Live collaboration
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{ border: "none", background: "none", fontSize: 18, color: "#94a3b8", cursor: "pointer" }}
          >
            ✕
          </button>
        </div>
        <p style={{ fontSize: 13, color: "#475569" }}>
          Invite people to this canvas. Anyone with a link joins straight away; you stay the host.
        </p>
        <LinkRow id="wb-share-editor" title="Can edit" hint="They can draw, move and change shapes." url={links.editor} />
        <LinkRow id="wb-share-viewer" title="Can view" hint="They see changes live but cannot edit." url={links.viewer} />
      </div>
    </div>
  );
};
