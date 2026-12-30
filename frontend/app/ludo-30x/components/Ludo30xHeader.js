"use client";

import { CoinChipIcon } from "@/app/components/shared/header-bar";
import { UserProfileAvatar, useSelectedProfileAvatar } from "@/app/components/shared/avatar-picker";
import { formatCoins } from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xHeader({
  playerName = "Guest",
  walletBalance = null,
  muted = false,
  onToggleMute = () => {},
  onBack = () => {},
}) {
  const [selectedAvatarId] = useSelectedProfileAvatar();

  return (
    <header className="l30x-header">
      <div className="l30x-header-left">
        <button
          type="button"
          className="l30x-icon-btn"
          onClick={onBack}
          aria-label="Back to Rush Ludo home"
        >
          <span aria-hidden="true">←</span>
          <span className="l30x-back-label">Back</span>
        </button>

        <div className="l30x-brand">
          <span className="l30x-brand-crown" aria-hidden="true">
            <svg viewBox="0 0 24 20" width="18" height="15">
              <path
                d="M3 16L1 5l6 5 5-8 5 8 6-5-2 11H3z"
                fill="#f5d77a"
                stroke="#fff4be"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <h1 className="l30x-brand-title">LUDO 30X</h1>
        </div>
      </div>

      <div className="l30x-header-right">
        <div className="l30x-wallet-pill" aria-label="Wallet balance">
          <CoinChipIcon />
          <span>{walletBalance === null ? "—" : formatCoins(walletBalance)}</span>
        </div>

        <button
          type="button"
          className="l30x-icon-btn"
          onClick={onToggleMute}
          aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
          title={muted ? "Sound muted" : "Sound enabled"}
        >
          <span aria-hidden="true">{muted ? "🔇" : "🔊"}</span>
        </button>

        <div className="l30x-avatar-badge" title={playerName}>
          <UserProfileAvatar
            avatarId={selectedAvatarId}
            alt={playerName}
            size={28}
          />
          <span className="l30x-avatar-name">{playerName}</span>
        </div>
      </div>
    </header>
  );
}
