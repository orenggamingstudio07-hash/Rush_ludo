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
 * Renders one board multiplier/star/blank cell inside LUDO 30X arms,
 * including a subtle dice-sum trigger hint so players immediately understand why each tile pays.
 */
export function Ludo30xMultiplierTile({
  kind = "white", // "white" | "green" | "star" | "blank"
  label = "",
  hint = "",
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
          ? "Gold Star 1.0x stake return on dice sum 6 or 8"
          : kind === "blank"
            ? "Blank tile 0.0x on dice sum 3, 4, 5, or 7"
            : `${label} multiplier tile${hint ? ` on dice ${hint}` : ""}`
      }
      title={
        kind === "star"
          ? "Gold Star: 1.0x stake back on dice sum 6 or 8"
          : kind === "blank"
            ? "Blank: 0x on dice sum 3, 4, 5, or 7"
            : `${label}${hint ? ` (Dice sum ${hint})` : ""}`
      }
    >
      {kind === "star" ? (
        <div className="l30x-tile-stack">
          <GoldStarIcon />
          {hint ? <span className="l30x-tile-hint is-dark">{hint}</span> : null}
        </div>
      ) : kind === "blank" ? (
        <span className="l30x-tile-hint is-muted">{hint || "\u00A0"}</span>
      ) : (
        <div className="l30x-tile-stack">
          <span className={labelClass}>{label}</span>
          {hint ? (
            <span className={`l30x-tile-hint ${kind === "green" ? "is-light" : "is-dark"}`.trim()}>
              {hint}
            </span>
          ) : null}
        </div>
      )}
    </div>
  );
}
