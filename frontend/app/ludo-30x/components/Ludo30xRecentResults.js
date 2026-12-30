"use client";

import { Ludo30xEmptyState } from "./Ludo30xStates";

export function Ludo30xRecentResults({ results = [] }) {
  return (
    <section className="l30x-card" aria-label="Recent Round Results">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.45rem" }}>
        <h2 className="l30x-card-title">Recent Results</h2>
        <span style={{ fontSize: "0.7rem", color: "#9ec4b5" }}>
          Latest {results.length}
        </span>
      </div>

      {results.length === 0 ? (
        <Ludo30xEmptyState message="No completed rounds recorded yet." />
      ) : (
        <div className="l30x-recent-strip">
          {results.map((item) => (
            <div
              key={item.roundId}
              className="l30x-result-chip"
              title={`Round #${item.roundNumber}: ${item.winningZone} (${item.dice1}+${item.dice2}=${item.diceSum})${item.crownTriggered ? " CROWN 30X" : ""}`}
            >
              <span className={`l30x-zone-dot dot-${item.winningZone}`} aria-hidden="true" />
              <span>#{item.roundNumber}</span>
              <span style={{ color: "#f5d77a" }}>
                {item.dice1}+{item.dice2}
              </span>
              {item.crownTriggered ? <span aria-label="Crown 30X">👑</span> : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
