"use client";

import { ROUND_STATUS_LABELS } from "@/app/services/ludo30x/ludo30x-types";

function getStatusModifier(status) {
  switch (status) {
    case "BETTING_OPEN":
      return "is-open";
    case "BETTING_LOCKED":
      return "is-locked";
    case "ROLLING":
      return "is-rolling";
    case "SETTLING":
      return "is-settling";
    case "RESULT":
    case "COMPLETED":
      return "is-result";
    case "VOIDED":
      return "is-voided";
    default:
      return "is-locked";
  }
}

export function Ludo30xTableInfo({
  tableId = "main",
  round = null,
  activePlayersCount = 0,
  countdownSeconds = null,
  wsStatus = "disconnected",
}) {
  const status = round?.status ?? null;
  const statusLabel = ROUND_STATUS_LABELS[status] ?? "Waiting";
  const isBettingOpen = status === "BETTING_OPEN";
  const urgent = isBettingOpen && countdownSeconds !== null && countdownSeconds <= 4;

  return (
    <section className="l30x-card" aria-label="Round and Table Status">
      <div className="l30x-table-bar">
        <div className="l30x-table-meta">
          <div className="l30x-round-line">
            <span className="l30x-round-num">
              {round?.roundNumber ? `Round #${round.roundNumber}` : "Awaiting Round"}
            </span>
            <span className={`l30x-status-pill ${getStatusModifier(status)}`.trim()}>
              {statusLabel}
            </span>
          </div>

          <div className="l30x-submeta">
            <span>Table: {tableId}</span>
            <span>·</span>
            <span>Players: {activePlayersCount}</span>
            <span>·</span>
            <span
              className={`l30x-ws-dot is-${wsStatus}`}
              title={`Realtime socket: ${wsStatus}`}
            >
              {wsStatus === "connected"
                ? "Live"
                : wsStatus === "reconnecting"
                  ? "Reconnecting"
                  : wsStatus === "connecting"
                    ? "Connecting"
                    : "REST Sync"}
            </span>
          </div>
        </div>

        <div className={`l30x-countdown-box ${urgent ? "is-urgent" : ""}`.trim()}>
          <span className="l30x-countdown-label">
            {isBettingOpen ? "Closes In" : "Phase"}
          </span>
          <span className="l30x-countdown-value">
            {isBettingOpen && countdownSeconds !== null
              ? `${countdownSeconds}s`
              : statusLabel.split(" ")[0]}
          </span>
        </div>
      </div>
    </section>
  );
}
