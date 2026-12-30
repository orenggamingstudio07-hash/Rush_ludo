"use client";

export function GoldStarIcon({ className = "l30x-star-svg" }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="l30x-star-grad" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fff3a8" />
          <stop offset="50%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#a16207" />
        </linearGradient>
      </defs>
      <path
        d="M12 2.2l2.92 5.91 6.53.95-4.72 4.6 1.11 6.5L12 17.09l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.2z"
        fill="url(#l30x-star-grad)"
        stroke="#854d0e"
        strokeWidth="0.9"
      />
    </svg>
  );
}

/**
 * Renders one board multiplier/star/blank cell inside LUDO 30X arms.
 * Visual placement and multiplier text mirror the fixed Model 1 reference artwork.
 */
export function Ludo30xMultiplierTile({
  kind = "white", // "white" | "green" | "star" | "blank"
  label = "",
  orientation = "vertical", // "vertical" | "horizontal"
  highlighted = false,
  tileId = "",
}) {
  const toneClass = kind === "green" ? "is-green" : "is-white";
  const labelClass =
    orientation === "horizontal"
      ? "l30x-tile-label-horiz"
      : "l30x-tile-label-vertical";

  return (
    <div
      data-tile-id={tileId}
      className={`l30x-tile ${toneClass} ${highlighted ? "is-highlighted" : ""}`.trim()}
      aria-label={
        kind === "star"
          ? "Gold Star 1.0x stake return"
          : kind === "blank"
            ? "Blank tile 0.0x"
            : `${label} multiplier tile`
      }
      title={
        kind === "star"
          ? "Gold Star: 1.0x gross return of stake"
          : kind === "blank"
            ? "Blank: 0.0x"
            : `${label}`
      }
    >
      {kind === "star" ? (
        <GoldStarIcon />
      ) : kind === "blank" ? (
        <span aria-hidden="true">&nbsp;</span>
      ) : (
        <span className={labelClass}>{label}</span>
      )}
    </div>
  );
}
