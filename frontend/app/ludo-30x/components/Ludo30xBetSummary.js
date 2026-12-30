"use client";

import { formatCoins } from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xBetSummary({
  validation,
  existingRoundStake = 0,
  maxTotalBetPerRound = 25000,
  maxPayoutPerBet = 300000,
}) {
  const totalStake = validation?.totalStake ?? 0;
  const maxEstimated = validation?.maxEstimatedPayout ?? 0;
  const capWouldApply = Boolean(validation?.capWouldApply);

  return (
    <div
      style={{
        padding: "0.55rem 0.65rem",
        borderRadius: "0.75rem",
        background: "rgba(2, 24, 18, 0.84)",
        border: "1px solid rgba(212, 175, 55, 0.3)",
        display: "flex",
        flexDirection: "column",
        gap: "0.3rem",
        fontSize: "0.76rem",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
        <span style={{ color: "#b7d7c9" }}>Slip Stake</span>
        <strong style={{ color: "#ffffff" }}>{formatCoins(totalStake)} coins</strong>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
        <span style={{ color: "#b7d7c9" }}>Round Placed / Cap</span>
        <span style={{ color: "#d7eee4" }}>
          {formatCoins(existingRoundStake)} / {formatCoins(maxTotalBetPerRound)}
        </span>
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
        <span style={{ color: "#b7d7c9" }}>Est. Max Crown Return</span>
        <strong style={{ color: "#f5d77a" }}>
          {formatCoins(maxEstimated)} coins{capWouldApply ? ` (capped at ${formatCoins(maxPayoutPerBet)})` : ""}
        </strong>
      </div>
      {validation && !validation.valid && validation.selections.length > 0 && validation.reason ? (
        <div style={{ color: "#fca5a5", fontWeight: 700, marginTop: "0.15rem" }} role="status">
          {validation.reason}
        </div>
      ) : null}
    </div>
  );
}
