"use client";

import { useEffect, useState } from "react";
import {
  formatCoins,
  formatOutcomeLabel,
  formatSignedCoins,
  LUDO30X_COLORS,
  normalizeBetRecord,
  ROUND_STATUS_LABELS,
  ZONE_NEIGHBORS,
} from "@/app/services/ludo30x/ludo30x-types";
import { Ludo30xMultiplierTile } from "./Ludo30xMultiplierTile";

const PAWN_SLOTS = [0, 1, 2, 3];

const PIP_LAYOUTS = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[26, 26], [50, 50], [74, 74]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[26, 26], [74, 26], [50, 50], [26, 74], [74, 74]],
  6: [[28, 22], [72, 22], [28, 50], [72, 50], [28, 78], [72, 78]],
};

function DieFace({ value = null, rolling = false, label }) {
  const pips = value >= 1 && value <= 6 ? PIP_LAYOUTS[value] : null;
  return (
    <span
      className={`l30x-die-pipbox ${rolling ? "is-rolling" : ""} ${!rolling && value === 1 ? "is-ace" : ""}`.trim()}
      aria-label={label}
    >
      {pips ? (
        <svg viewBox="0 0 100 100" className="l30x-die-svg" aria-hidden="true">
          {pips.map(([cx, cy], idx) => (
            <circle
              key={idx}
              cx={cx}
              cy={cy}
              r={!rolling && value === 1 ? 14 : 10.5}
              fill={!rolling && value === 1 ? "#c81e1e" : "#111827"}
            />
          ))}
        </svg>
      ) : (
        <span>—</span>
      )}
    </span>
  );
}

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
  scanning = false,
  dimmed = false,
  roleHint = "",
  pendingStake = 0,
  placedStake = 0,
  totalStake = 0,
  disabled = false,
  onSelectZone,
}) {
  const isWinner = winningZone === color;
  let badgeText = "";
  let badgeClass = "";
  if (pendingStake > 0 && placedStake > 0) {
    badgeText = `✓${formatCoins(placedStake)} +${formatCoins(pendingStake)}`;
    badgeClass = "is-pending";
  } else if (pendingStake > 0) {
    badgeText = `+${formatCoins(pendingStake)}`;
    badgeClass = "is-pending";
  } else if (placedStake > 0) {
    badgeText = `✓${formatCoins(placedStake)}`;
    badgeClass = "is-placed";
  } else if (totalStake > 0) {
    badgeText = `Pot ${formatCoins(totalStake)}`;
  } else if (isWinner) {
    badgeText = "WIN";
    badgeClass = "is-pending";
  } else if (roleHint) {
    badgeText = roleHint;
    badgeClass = "is-role";
  }

  return (
    <button
      type="button"
      className={`l30x-zone zone-${color} ${selected ? "is-selected" : ""} ${isWinner ? "is-winner" : ""} ${scanning ? "is-scan" : ""} ${dimmed ? "is-dimmed" : ""}`.trim()}
      onClick={() => onSelectZone?.(color)}
      disabled={disabled}
      aria-pressed={selected}
      aria-label={`${color} zone${pendingStake > 0 ? `, pending ${pendingStake}` : ""}${placedStake > 0 ? `, placed ${placedStake}` : ""}`}
    >
      <span className="l30x-zone-corner-label">{color}</span>
      <div className="l30x-zone-inner">
        {PAWN_SLOTS.map((slot) => (
          <span key={slot} className="l30x-pawn" aria-hidden="true" />
        ))}
      </div>
      {badgeText ? (
        <span className={`l30x-zone-badge ${badgeClass}`.trim()}>{badgeText}</span>
      ) : null}
    </button>
  );
}

