"use client";

import {
  formatCoins,
  formatMultiplierFromBps,
  formatOutcomeLabel,
  formatSignedCoins,
  normalizeBetRecord,
} from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xEmptyState } from "./Ludo30xStates";

export function Ludo30xBetHistory({
  items = [],
  loading = false,
  error = null,
  onRetry = () => {},
}) {
  if (loading) {
    return <Ludo30xEmptyState message="Loading your LUDO 30X bet history..." />;
  }

  if (error) {
    return (
      <div className="l30x-banner is-error" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <span>{error}</span>
        <button type="button" className="l30x-secondary-btn" onClick={onRetry}>
          Retry
        </button>
      </div>
    );
  }

  const normalized = (items ?? []).map(normalizeBetRecord).filter(Boolean);
  if (normalized.length === 0) {
    return <Ludo30xEmptyState message="You have not placed any LUDO 30X bets yet." />;
  }

  return (
    <div className="l30x-list" role="list" aria-label="My Bet History">
      {normalized.map((bet) => {
        const profitColor =
          bet.status !== "SETTLED"
            ? "#fde68a"
            : bet.netProfit > 0
              ? "#86efac"
              : bet.netProfit === 0
                ? "#93c5fd"
                : "#fca5a5";

        return (
          <div key={bet.betId} className="l30x-list-row" role="listitem" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.3rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: "0.5rem" }}>
              <strong style={{ color: "#fff7d6" }}>Round #{bet.roundNumber}</strong>
              <span style={{ fontSize: "0.7rem", color: "#9dc5b5" }}>{bet.status}</span>
            </div>

            <div style={{ fontSize: "0.74rem", color: "#d7eee4" }}>
              {bet.selections
                .map((sel) => {
                  const reason = sel.outcomeCode
                    ? ` → ${formatOutcomeLabel(sel.outcomeCode)}`
                    : sel.multiplierBps !== null
                      ? ` (${formatMultiplierFromBps(sel.multiplierBps)})`
                      : "";
                  return `${sel.color} ${formatCoins(sel.stakeCoins)}${reason}`;
                })
                .join(" · ")}
            </div>

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.74rem", color: "#b7d7c9" }}>
              <span>
                Stake: <strong>{formatCoins(bet.totalStake)}</strong>
                {bet.status === "SETTLED" ? ` · Gross: ${formatCoins(bet.totalPayout)}` : ""}
                {bet.capApplied ? " (300k Cap)" : ""}
              </span>
              <strong style={{ color: profitColor }}>
                {bet.status === "SETTLED"
                  ? formatSignedCoins(bet.netProfit)
                  : bet.status === "VOID_REFUNDED"
                    ? `+${formatCoins(bet.totalStake)} Refund`
                    : "Pending"}
              </strong>
            </div>
          </div>
        );
      })}
    </div>
  );
}
