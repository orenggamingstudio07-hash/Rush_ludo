"use client";

import { DEFAULT_CHIPS, formatCoins } from "@/app/services/ludo30x/ludo30x-types";

function formatShortChip(value) {
  const num = Number(value ?? 0);
  if (num >= 1000 && num % 1000 === 0) {
    return `${num / 1000}K`;
  }
  return formatCoins(num);
}

export function Ludo30xChipSelector({
  chips = DEFAULT_CHIPS,
  selectedChip = 100,
  disabled = false,
  onSelectChip = () => {},
}) {
  const safeChips = Array.isArray(chips) && chips.length > 0 ? chips : DEFAULT_CHIPS;

  return (
    <div className="l30x-chip-grid" role="radiogroup" aria-label="Bet chip amount">
      {safeChips.map((chipValue) => {
        const isSelected = Number(selectedChip) === Number(chipValue);
        const tierClass = `tier-${chipValue}`;
        return (
          <button
            key={chipValue}
            type="button"
            role="radio"
            aria-checked={isSelected}
            aria-label={`${formatCoins(chipValue)} coin chip`}
            className={`l30x-chip-btn ${tierClass} ${isSelected ? "is-selected" : ""}`.trim()}
            onClick={() => onSelectChip(Number(chipValue))}
            disabled={disabled}
          >
            <span className="l30x-chip-inner">{formatShortChip(chipValue)}</span>
          </button>
        );
      })}
    </div>
  );
}
