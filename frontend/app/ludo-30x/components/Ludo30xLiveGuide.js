"use client";

import {
  formatCoins,
  ZONE_COLOR_META,
  ZONE_NEIGHBORS,
} from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xLiveGuide({
  selectedZone = "RED",
  sampleStake = 100,
}) {
  const safeZone = ZONE_NEIGHBORS[selectedZone] ? selectedZone : "RED";
  const neighbors = ZONE_NEIGHBORS[safeZone];
  const meta = ZONE_COLOR_META[safeZone];
  const stake = Math.max(10, Math.trunc(Number(sampleStake) || 100));

  const calc = (bps) => formatCoins(Math.min(300000, Math.floor((stake * bps) / 10000)));

  return (
    <div className="l30x-live-guide" aria-label="Live Payout Guide">
      <div className="l30x-guide-banner">
        <span>
          If you bet <strong style={{ color: "#fff7d6" }}>{formatCoins(stake)}</strong> on{" "}
          <strong style={{ color: meta.accent }}>{safeZone}</strong>:
        </span>
        <span className="l30x-guide-note">Pawns don&apos;t move · 1 Color + 2 Dice roll</span>
      </div>

      <div className="l30x-guide-rows">
        <div className="l30x-guide-row is-crown">
          <div>
            <strong>👑 {safeZone} Wins + 6 &amp; 6</strong>
            <span>Jackpot Crown</span>
          </div>
          <span className="l30x-guide-pay">30X → {calc(300000)}</span>
        </div>

        <div className="l30x-guide-row is-win">
          <div>
            <strong>🎯 {safeZone} Wins (Same Color)</strong>
            <span>Doubles or sum ≥ 8 = 2.0x · Sum ≤ 7 = 1.1x</span>
          </div>
          <span className="l30x-guide-pay">{calc(11000)} – {calc(20000)}</span>
        </div>

        <div className="l30x-guide-row">
          <div>
            <strong>🟩 {neighbors.vertical} Wins (Top/Bot Arm)</strong>
            <span>2/12 = 2.0x · 9–11 = 1.1x · 6/8 = ⭐ Back</span>
          </div>
          <span className="l30x-guide-pay">0 – {calc(20000)}</span>
        </div>

        <div className="l30x-guide-row">
          <div>
            <strong>⬜ {neighbors.horizontal} Wins (Side Arm)</strong>
            <span>11–12 = 2.0x · 9–10 = 1.1x · 7–8 = 0.9x · 4–6 = 0.5x</span>
          </div>
          <span className="l30x-guide-pay">0 – {calc(20000)}</span>
        </div>

        <div className="l30x-guide-row is-zero">
          <div>
            <strong>↘ {neighbors.opposite} Wins (Opposite)</strong>
            <span>No payout on opposite corner</span>
          </div>
          <span className="l30x-guide-pay is-zero">0 coins</span>
        </div>
      </div>
    </div>
  );
}
