"use client";

import { DEFAULT_CHIPS, formatCoins } from "@/app/services/ludo30x/ludo30x-types";

export function Ludo30xChipSelector({
  chips = DEFAULT_CHIPS,
  selectedChip = 100,
  disabled = false,
  onSelectChip = () => {},
}) {
  const safeChips = Array.isArray(chips) && chips.length > 0 ? chips : DEFAULT_CHIPS;

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.4rem" }}>
        <span className="l30x-card-title">Select Chip</span>
        <span style={{ fontSize: "0.72rem", color: "#b7d7c9" }}>
          Active: <strong style={{ color: "#f5d77a" }}>{formatCoins(selectedChip)}</strong>
        </span>
      </div>
      <div className="l30x-chip-grid" role="radiogroup" aria-label="Bet chip amount">
        {safeChips.map((chipValue) => {
          const isSelected = Number(selectedChip) === Number(chipValue);
          return (
            <button
              key={chipValue}
              type="button"
              role="radio"
              aria-checked={isSelected}
              className={`l30x-chip-btn ${isSelected ? "is-selected" : ""}`.trim()}
              onClick={() => onSelectChip(Number(chipValue))}
              disabled={disabled}
            >
              {formatCoins(chipValue)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
