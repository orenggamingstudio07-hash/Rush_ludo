"use client";

import { formatCoins, ROUND_STATUS_LABELS } from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xMultiplierTile } from "./Ludo30xMultiplierTile";

const PAWN_SLOTS = [0, 1, 2, 3];

function FivePointCrownSvg() {
  return (
    <svg
      viewBox="0 0 64 52"
      className="l30x-crown-svg"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="l30x-crown-gold" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor="#fff7be" />
          <stop offset="48%" stopColor="#f2c44d" />
          <stop offset="100%" stopColor="#9f6b0c" />
        </linearGradient>
      </defs>
      <path
        d="M8 38L4 14l14 11L32 8l14 17 14-11-4 24H8z"
        fill="url(#l30x-crown-gold)"
        stroke="#fff3b0"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <rect x="8" y="38" width="48" height="8" rx="3" fill="url(#l30x-crown-gold)" stroke="#fff3b0" strokeWidth="1.5" />
      <circle cx="4" cy="12" r="3" fill="#fff5ba" />
      <circle cx="32" cy="6" r="3.5" fill="#fff5ba" />
      <circle cx="60" cy="12" r="3" fill="#fff5ba" />
      <circle cx="18" cy="23" r="2.2" fill="#fff5ba" />
      <circle cx="46" cy="23" r="2.2" fill="#fff5ba" />
    </svg>
  );
}