function VerticalArm({ prefix, highlightedIds, linked = false }) {
  return (
    <div className={`l30x-arm-vertical ${linked ? "is-arm-linked" : ""}`.trim()}>
      <Ludo30xMultiplierTile
        kind="star"
        hint="6,8"
        tileId={`${prefix}_GOLD_STAR`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="1.1x"
        hint="9-11"
        tileId={`${prefix}_GREEN_1_1X`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_1_1X`)}
      />
      <Ludo30xMultiplierTile
        kind="star"
        hint="6,8"
        tileId={`${prefix}_GOLD_STAR_R1`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />

      <Ludo30xMultiplierTile
        kind="blank"
        hint="0x"
        tileId={`${prefix}_BLANK`}
        highlighted={highlightedIds.has(`${prefix}_BLANK`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="2.0x"
        hint="2,12"
        tileId={`${prefix}_GREEN_2_0X`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_2_0X`)}
      />
      <Ludo30xMultiplierTile
        kind="blank"
        hint="0x"
        tileId={`${prefix}_BLANK_R2`}
        highlighted={highlightedIds.has(`${prefix}_BLANK`)}
      />

      <Ludo30xMultiplierTile
        kind="star"
        hint="6,8"
        tileId={`${prefix}_GOLD_STAR_B1`}
        highlighted={highlightedIds.has(`${prefix}_GOLD_STAR`)}
      />
      <Ludo30xMultiplierTile
        kind="green"
        label="1.1x"
        hint="9-11"
        tileId={`${prefix}_GREEN_1_1X_B`}
        highlighted={highlightedIds.has(`${prefix}_GREEN_1_1X`)}
      />
      <Ludo30xMultiplierTile
        kind="star"
        hint="6,8"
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
  yourBets = [],
  canSelectZones = true,
  onSelectZone = () => {},
}) {
  const [rollTick, setRollTick] = useState(0);
  const isRolling = round?.status === "ROLLING";
  const isBettingOpen = round?.status === "BETTING_OPEN";

  useEffect(() => {
    if (!isRolling) return undefined;
    const id = setInterval(() => {
      setRollTick((t) => (t + 1) % 24);
    }, 115);
    return () => clearInterval(id);
  }, [isRolling]);

  const scanColor = isRolling ? LUDO30X_COLORS[rollTick % 4] : null;
  const winningZone = isRolling ? null : (round?.winningZone ?? null);
  const evalValues = !isRolling && round?.boardEvaluations ? Object.values(round.boardEvaluations) : [];

  const settledBets = (yourBets ?? [])
    .map(normalizeBetRecord)
    .filter((b) => b && (b.status === "SETTLED" || b.status === "VOID_REFUNDED"));
  const hasRoundSettlement = settledBets.length > 0;
  const roundNet = settledBets.reduce((sum, b) => sum + Number(b.netProfit ?? 0), 0);
  const roundPayout = settledBets.reduce((sum, b) => sum + Number(b.totalPayout ?? 0), 0);

  const playerBetColors = new Set(
    LUDO30X_COLORS.filter((c) => Number(userPlacedByColor?.[c] ?? 0) > 0),
  );
  for (const bet of settledBets) {
    for (const sel of bet.selections ?? []) {
      playerBetColors.add(sel.color);
    }
  }

  // Highlight ONLY the player's own scored tiles (plus Center Crown if 6+6 triggered),
  // rather than lighting up unrelated arms simultaneously.
  const highlightedIds = new Set(
    evalValues
      .filter((e) => {
        if ((e?.multiplierBps ?? 0) <= 0) return false;
        if (e.highlightedTileId === "CENTER_CROWN") return true;
        return playerBetColors.size > 0 && playerBetColors.has(e.betColor);
      })
      .map((e) => e.highlightedTileId),
  );
  const crownTriggered = !isRolling && (Boolean(round?.crownTriggered) || highlightedIds.has("CENTER_CROWN"));
  const roundColorTotals = round?.colorTotals ?? {};

  // Preview which 2 neighbor arms protect the active/selected color during betting
  const activePreviewColors = LUDO30X_COLORS.filter(
    (c) => Number(pendingStakes?.[c] ?? 0) > 0 || Number(userPlacedByColor?.[c] ?? 0) > 0,
  );
  const previewColors = activePreviewColors.length > 0
    ? activePreviewColors
    : isBettingOpen && selectedZone
      ? [selectedZone]
      : [];
  const linkedArms = new Set();
  for (const c of previewColors) {
    const n = ZONE_NEIGHBORS[c];
    if (n) {
      linkedArms.add(n.verticalArm);
      linkedArms.add(n.horizontalArm);
    }
  }
  const dimmedCorner =
    isBettingOpen && previewColors.length === 1
      ? ZONE_NEIGHBORS[previewColors[0]]?.opposite ?? null
      : null;

  const roleHintFor = (corner) => {
    if (!isBettingOpen || previewColors.length !== 1) return "";
    const focus = previewColors[0];
    const rel = ZONE_NEIGHBORS[focus];
    if (!rel) return "";
    if (corner === focus) return "PICK · 1.1–30X";
    if (corner === rel.vertical) return "ARM BONUS";
    if (corner === rel.horizontal) return "SIDE BONUS";
    if (corner === rel.opposite) return "0x OPPOSITE";
    return "";
  };

  const hasPendingAny = LUDO30X_COLORS.some((c) => Number(pendingStakes?.[c] ?? 0) > 0);
  const hasPlacedAny = LUDO30X_COLORS.some((c) => Number(userPlacedByColor?.[c] ?? 0) > 0);

  const firstSettledSummary = (() => {
    if (!hasRoundSettlement) return null;
    const allSels = settledBets.flatMap((b) => b.selections ?? []);
    if (allSels.length === 0) return null;
    if (allSels.length === 1) {
      const s = allSels[0];
      return `${s.color} → ${formatOutcomeLabel(s.outcomeCode)}`;
    }
    return `${allSels.length} picks settled`;
  })();

  const displayDie1 = isRolling ? ((rollTick % 6) + 1) : (round?.dice1 ?? null);
  const displayDie2 = isRolling ? (((rollTick + 2) % 6) + 1) : (round?.dice2 ?? null);

  return (
    <div className="l30x-board-stage">
      <div className="l30x-board-frame" role="region" aria-label="LUDO 30X Multiplier Board">
        <div className="l30x-board-well">
          {/* Top-left: RED */}
          <ZoneCorner
            color="RED"
            selected={selectedZone === "RED"}
            winningZone={winningZone}
            scanning={scanColor === "RED"}
            dimmed={dimmedCorner === "RED"}
            roleHint={roleHintFor("RED")}
            pendingStake={Number(pendingStakes?.RED ?? 0)}
            placedStake={Number(userPlacedByColor?.RED ?? 0)}
            totalStake={roundColorTotals.RED ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Top Arm */}
          <VerticalArm prefix="TOP_ARM" highlightedIds={highlightedIds} linked={linkedArms.has("TOP_ARM")} />

          {/* Top-right: GREEN */}
          <ZoneCorner
            color="GREEN"
            selected={selectedZone === "GREEN"}
            winningZone={winningZone}
            scanning={scanColor === "GREEN"}
            dimmed={dimmedCorner === "GREEN"}
            roleHint={roleHintFor("GREEN")}
            pendingStake={Number(pendingStakes?.GREEN ?? 0)}
            placedStake={Number(userPlacedByColor?.GREEN ?? 0)}
            totalStake={roundColorTotals.GREEN ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Left Horizontal Arm: 0.9x | 1.1x / 2.0x | 0.5x */}
          <div className={`l30x-arm-horizontal ${linkedArms.has("LEFT_ARM") ? "is-arm-linked" : ""}`.trim()}>
            <Ludo30xMultiplierTile
              kind="white"
              label="0.9x"
              hint="7,8"
              orientation="horizontal"
              tileId="LEFT_ARM_0_9X"
              highlighted={highlightedIds.has("LEFT_ARM_0_9X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="1.1x"
              hint="9,10"
              orientation="horizontal"
              tileId="LEFT_ARM_1_1X"
              highlighted={highlightedIds.has("LEFT_ARM_1_1X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="2.0x"
              hint="11,12"
              orientation="horizontal"
              tileId="LEFT_ARM_2_0X"
              highlighted={highlightedIds.has("LEFT_ARM_2_0X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="0.5x"
              hint="4-6"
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
            <span className="l30x-crown-tag">6+6 · 30X</span>
          </div>

          {/* Right Horizontal Arm: 0.5x | 2.0x / 1.1x | 0.9x */}
          <div className={`l30x-arm-horizontal ${linkedArms.has("RIGHT_ARM") ? "is-arm-linked" : ""}`.trim()}>
            <Ludo30xMultiplierTile
              kind="white"
              label="0.5x"
              hint="4-6"
              orientation="horizontal"
              tileId="RIGHT_ARM_0_5X"
              highlighted={highlightedIds.has("RIGHT_ARM_0_5X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="2.0x"
              hint="11,12"
              orientation="horizontal"
              tileId="RIGHT_ARM_2_0X"
              highlighted={highlightedIds.has("RIGHT_ARM_2_0X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="1.1x"
              hint="9,10"
              orientation="horizontal"
              tileId="RIGHT_ARM_1_1X"
              highlighted={highlightedIds.has("RIGHT_ARM_1_1X")}
            />
            <Ludo30xMultiplierTile
              kind="white"
              label="0.9x"
              hint="7,8"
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
            scanning={scanColor === "BLUE"}
            dimmed={dimmedCorner === "BLUE"}
            roleHint={roleHintFor("BLUE")}
            pendingStake={Number(pendingStakes?.BLUE ?? 0)}
            placedStake={Number(userPlacedByColor?.BLUE ?? 0)}
            totalStake={roundColorTotals.BLUE ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />

          {/* Bottom Arm */}
          <VerticalArm prefix="BOTTOM_ARM" highlightedIds={highlightedIds} linked={linkedArms.has("BOTTOM_ARM")} />

          {/* Bottom-right: YELLOW */}
          <ZoneCorner
            color="YELLOW"
            selected={selectedZone === "YELLOW"}
            winningZone={winningZone}
            scanning={scanColor === "YELLOW"}
            dimmed={dimmedCorner === "YELLOW"}
            roleHint={roleHintFor("YELLOW")}
            pendingStake={Number(pendingStakes?.YELLOW ?? 0)}
            placedStake={Number(userPlacedByColor?.YELLOW ?? 0)}
            totalStake={roundColorTotals.YELLOW ?? 0}
            disabled={!canSelectZones}
            onSelectZone={onSelectZone}
          />
        </div>
      </div>

      {/* Authoritative Server Dice Display */}
      <div className="l30x-dice-strip" aria-live="polite">
        <div className="l30x-dice-pair">
          <DieFace
            value={displayDie1}
            rolling={isRolling}
            label={`Dice 1: ${round?.dice1 ?? "pending"}`}
          />
          <DieFace
            value={displayDie2}
            rolling={isRolling}
            label={`Dice 2: ${round?.dice2 ?? "pending"}`}
          />
          <div style={{ fontSize: "0.76rem", lineHeight: 1.25 }}>
            <div style={{ fontWeight: 800, color: "#f5d77a", display: "flex", alignItems: "center", gap: "0.4rem", flexWrap: "wrap" }}>
              <span>
                {isRolling
                  ? "Rolling server dice..."
                  : winningZone
                    ? `Winner: ${winningZone}${crownTriggered ? " · 👑 30X!" : ""}`
                    : ROUND_STATUS_LABELS[round?.status] ?? "Waiting"}
              </span>
              {hasRoundSettlement ? (
                <span className={`l30x-outcome-pill ${roundNet > 0 ? "is-win" : roundNet === 0 ? "is-push" : "is-loss"}`.trim()}>
                  {roundNet > 0 ? `Won ${formatSignedCoins(roundNet)}` : roundNet === 0 ? `Back ${formatCoins(roundPayout)}` : formatSignedCoins(roundNet)}
                </span>
              ) : null}
            </div>
            <div style={{ color: "#b7d7c9", fontSize: "0.68rem" }}>
              {firstSettledSummary
                ? firstSettledSummary
                : !isRolling && round?.diceSum
                  ? `Dice sum: ${round.diceSum}`
                  : isRolling
                    ? "Picking 1 winning zone + 2 dice"
                    : hasPlacedAny
                      ? "✓ Bet confirmed! Waiting for dice roll"
                      : hasPendingAny
                        ? "Next: Press Place Bet to confirm"
                        : "Step 1: Pick chip & tap any color"}
            </div>
          </div>
        </div>
        <div style={{ textAlign: "right", fontSize: "0.72rem", color: "#b7d7c9", flexShrink: 0 }}>
          <div>Table Pot</div>
          <strong style={{ color: "#fff7d6", fontSize: "0.86rem" }}>
            {formatCoins(round?.totalStake ?? 0)}
          </strong>
        </div>
      </div>
    </div>
  );
}
