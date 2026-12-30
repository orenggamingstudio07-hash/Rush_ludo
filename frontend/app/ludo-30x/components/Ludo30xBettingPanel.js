"use client";

import {
  formatCoins,
  LUDO30X_COLORS,
  normalizeBetRecord,
  ZONE_COLOR_META,
} from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xChipSelector } from "./Ludo30xChipSelector";
import { Ludo30xBetSummary } from "./Ludo30xBetSummary";

export function Ludo30xBettingPanel({
  config,
  round = null,
  availableBalance = null,
  selectedZone = "RED",
  selectedChip = 100,
  pendingStakes = {},
  yourBets = [],
  validation,
  placingBet = false,
  canRetryTimeout = false,
  betFeedback = null, // { type: "error" | "success" | "info", message: string }
  onSelectZone = () => {},
  onSelectChip = () => {},
  onAddStakeToColor = () => {},
  onClearColor = () => {},
  onClearSlip = () => {},
  onPlaceBet = () => {},
}) {
  const isRoundOpen = round?.status === "BETTING_OPEN";
  const isTableEnabled = Boolean(config?.enabled);
  const controlsDisabled = !isTableEnabled || !isRoundOpen || placingBet;

  const placedNormalized = (yourBets ?? []).map(normalizeBetRecord).filter(Boolean);
  const existingRoundStake = placedNormalized
    .filter((b) => b.status === "PLACED")
    .reduce((acc, b) => acc + b.totalStake, 0);

  const placedByColor = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
  for (const bet of placedNormalized) {
    if (bet.status !== "PLACED") continue;
    for (const sel of bet.selections) {
      placedByColor[sel.color] = (placedByColor[sel.color] ?? 0) + sel.stakeCoins;
    }
  }

  const canSubmit = !controlsDisabled && Boolean(validation?.valid);

  return (
    <section className="l30x-card" aria-label="Betting Controls" style={{ display: "flex", flexDirection: "column", gap: "0.7rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <h2 className="l30x-card-title">Place Bet</h2>
        <span style={{ fontSize: "0.72rem", color: isRoundOpen ? "#7ef7c5" : "#fde68a", fontWeight: 700 }}>
          {!isTableEnabled
            ? "Table Disabled"
            : isRoundOpen
              ? "Tap zone to add chip"
              : "Betting Closed"}
        </span>
      </div>

      <Ludo30xChipSelector
        chips={config?.chipValues}
        selectedChip={selectedChip}
        disabled={controlsDisabled}
        onSelectChip={onSelectChip}
      />

      {/* Four Zone Selectors */}
      <div className="l30x-color-grid">
        {LUDO30X_COLORS.map((color) => {
          const meta = ZONE_COLOR_META[color];
          const pending = Number(pendingStakes?.[color] ?? 0);
          const placed = Number(placedByColor[color] ?? 0);
          const isActive = pending > 0 || selectedZone === color;

          return (
            <div key={color} style={{ display: "flex", gap: "0.3rem", alignItems: "stretch" }}>
              <button
                type="button"
                className={`l30x-color-btn ${isActive ? "is-active" : ""}`.trim()}
                style={{ flex: 1, borderLeft: `4px solid ${meta.accent}` }}
                disabled={controlsDisabled}
                onClick={() => {
                  onSelectZone(color);
                  onAddStakeToColor(color, selectedChip);
                }}
              >
                <span className="l30x-color-btn-top">
                  <span>{meta.shortLabel}</span>
                  <span>+{formatCoins(selectedChip)}</span>
                </span>
                <span className="l30x-color-btn-sub">
                  {pending > 0 ? `Slip: ${formatCoins(pending)}` : "Tap to bet"}
                  {placed > 0 ? ` · Live: ${formatCoins(placed)}` : ""}
                </span>
              </button>

              {pending > 0 ? (
                <button
                  type="button"
                  className="l30x-secondary-btn"
                  style={{ padding: "0 0.55rem", minWidth: "44px" }}
                  disabled={controlsDisabled}
                  onClick={() => onClearColor(color)}
                  aria-label={`Clear ${color} pending stake`}
                  title={`Clear ${color}`}
                >
                  ✕
                </button>
              ) : null}
            </div>
          );
        })}
      </div>

      <Ludo30xBetSummary
        validation={validation}
        existingRoundStake={existingRoundStake}
        maxTotalBetPerRound={config?.maxTotalBetPerRound ?? 25000}
        maxPayoutPerBet={config?.maxPayoutPerBet ?? 300000}
      />

      {betFeedback?.message ? (
        <div
          className={`l30x-banner ${
            betFeedback.type === "error"
              ? "is-error"
              : betFeedback.type === "success"
                ? "is-success"
                : "is-info"
          }`.trim()}
          role="status"
        >
          {betFeedback.message}
        </div>
      ) : null}

      <div className="l30x-action-row">
        <button
          type="button"
          className="l30x-secondary-btn"
          disabled={placingBet || (validation?.totalStake ?? 0) === 0}
          onClick={onClearSlip}
        >
          Clear
        </button>
        <button
          type="button"
          className="l30x-primary-btn"
          disabled={!canSubmit}
          onClick={onPlaceBet}
        >
          {placingBet
            ? "Placing Bet..."
            : canRetryTimeout
              ? `Retry Safe (${formatCoins(validation?.totalStake ?? 0)})`
              : !isRoundOpen
                ? "Waiting for Next Round"
                : validation?.totalStake > 0
                  ? `Place Bet · ${formatCoins(validation.totalStake)} coins`
                  : "Select Zone & Chip"}
        </button>
      </div>

      {availableBalance !== null && availableBalance < (config?.minBet ?? 10) ? (
        <div className="l30x-banner is-error">
          Balance below minimum bet ({formatCoins(config?.minBet ?? 10)} coins).
        </div>
      ) : null}

      {placedNormalized.length > 0 ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.35rem", marginTop: "0.15rem" }}>
          <span className="l30x-card-title" style={{ fontSize: "0.72rem" }}>Confirmed Round Bets</span>
          {placedNormalized.map((bet) => (
            <div key={bet.betId} className="l30x-list-row">
              <div>
                <div style={{ fontWeight: 800, color: "#fff7d6" }}>
                  {bet.selections.map((s) => `${s.color} ${formatCoins(s.stakeCoins)}`).join(" · ")}
                </div>
                <div style={{ fontSize: "0.68rem", color: "#9dc5b5" }}>
                  {bet.isAutoRoll ? "Auto Roll" : "Manual"} · {bet.status}
                </div>
              </div>
              <strong style={{ color: "#f5d77a" }}>{formatCoins(bet.totalStake)}</strong>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}