function ZoneCorner({
  color,
  selected,
  winningZone,
  userStake = 0,
  totalStake = 0,
  disabled = false,
  onSelectZone,
}) {
  const isWinner = winningZone === color;
  const badgeText =
    userStake > 0
      ? `You ${formatCoins(userStake)}`
      : totalStake > 0
        ? `Pot ${formatCoins(totalStake)}`
        : color;

  return (
    <button
      type="button"
      className={`l30x-zone zone-${color} ${selected ? "is-selected" : ""} ${isWinner ? "is-winner" : ""}`.trim()}
      onClick={() => onSelectZone?.(color)}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${color} zone${userStake > 0 ? `, your stake ${userStake}` : ""}`}
    >
      <div className="l30x-zone-inner">
        {PAWN_SLOTS.map((slot) => (
          <span key={slot} className="l30x-pawn" aria-hidden="true" />
        ))}
      </div>
      <span className="l30x-zone-badge">{badgeText}</span>
    </button>
  );
}

function VerticalArm({ prefix, highlightedIds }) {
  return (
    <div className="l30x-arm-vertical">
      <Ludo30xMultiplierTile
        kind="star"
        tileId={`${prefix}_GOLD_STAR`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="1.1x"
        tileId={`${prefix}_GREEN_1_1X`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_1_1X`)}
      />
      <Ludo30xMultiplierTile
        kind="star"
        tileId={`${prefix}_GOLD_STAR_R1`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />

      <Ludo30xMultiplierTile
        kind="blank"
        tileId={`${prefix}_BLANK`}
        highlighted={highlightedIds.has(`${prefix}_BLANK`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="2.0x"
        tileId={`${prefix}_GREEN_2_0X`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_2_0X`)}
      />
      <Ludo30xMultiplierTile
        kind="blank"
        tileId={`${prefix}_BLANK_R2`}
        highlighted={highlightedIds.has(`${prefix}_BLANK`)}
      />

      <Ludo30xMultiplierTile
        kind="star"
        tileId={`${prefix}_GOLD_STAR_B1`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="1.1x"
        tileId={`${prefix}_GREEN_1_1X_B`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_1_1X`)}
      />
      <Ludo30xMultiplierTile
        kind="star"
        tileId={`${prefix}_GOLD_STAR_B2`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />
    </div>
  );
}

/**
 * Exact 4-zone, 4-arm, 8-star, 4-blank, Center-Crown Model 1 board UI.
 * All winning states and highlights come strictly from server `round` payloads.
 */
export function Ludo30xGameBoard({
  round = null,
  selectedZone = null,
  pendingStakes = {},
  userPlacedByColor = {},
  canSelectZones = true,
  onSelectZone = () => {},
}) {
  const winningZone = round?.winningZone ?? null;
  const evalValues = round?.boardEvaluations ? Object.values(round.boardEvaluations) : [];
  const highlightedIds = new Set(
    evalValues.filter((e) => (e?.multiplierBps ?? 0) > 0).map((e) => e.highlightedTileId),
  );
  const crownTriggered = Boolean(round?.crownTriggered) || highlightedIds.has("CENTER_CROWN");
  const isRolling = round?.status === "ROLLING";
  const roundColorTotals = round?.colorTotals ?? {};

  const stakeFor = (color) =>
    Number(userPlacedByColor?.[color] ?? 0) + Number(pendingStakes?.[color] ?? 0);

  return (
    <div className="l30x-board-stage">
      <div className="l30x-board-frame" role="region" aria-label="LUDO 30X Multiplier Board">
        <div className="l30x-board-well">
          {/* Top-left: RED */}
          <ZoneCorner
            color="RED"
            selected={selectedZone === "RED"}
            winningZone={winningZone}
            userStake={stakeFor("RED")}
            totalStake={roundColorTotals.RED ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Top Arm */}
          <VerticalArm prefix="TOP_ARM" highlightedIds={highlightedIds} />

          {/* Top-right: GREEN */}
          <ZoneCorner
            color="GREEN"
            selected={selectedZone === "GREEN"}
            winningZone={winningZone}
            userStake={stakeFor("GREEN")}
            totalStake={roundColorTotals.GREEN ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Left Horizontal Arm: 0.9x | 1.1x / 2.0x | 0.5x */}
          <div className="l30x-arm-horizontal">
            <Ludo30xMultiplierTile
              kind="white"
              label="0.9x"
              orientation="horizontal"
              tileId="LEFT_ARM_0_9X"
              highlighted={highlightedIds.has("LEFT_ARM_0_9X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="1.1x"
              orientation="horizontal"
              tileId="LEFT_ARM_1_1X"
              highlighted={highlightedIds.has("LEFT_ARM_1_1X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="2.0x"
              orientation="horizontal"
              tileId="LEFT_ARM_2_0X"
              highlighted={highlightedIds.has("LEFT_ARM_2_0X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="0.5x"
              orientation="horizontal"
              tileId="LEFT_ARM_0_5X"
              highlighted={highlightedIds.has("LEFT_ARM_0_5X")}
            />
          </div>

          {/* Center Royal Blue Crown */}
          <div
            className={`l30x-center-crown ${crownTriggered ? "is-crown-hit" : ""}`.trim()}
            data-tile-id="CENTER_CROWN"
            aria-label="Center Crown 30X"
          >
            <FivePointCrownSvg />
            <span className="l30x-crown-tag">30X</span>
          </div>

          {/* Right Horizontal Arm: 0.5x | 2.0x / 1.1x | 0.9x */}
          <div className="l30x-arm-horizontal">
            <Ludo30xMultiplierTile
              kind="white"
              label="0.5x"
              orientation="horizontal"
              tileId="RIGHT_ARM_0_5X"
              highlighted={highlightedIds.has("RIGHT_ARM_0_5X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="2.0x"
              orientation="horizontal"
              tileId="RIGHT_ARM_2_0X"
              highlighted={highlightedIds.has("RIGHT_ARM_2_0X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="1.1x"
              orientation="horizontal"
              tileId="RIGHT_ARM_1_1X"
              highlighted={highlightedIds.has("RIGHT_ARM_1_1X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="0.9x"
              orientation="horizontal"
              tileId="RIGHT_ARM_0_9X"
              highlighted={highlightedIds.has("RIGHT_ARM_0_9X")}
            />
          </div>

          {/* Bottom-left: BLUE */}
          <ZoneCorner
            color="BLUE"
            selected={selectedZone === "BLUE"}
            winningZone={winningZone}
            userStake={stakeFor("BLUE")}
            totalStake={roundColorTotals.BLUE ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Bottom Arm */}
          <VerticalArm prefix="BOTTOM_ARM" highlightedIds={highlightedIds} />

          {/* Bottom-right: YELLOW */}
          <ZoneCorner
            color="YELLOW"
            selected={selectedZone === "YELLOW"}
            winningZone={winningZone}
            userStake={stakeFor("YELLOW")}
            totalStake={roundColorTotals.YELLOW ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />
        </div>
      </div>

      {/* Authoritative Server Dice Display */}
      <div className="l30x-dice-strip" aria-live="polite">
        <div className="l30x-dice-pair">
          <span
            className={`l30x-die-pipbox ${isRolling ? "is-rolling" : ""}`.trim()}
            aria-label={`Dice 1: ${round?.dice1 ?? "pending"}`}
          >
            {isRolling ? "?" : round?.dice1 ?? "—"}
          </span>
          <span
            className={`l30x-die-pipbox ${isRolling ? "is-rolling" : ""}`.trim()}
            aria-label={`Dice 2: ${round?.dice2 ?? "pending"}`}
          >
            {isRolling ? "?" : round?.dice2 ?? "—"}
          </span>
          <div style={{ fontSize: "0.76rem", lineHeight: 1.25 }}>
            <div style={{ fontWeight: 800, color: "#f5d77a" }}>
              {winningZone
                ? `Zone: ${winningZone}${crownTriggered ? " · CROWN 30X" : ""}`
                : ROUND_STATUS_LABELS[round?.status] ?? "Waiting"}
            </div>
            <div style={{ color: "#b7d7c9", fontSize: "0.7rem" }}>
              {round?.diceSum ? `Dice sum: ${round.diceSum}` : "2 fair server dice"}
            </div>
          </div>
        </div>
        <div style={{ textAlign: "right", fontSize: "0.72rem", color: "#b7d7c9" }}>
          <div>Table Pot</div>
          <strong style={{ color: "#fff7d6", fontSize: "0.84rem" }}>
            {formatCoins(round?.totalStake ?? 0)}
          </strong>
        </div>
      </div>
    </div>
  );
}
