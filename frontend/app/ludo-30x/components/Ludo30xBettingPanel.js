"use client";

import {
  formatCoins,
  LUDO30X_COLORS,
  normalizeBetRecord,
  ZONE_COLOR_META,
  ZONE_NEIGHBORS,
} from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xChipSelector } from "./Ludo30xChipSelector";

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
  canRebet = false,
  betFeedback = null,
  autoRollActive = false,
  autoRollRemaining = 0,
  betHistoryCount = 0,
  onSelectZone = () => {},
  onSelectChip = () => {},
  onAddStakeToColor = () => {},
  onClearSlip = () => {},
  onRebet = () => {},
  onPlaceBet = () => {},
  onOpenAutoRoll = () => {},
  onOpenActivity = () => {},
}) {
  const isRoundOpen = round?.status === "BETTING_OPEN";
  const isTableEnabled = Boolean(config?.enabled);
  const controlsDisabled = !isTableEnabled || !isRoundOpen || placingBet;

  const placedNormalized = (yourBets ?? []).map(normalizeBetRecord).filter(Boolean);
  const placedByColor = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
  let roundPlacedTotal = 0;
  for (const bet of placedNormalized) {
    if (bet.status !== "PLACED") continue;
    for (const sel of bet.selections) {
      placedByColor[sel.color] = (placedByColor[sel.color] ?? 0) + sel.stakeCoins;
      roundPlacedTotal += sel.stakeCoins;
    }
  }

  const totalStake = validation?.totalStake ?? 0;
  const maxEstimated = validation?.maxEstimatedPayout ?? 0;
  const canSubmit = !controlsDisabled && Boolean(validation?.valid);
  const showRebet = totalStake === 0 && canRebet && !controlsDisabled;
  const activeNeighborHint = selectedZone && ZONE_NEIGHBORS[selectedZone];

  return (
    <section className="l30x-card l30x-betting-card" aria-label="Single Screen Betting Controls">
      {/* Row 1: Casino-styled 6 Chips */}
      <Ludo30xChipSelector
        chips={config?.chipValues}
        selectedChip={selectedChip}
        disabled={controlsDisabled}
        onSelectChip={onSelectChip}
      />

      {/* Row 2: Tinted Glossy 4 Color Bet Pads */}
      <div className="l30x-color-grid">
        {LUDO30X_COLORS.map((color) => {
          const meta = ZONE_COLOR_META[color];
          const pending = Number(pendingStakes?.[color] ?? 0);
          const placed = Number(placedByColor[color] ?? 0);
          const isActive = pending > 0 || placed > 0 || selectedZone === color;

          return (
            <button
              key={color}
              type="button"
              className={`l30x-color-btn tone-${color} ${pending > 0 ? "has-pending" : ""} ${isActive ? "is-active" : ""}`.trim()}
              disabled={controlsDisabled}
              onClick={() => {
                onSelectZone(color);
                onAddStakeToColor(color, selectedChip);
              }}
              aria-label={`${meta.shortLabel} bet button`}
            >
              <span className="l30x-color-btn-top">
                <span className={`l30x-zone-dot dot-${color}`} />
                <span>{meta.shortLabel}</span>
              </span>
              <span className="l30x-color-btn-sub">
                {pending > 0
                  ? `+${formatCoins(pending)}`
                  : placed > 0
                    ? `✓ ${formatCoins(placed)}`
                    : `+${formatCoins(selectedChip)}`}
              </span>
            </button>
          );
        })}
      </div>

      {/* Live status / confirmed round bets / selected-color payout hint */}
      <div className="l30x-micro-status" role="status">
        {betFeedback?.message ? (
          <span
            className={
              betFeedback.type === "error"
                ? "is-error-text"
                : betFeedback.type === "success"
                  ? "is-success-text"
                  : "is-info-text"
            }
          >
            {betFeedback.message}
          </span>
        ) : validation && !validation.valid && validation.selections.length > 0 && validation.reason ? (
          <span className="is-error-text">{validation.reason}</span>
        ) : availableBalance !== null && availableBalance < (config?.minBet ?? 10) ? (
          <span className="is-error-text">Balance below min bet ({formatCoins(config?.minBet ?? 10)})</span>
        ) : totalStake > 0 ? (
          <span>
            Slip: <strong>{formatCoins(totalStake)}</strong> · Max 30X:{" "}
            <strong style={{ color: "#f5d77a" }}>{formatCoins(maxEstimated)}</strong>
            {roundPlacedTotal > 0 ? ` · Live: ${formatCoins(roundPlacedTotal)}` : ""}
          </span>
        ) : roundPlacedTotal > 0 ? (
          <span className="is-success-text">
            Live this round:{" "}
            {LUDO30X_COLORS.filter((c) => placedByColor[c] > 0)
              .map((c) => `${c} ${formatCoins(placedByColor[c])}`)
              .join(" · ")}
          </span>
        ) : activeNeighborHint ? (
          <span>
            <strong>{selectedZone}</strong> wins 1.1x–30X · {activeNeighborHint.vertical}/{activeNeighborHint.horizontal} = Arm bonus
          </span>
        ) : null}
      </div>

      {/* Row 3: Clear or Rebet + Primary Place Bet CTA + Mobile Quick Drawers */}
      <div className="l30x-action-row">
        {showRebet ? (
          <button
            type="button"
            className="l30x-secondary-btn l30x-compact-btn l30x-rebet-btn"
            onClick={onRebet}
            aria-label="Repeat last round bet"
            title="Load your last round selections"
          >
            ↺ Rebet
          </button>
        ) : (
          <button
            type="button"
            className="l30x-secondary-btn l30x-compact-btn"
            disabled={placingBet || totalStake === 0}
            onClick={onClearSlip}
            aria-label="Clear pending bet slip"
          >
            Clear
          </button>
        )}

        <button
          type="button"
          className={`l30x-primary-btn ${canSubmit ? "is-ready" : ""}`.trim()}
          disabled={!canSubmit}
          onClick={onPlaceBet}
        >
          {placingBet
            ? "Placing..."
            : canRetryTimeout
              ? `Retry (${formatCoins(totalStake)})`
              : !isRoundOpen
                ? "Wait Next Round"
                : totalStake > 0
                  ? `Place Bet · ${formatCoins(totalStake)}`
                  : "Tap Color to Bet"}
        </button>

        <button
          type="button"
          className={`l30x-secondary-btn l30x-compact-btn l30x-mobile-only ${autoRollActive ? "is-auto-on" : ""}`.trim()}
          onClick={onOpenAutoRoll}
          aria-label="Auto Roll settings"
          title="Auto Roll"
        >
          {autoRollActive ? `⚡${autoRollRemaining}` : "⚡Auto"}
        </button>

        <button
          type="button"
          className="l30x-secondary-btn l30x-compact-btn l30x-mobile-only"
          onClick={onOpenActivity}
          aria-label="Bets, rounds and players"
          title="History & Players"
        >
          📜{betHistoryCount > 0 ? betHistoryCount : ""}
        </button>
      </div>
    </section>
  );
}
