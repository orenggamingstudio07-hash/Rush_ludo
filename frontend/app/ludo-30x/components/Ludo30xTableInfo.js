"use client";

import { ROUND_STATUS_LABELS } from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xTableInfo({
  round = null,
  activePlayersCount = 0,
  countdownSeconds = null,
  wsStatus = "disconnected",
  recentResults = [],
  onOpenActivity = () => {},
}) {
  const status = round?.status ?? null;
  const statusLabel = ROUND_STATUS_LABELS[status] ?? "Waiting";
  const isBettingOpen = status === "BETTING_OPEN";
  const isRollStage = status === "BETTING_LOCKED" || status === "ROLLING";
  const isResultStage = status === "SETTLING" || status === "RESULT" || status === "COMPLETED";
  const urgent = isBettingOpen && countdownSeconds !== null && countdownSeconds <= 4;
  const compactRecent = (recentResults ?? []).slice(0, 7);

  return (
    <section className="l30x-card l30x-table-card" aria-label="Round and Recent Status">
      <div className="l30x-table-bar">
        <div className="l30x-table-meta">
          <div className="l30x-round-line">
            <span className="l30x-round-num">
              {round?.roundNumber ? `#${round.roundNumber}` : "—"}
            </span>

            {/* 3-Step Live Stage Stepper */}
            <div className="l30x-stepper" aria-label="Current game step">
              <span className={`l30x-step-chip ${isBettingOpen ? "is-bet" : ""}`.trim()}>
                1. Bet
              </span>
              <span className="l30x-step-arrow" aria-hidden="true">›</span>
              <span className={`l30x-step-chip ${isRollStage ? "is-roll" : ""}`.trim()}>
                2. Roll
              </span>
              <span className="l30x-step-arrow" aria-hidden="true">›</span>
              <span className={`l30x-step-chip ${isResultStage ? "is-result" : ""}`.trim()}>
                3. Payout
              </span>
            </div>

            <span
              className={`l30x-ws-dot is-${wsStatus}`}
              title={`Realtime: ${wsStatus} · ${activePlayersCount} active`}
            >
              {activePlayersCount} online
            </span>
          </div>

          <div className="l30x-inline-recent" aria-label="Last rounds">
            {compactRecent.length > 0 ? (
              compactRecent.map((item, idx) => (
                <button
                  key={`${item.roundNumber}-${idx}`}
                  type="button"
                  className="l30x-mini-dot-btn"
                  onClick={onOpenActivity}
                  title={`Round #${item.roundNumber}: ${item.winningZone} (${item.dice1}+${item.dice2})${item.crownTriggered ? " CROWN 30X" : ""}`}
                >
                  <span className={`l30x-zone-dot dot-${item.winningZone}`} />
                  {item.crownTriggered ? <span className="l30x-mini-crown">👑</span> : null}
                </button>
              ))
            ) : (
              <span style={{ fontSize: "0.68rem", color: "#9dc5b5" }}>Recent: waiting...</span>
            )}
          </div>
        </div>

        <div className={`l30x-countdown-box ${urgent ? "is-urgent" : ""}`.trim()}>
          <span className="l30x-countdown-label">
            {isBettingOpen ? "TIMER" : "PHASE"}
          </span>
          <span className="l30x-countdown-value">
            {isBettingOpen && countdownSeconds !== null
              ? `${countdownSeconds}s`
              : status === "BETTING_LOCKED"
                ? "Locked"
                : status === "ROLLING"
                  ? "Rolling"
                  : status === "SETTLING"
                    ? "Paying"
                    : statusLabel.split(" ")[0]}
          </span>
        </div>
      </div>
    </section>
  );
}
