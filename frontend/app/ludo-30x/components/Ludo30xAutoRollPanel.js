"use client";

import { useState } from "react";
import { formatCoins, formatSignedCoins } from "@/app/services/ludo30x/ludo30x-types";

const PRESET_OPTIONS = [
  { label: "5", value: 5 },
  { label: "10", value: 10 },
  { label: "20", value: 20 },
  { label: "Unlimited", value: null },
];

export function Ludo30xAutoRollPanel({
  autoRoll = null,
  pendingValidation = null,
  tableEnabled = true,
  busy = false,
  feedback = null,
  onStartAutoRoll = () => {},
  onStopAutoRoll = () => {},
}) {
  const [selectedRounds, setSelectedRounds] = useState(5);
  const [stopOnCrown, setStopOnCrown] = useState(true);
  const [stopOnWinAmount, setStopOnWinAmount] = useState("");
  const [stopLossLimit, setStopLossLimit] = useState("");

  const isActive = autoRoll?.status === "ACTIVE";
  const hasValidSlip = Boolean(pendingValidation?.valid && pendingValidation.selections?.length > 0);

  function handleStartSubmit(event) {
    event.preventDefault();
    if (!hasValidSlip || busy || isActive || !tableEnabled) return;

    const parsedWin = stopOnWinAmount.trim() ? Math.trunc(Number(stopOnWinAmount)) : null;
    const parsedLoss = stopLossLimit.trim() ? Math.trunc(Number(stopLossLimit)) : null;

    onStartAutoRoll({
      selections: pendingValidation.selections,
      rounds: selectedRounds,
      stopOnCrown,
      stopOnWinAmount: parsedWin && parsedWin > 0 ? parsedWin : null,
      stopLossLimit: parsedLoss && parsedLoss > 0 ? parsedLoss : null,
    });
  }

  return (
    <section className="l30x-card" aria-label="Auto Roll Configuration" style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem" }}>
        <h2 className="l30x-card-title">Auto Roll (Server Managed)</h2>
        {autoRoll?.status ? (
          <span
            className={`l30x-status-pill ${isActive ? "is-open" : "is-locked"}`}
          >
            {autoRoll.status}
          </span>
        ) : null}
      </div>

      {isActive && autoRoll ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "0.55rem" }}>
          <div className="l30x-list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.35rem" }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#b7d7c9" }}>Plan Selections</span>
              <strong style={{ color: "#fff7d6" }}>
                {(autoRoll.selections ?? [])
                  .map((s) => `${s.color} ${formatCoins(s.stakeCoins ?? s.stake)}`)
                  .join(" · ")}
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#b7d7c9" }}>Remaining / Executed</span>
              <strong style={{ color: "#f5d77a" }}>
                {autoRoll.remainingRounds} left · {autoRoll.executedRounds} done
              </strong>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#b7d7c9" }}>Starts From Round</span>
              <span>#{autoRoll.startFromRoundNumber}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ color: "#b7d7c9" }}>Net Plan P&amp;L</span>
              <strong style={{ color: (autoRoll.cumulativeNetProfitCoins ?? 0) >= 0 ? "#86efac" : "#fca5a5" }}>
                {formatSignedCoins(autoRoll.cumulativeNetProfitCoins ?? 0)} coins
              </strong>
            </div>
          </div>

          <button
            type="button"
            className="l30x-danger-btn"
            disabled={busy}
            onClick={onStopAutoRoll}
          >
            {busy ? "Stopping..." : "Stop Auto Roll"}
          </button>
        </div>
      ) : (
        <form onSubmit={handleStartSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.6rem" }}>
          <div style={{ fontSize: "0.74rem", color: "#b7d7c9", lineHeight: 1.4 }}>
            Auto Roll activates from the <strong>next eligible betting round</strong> using your current slip ({hasValidSlip ? `${formatCoins(pendingValidation.totalStake)} coins/round` : "select zone & chip above"}). Unlimited is capped at 500 rounds by the server.
          </div>

          <div>
            <span style={{ display: "block", fontSize: "0.72rem", color: "#f6df98", marginBottom: "0.3rem", fontWeight: 700 }}>
              Round Preset
            </span>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, minmax(0, 1fr))", gap: "0.4rem" }}>
              {PRESET_OPTIONS.map((opt) => {
                const active = selectedRounds === opt.value;
                return (
                  <button
                    key={String(opt.value)}
                    type="button"
                    className={`l30x-tab-btn ${active ? "is-active" : ""}`.trim()}
                    onClick={() => setSelectedRounds(opt.value)}
                    disabled={busy}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <label htmlFor="l30x-stop-on-crown" style={{ display: "flex", alignItems: "center", gap: "0.5rem", fontSize: "0.78rem", cursor: "pointer", minHeight: "44px" }}>
            <input
              id="l30x-stop-on-crown"
              name="stopOnCrown"
              type="checkbox"
              checked={stopOnCrown}
              onChange={(e) => setStopOnCrown(e.target.checked)}
              disabled={busy}
            />
            <span>Stop automatically if Crown 30X hits</span>
          </label>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
            <label htmlFor="l30x-stop-win-amount" style={{ fontSize: "0.72rem", color: "#b7d7c9" }}>
              Stop on Win &gt;= (optional)
              <input
                id="l30x-stop-win-amount"
                name="stopOnWinAmount"
                type="number"
                min="10"
                step="10"
                placeholder="e.g. 5000"
                className="l30x-input"
                style={{ marginTop: "0.25rem" }}
                value={stopOnWinAmount}
                onChange={(e) => setStopOnWinAmount(e.target.value)}
                disabled={busy}
              />
            </label>
            <label htmlFor="l30x-stop-loss-limit" style={{ fontSize: "0.72rem", color: "#b7d7c9" }}>
              Stop Loss Limit (optional)
              <input
                id="l30x-stop-loss-limit"
                name="stopLossLimit"
                type="number"
                min="10"
                step="10"
                placeholder="e.g. 2000"
                className="l30x-input"
                style={{ marginTop: "0.25rem" }}
                value={stopLossLimit}
                onChange={(e) => setStopLossLimit(e.target.value)}
                disabled={busy}
              />
            </label>
          </div>

          {autoRoll && !isActive && autoRoll.status ? (
            <div className="l30x-banner is-info">
              Last Auto Roll ended: <strong>{autoRoll.status}</strong> ({autoRoll.executedRounds} rounds executed).
            </div>
          ) : null}

          <button
            type="submit"
            className="l30x-primary-btn"
            disabled={!tableEnabled || !hasValidSlip || busy}
          >
            {busy
              ? "Starting Auto Roll..."
              : !hasValidSlip
                ? "Configure Slip Above First"
                : `Start Auto Roll (${selectedRounds === null ? "Unlimited" : `${selectedRounds} Rounds`})`}
          </button>
        </form>
      )}

      {feedback?.message ? (
        <div
          className={`l30x-banner ${
            feedback.type === "error"
              ? "is-error"
              : feedback.type === "success"
                ? "is-success"
                : "is-info"
          }`.trim()}
          role="status"
        >
          {feedback.message}
        </div>
      ) : null}
    </section>
  );
}
