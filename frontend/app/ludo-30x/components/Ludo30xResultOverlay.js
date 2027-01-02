"use client";

import {
  formatCoins,
  formatOutcomeLabel,
  formatSignedCoins,
} from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xResultOverlay({
  resultData = null, // { roundNumber, winningZone, dice1, dice2, diceSum, crownTriggered, bets: [...] }
  onClose = () => {},
}) {
  if (!resultData) {
    return null;
  }

  const bets = resultData.bets ?? [];
  const totalStake = bets.reduce((s, b) => s + Number(b.totalStake ?? 0), 0);
  const totalPayout = bets.reduce((s, b) => s + Number(b.totalPayout ?? 0), 0);
  const totalNet = totalPayout - totalStake;

  return (
    <div className="l30x-modal-backdrop" role="dialog" aria-modal="true" aria-label="Round Settlement Result">
      <div className="l30x-modal-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <h2 className="l30x-card-title" style={{ fontSize: "0.95rem" }}>
            Round #{resultData.roundNumber} Result
          </h2>
          <button
            type="button"
            className="l30x-secondary-btn"
            style={{ minHeight: "36px", padding: "0 0.65rem" }}
            onClick={onClose}
          >
            Close
          </button>
        </div>

        <div
          style={{
            padding: "0.75rem",
            borderRadius: "0.85rem",
            background: "rgba(2, 23, 17, 0.86)",
            border: "1px solid rgba(245, 215, 122, 0.45)",
            textAlign: "center",
          }}
        >
          <div style={{ fontSize: "1.15rem", fontWeight: 900, color: "#f5d77a" }}>
            {resultData.winningZone} {resultData.crownTriggered ? "👑 CROWN 30X!" : "WINS"}
          </div>
          <div style={{ fontSize: "0.84rem", color: "#d7eee4", marginTop: "0.25rem" }}>
            Dice Rolled: <strong>{resultData.dice1}</strong> + <strong>{resultData.dice2}</strong> ={" "}
            <strong>{resultData.diceSum}</strong>
          </div>
        </div>

        {bets.length > 0 ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "0.45rem" }}>
            {bets.map((b) => (
              <div key={b.betId} className="l30x-list-row" style={{ flexDirection: "column", alignItems: "stretch", gap: "0.25rem" }}>
                {(b.selections ?? []).map((sel, idx) => (
                  <div key={`${sel.color}-${idx}`} style={{ display: "flex", justifyContent: "space-between", fontSize: "0.76rem", gap: "0.5rem" }}>
                    <span>
                      <strong>{sel.color}</strong> ({formatCoins(sel.stakeCoins)}) →{" "}
                      {formatOutcomeLabel(sel.outcomeCode) || `${(Number(sel.multiplierBps ?? 0) / 10000).toFixed(1)}x`}
                    </span>
                    <strong>{formatCoins(sel.allocatedPayoutCoins ?? sel.grossPayoutCoins ?? 0)}</strong>
                  </div>
                ))}
                {b.capApplied ? (
                  <div style={{ fontSize: "0.7rem", color: "#fde68a" }}>
                    Combined 3,00,000 cap applied (raw {formatCoins(b.uncappedTotalPayout)})
                  </div>
                ) : null}
              </div>
            ))}

            <div style={{ display: "flex", justifyContent: "space-between", fontSize: "0.9rem", fontWeight: 800, paddingTop: "0.25rem" }}>
              <span>Your Payout / Net</span>
              <span style={{ color: totalNet > 0 ? "#86efac" : totalNet === 0 ? "#93c5fd" : "#fca5a5" }}>
                {formatCoins(totalPayout)} ({formatSignedCoins(totalNet)})
              </span>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "0.8rem", color: "#b7d7c9", textAlign: "center" }}>
            You did not have active bets in this round.
          </div>
        )}

        <button type="button" className="l30x-primary-btn" onClick={onClose}>
          Continue
        </button>
      </div>
    </div>
  );
}
