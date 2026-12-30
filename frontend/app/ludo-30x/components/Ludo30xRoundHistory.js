"use client";

import { Ludo30xEmptyState } from "./Ludo30xStates";

function formatShortTime(iso) {
  if (!iso) return "—";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function Ludo30xRoundHistory({ results = [] }) {
  if (!results || results.length === 0) {
    return <Ludo30xEmptyState message="No completed LUDO 30X rounds yet." />;
  }

  return (
    <div className="l30x-list" role="list" aria-label="Completed Round History">
      {results.map((r) => (
        <div key={r.roundId} className="l30x-list-row" role="listitem">
          <div style={{ display: "flex", alignItems: "center", gap: "0.45rem" }}>
            <span className={`l30x-zone-dot dot-${r.winningZone}`} aria-hidden="true" />
            <div>
              <div style={{ fontWeight: 800, color: "#fff7d6" }}>
                #{r.roundNumber} · {r.winningZone} {r.crownTriggered ? "👑 30X" : ""}
              </div>
              <div style={{ fontSize: "0.68rem", color: "#9dc5b5" }}>
                Dice {r.dice1} + {r.dice2} = {r.diceSum} · {formatShortTime(r.settledAt)}
              </div>
            </div>
          </div>
          <span style={{ fontSize: "0.72rem", fontWeight: 700, color: r.crownTriggered ? "#f5d77a" : "#b7d7c9" }}>
            {r.crownTriggered ? "CROWN" : "SETTLED"}
          </span>
        </div>
      ))}
    </div>
  );
}
