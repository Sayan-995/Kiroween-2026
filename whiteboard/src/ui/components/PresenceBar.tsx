import React from "react";
import type { PeerPresence } from "../../client/whiteboard-client.js";

export interface PresenceBarProps {
  readonly localActor: string;
  readonly localColor: string;
  readonly peers: ReadonlyMap<string, PeerPresence>;
  readonly connectionState: string;
}

export const PresenceBar: React.FC<PresenceBarProps> = ({
  localActor,
  localColor,
  peers,
  connectionState,
}) => {
  const now = Date.now();

  // Filter peers active within last 10 seconds
  const activePeers = Array.from(peers.values()).filter(
    (p) => now - p.lastSeen < 10000 && p.actor !== localActor
  );

  const totalOnline = activePeers.length + 1;

  const getInitials = (name: string): string => {
    const parts = name.split(/[-_ ]/);
    if (parts.length >= 2 && parts[0] && parts[1]) {
      return (parts[0][0]! + parts[1][0]!).toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  };

  return (
    <div
      style={{
        position: "absolute",
        top: 16,
        right: 16,
        display: "flex",
        alignItems: "center",
        gap: 8,
        backgroundColor: "#ffffff",
        padding: "6px 12px",
        borderRadius: 24,
        boxShadow: "0 4px 16px rgba(0, 0, 0, 0.08), 0 1px 3px rgba(0, 0, 0, 0.05)",
        zIndex: 100,
        border: "1px solid #e2e8f0",
      }}
    >
      {/* Online count pill */}
      <span style={{ fontSize: 12, fontWeight: 600, color: "#64748b" }}>
        👥 {totalOnline}
      </span>

      {/* Avatar stack */}
      <div style={{ display: "flex", alignItems: "center", marginRight: 4 }}>
        {/* Local user avatar */}
        <div
          title={`${localActor} (You) - ${connectionState}`}
          style={{
            position: "relative",
            width: 28,
            height: 28,
            borderRadius: "50%",
            backgroundColor: localColor,
            color: "#ffffff",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            fontSize: 11,
            fontWeight: 700,
            border: "2px solid #ffffff",
            marginLeft: -4,
          }}
        >
          {getInitials(localActor)}
          <span
            style={{
              position: "absolute",
              bottom: -1,
              right: -1,
              width: 8,
              height: 8,
              borderRadius: "50%",
              backgroundColor: connectionState === "joined" ? "#10b981" : "#f59e0b",
              border: "1.5px solid #ffffff",
            }}
          />
        </div>

        {/* Peers avatars */}
        {activePeers.slice(0, 4).map((peer) => {
          const color = peer.color || "#8b5cf6";
          const isIdle = now - peer.lastSeen > 3500;

          return (
            <div
              key={peer.actor}
              title={`${peer.actor} ${isIdle ? "(Idle)" : "(Active)"}`}
              style={{
                width: 28,
                height: 28,
                borderRadius: "50%",
                backgroundColor: color,
                color: "#ffffff",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 11,
                fontWeight: 700,
                border: "2px solid #ffffff",
                marginLeft: -6,
                opacity: isIdle ? 0.6 : 1.0,
                transition: "opacity 0.2s ease",
              }}
            >
              {getInitials(peer.actor)}
            </div>
          );
        })}

        {activePeers.length > 4 && (
          <div
            title={`${activePeers.length - 4} more users`}
            style={{
              width: 28,
              height: 28,
              borderRadius: "50%",
              backgroundColor: "#94a3b8",
              color: "#ffffff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 10,
              fontWeight: 700,
              border: "2px solid #ffffff",
              marginLeft: -6,
            }}
          >
            +{activePeers.length - 4}
          </div>
        )}
      </div>
    </div>
  );
};
