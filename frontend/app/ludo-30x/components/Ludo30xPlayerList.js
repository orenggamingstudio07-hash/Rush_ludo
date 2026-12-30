"use client";

import { UserProfileAvatar } from "@/app/components/shared/avatar-picker";
import { formatCoins } from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xEmptyState } from "./Ludo30xStates";

function normalizeAvatarKey(avatarId) {
  const known = new Set(["leo", "maya", "dev", "zara", "sam", "rohan"]);
  if (known.has(avatarId)) return avatarId;
  const match = String(avatarId || "").match(/(\d+)/);
  const pool = ["leo", "maya", "dev", "zara", "sam", "rohan"];
  const idx = match ? (Number(match[1]) - 1) % pool.length : 0;
  return pool[Math.max(0, idx)];
}

export function Ludo30xPlayerList({
  players = [],
  currentUserId = null,
}) {
  if (!players || players.length === 0) {
    return (
      <Ludo30xEmptyState message="No active players seated on this table yet." />
    );
  }

  return (
    <div className="l30x-list" role="list" aria-label="Active table players">
      {players.map((player) => {
        const isYou = currentUserId && player.userId === currentUserId;
        return (
          <div key={player.userId} className="l30x-list-row" role="listitem">
            <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", minWidth: 0 }}>
              <UserProfileAvatar
                avatarId={normalizeAvatarKey(player.avatarId)}
                alt={player.displayName}
                size={28}
              />
              <span style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {player.displayName}{isYou ? " (You)" : ""}
              </span>
            </div>
            <span style={{ color: "#f5d77a", fontWeight: 800, whiteSpace: "nowrap" }}>
              {player.roundStake > 0 ? `${formatCoins(player.roundStake)} bet` : "Watching"}
            </span>
          </div>
        );
      })}
    </div>
  );
}
