/**
 * @typedef {"RED" | "GREEN" | "BLUE" | "YELLOW"} Ludo30xZoneColor
 * @typedef {"BETTING_OPEN" | "BETTING_LOCKED" | "ROLLING" | "SETTLING" | "RESULT" | "COMPLETED" | "VOIDED"} Ludo30xRoundStatus
 * @typedef {"PLACED" | "SETTLED" | "VOID_REFUNDED"} Ludo30xBetStatus
 *
 * @typedef {Object} Ludo30xConfigView
 * @property {number} version
 * @property {string} tableId
 * @property {boolean} enabled
 * @property {boolean} operatorSettlementEnabled
 * @property {string} gameCode
 * @property {number} minBet
 * @property {number} maxBetPerColor
 * @property {number} maxTotalBetPerRound
 * @property {number} maxPayoutPerBet
 * @property {number} maxTableExposure
 * @property {number[]} chipValues
 * @property {number} bettingSeconds
 * @property {number} rollingMillis
 * @property {number} resultPauseMillis
 * @property {number[]} autoRollPresets
 * @property {Record<string, number>} multipliersBps
 *
 * @typedef {Object} Ludo30xZoneEvaluation
 * @property {Ludo30xZoneColor} betColor
 * @property {Ludo30xZoneColor} winningZone
 * @property {string} outcomeCode
 * @property {number} multiplierBps
 * @property {string} boardRegion
 * @property {string} highlightedTileId
 * @property {boolean} isCrown
 *
 * @typedef {Object} Ludo30xRoundView
 * @property {string} roundId
 * @property {number} roundNumber
 * @property {Ludo30xRoundStatus} status
 * @property {string} bettingStartsAt
 * @property {string} bettingEndsAt
 * @property {Ludo30xZoneColor|null} winningZone
 * @property {number|null} dice1
 * @property {number|null} dice2
 * @property {number|null} diceSum
 * @property {boolean} crownTriggered
 * @property {Record<string, number>} colorTotals
 * @property {number} totalStake
 * @property {Record<string, Ludo30xZoneEvaluation>|null} [boardEvaluations]
 *
 * @typedef {Object} Ludo30xBetReceipt
 * @property {string} betId
 * @property {string} roundId
 * @property {number} roundNumber
 * @property {string} clientRequestId
 * @property {boolean} isAutoRoll
 * @property {Array<Object>} selections
 * @property {number} totalStake
 * @property {number} uncappedTotalPayout
 * @property {boolean} capApplied
 * @property {number} cappedAmount
 * @property {number} totalPayout
 * @property {number} netProfit
 * @property {Ludo30xBetStatus} status
 * @property {number} walletBalance
 * @property {string} createdAt
 */

export const LUDO30X_COLORS = ["RED", "GREEN", "BLUE", "YELLOW"];

export const DEFAULT_CHIPS = [10, 50, 100, 500, 1000, 5000];

export const ZONE_COLOR_META = {
  RED: {
    label: "Red",
    shortLabel: "RED",
    accent: "#ff3535",
    surface: "linear-gradient(145deg, #e02020, #9c0d16)",
    border: "#ff8c8c",
    corner: "top-left",
  },
  GREEN: {
    label: "Green",
    shortLabel: "GREEN",
    accent: "#16c959",
    surface: "linear-gradient(145deg, #13b84f, #06732d)",
    border: "#7cf2a6",
    corner: "top-right",
  },
  BLUE: {
    label: "Blue",
    shortLabel: "BLUE",
    accent: "#1d8df7",
    surface: "linear-gradient(145deg, #1b7ff0, #0d459e)",
    border: "#80c4ff",
    corner: "bottom-left",
  },
  YELLOW: {
    label: "Yellow",
    shortLabel: "YELLOW",
    accent: "#f8c11b",
    surface: "linear-gradient(145deg, #f3bd18, #be8304)",
    border: "#ffe47a",
    corner: "bottom-right",
  },
};

export const ROUND_STATUS_LABELS = {
  BETTING_OPEN: "Betting Open",
  BETTING_LOCKED: "Betting Locked",
  ROLLING: "Rolling Dice",
  SETTLING: "Settling Bets",
  RESULT: "Result",
  COMPLETED: "Completed",
  VOIDED: "Voided",
};

export const ZONE_NEIGHBORS = {
  RED: { vertical: "GREEN", verticalArm: "TOP_ARM", horizontal: "BLUE", horizontalArm: "LEFT_ARM", opposite: "YELLOW" },
  GREEN: { vertical: "RED", verticalArm: "TOP_ARM", horizontal: "YELLOW", horizontalArm: "RIGHT_ARM", opposite: "BLUE" },
  BLUE: { vertical: "YELLOW", verticalArm: "BOTTOM_ARM", horizontal: "RED", horizontalArm: "LEFT_ARM", opposite: "GREEN" },
  YELLOW: { vertical: "BLUE", verticalArm: "BOTTOM_ARM", horizontal: "GREEN", horizontalArm: "RIGHT_ARM", opposite: "RED" },
};

export const OUTCOME_LABELS = {
  CROWN_30X: "👑 Same Color + 6+6 (30X)",
  DIRECT_2_0X: "Direct Win (2.0x)",
  DIRECT_1_1X: "Direct Win (1.1x)",
  VERT_GREEN_2_0X: "Vertical Arm Win (2.0x)",
  VERT_GREEN_1_1X: "Vertical Arm Win (1.1x)",
  VERT_STAR_REFUND: "Gold Star ⭐ (1.0x Back)",
  VERT_BLANK_LOSS: "Blank Tile (0x)",
  HORIZ_2_0X: "Side Arm Win (2.0x)",
  HORIZ_1_1X: "Side Arm Win (1.1x)",
  HORIZ_0_9X: "Side Arm Return (0.9x)",
  HORIZ_0_5X: "Side Arm Return (0.5x)",
  HORIZ_MISS_LOSS: "Side Arm Miss (0x)",
  OPPOSITE_LOSS: "Opposite Corner (0x)",
};

export function formatOutcomeLabel(outcomeCode) {
  if (!outcomeCode) return "";
  return OUTCOME_LABELS[outcomeCode] ?? String(outcomeCode).replace(/_/g, " ");
}

export function formatCoins(value) {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) {
    return "0";
  }
  return Math.trunc(num).toLocaleString("en-IN");
}

export function formatSignedCoins(value) {
  const num = Math.trunc(Number(value ?? 0));
  if (!Number.isFinite(num) || num === 0) {
    return "0";
  }
  const sign = num > 0 ? "+" : "-";
  return `${sign}${Math.abs(num).toLocaleString("en-IN")}`;
}

export function formatMultiplierFromBps(bps) {
  const safe = Number(bps ?? 0);
  if (!Number.isFinite(safe) || safe <= 0) {
    return "0.0x";
  }
  const ratio = safe / 10000;
  return Number.isInteger(ratio) ? `${ratio}.0x` : `${ratio.toFixed(1)}x`;
}

export function generateClientRequestId(prefix = "l30x_web") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;
  }
  const rand = Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Normalizes either Ludo30xBetReceipt or Ludo30xBetDocument into a uniform view shape.
 * @param {any} raw
 */
export function normalizeBetRecord(raw) {
  if (!raw) {
    return null;
  }
  const selections = (raw.selections ?? []).map((sel) => ({
    color: sel.color,
    stakeCoins: Number(sel.stakeCoins ?? sel.stake ?? 0),
    outcomeCode: sel.outcomeCode ?? null,
    multiplierBps: sel.multiplierBps ?? null,
    rawPayoutCoins: sel.rawPayoutCoins ?? null,
    allocatedPayoutCoins: sel.allocatedPayoutCoins ?? null,
    grossPayoutCoins: sel.grossPayoutCoins ?? sel.allocatedPayoutCoins ?? null,
    netProfitCoins: sel.netProfitCoins ?? null,
  }));

  return {
    betId: raw.betId ?? raw.id,
    roundId: raw.roundId,
    roundNumber: Number(raw.roundNumber ?? 0),
    clientRequestId: raw.clientRequestId ?? "",
    isAutoRoll: Boolean(raw.isAutoRoll),
    selections,
    totalStake: Number(raw.totalStake ?? raw.totalStakeCoins ?? 0),
    uncappedTotalPayout: Number(raw.uncappedTotalPayout ?? raw.uncappedTotalPayoutCoins ?? 0),
    capApplied: Boolean(raw.capApplied),
    cappedAmount: Number(raw.cappedAmount ?? raw.cappedAmountCoins ?? 0),
    totalPayout: Number(raw.totalPayout ?? raw.totalPayoutCoins ?? 0),
    netProfit: Number(raw.netProfit ?? raw.netProfitCoins ?? 0),
    status: raw.status ?? "PLACED",
    walletBalance: raw.walletBalance !== undefined ? Number(raw.walletBalance) : null,
    createdAt: raw.createdAt ?? null,
  };
}

/**
 * Computes conservative client-side validation & max potential Crown return preview for UX only.
 * Authoritative validation & settlement always happen on the server.
 */
export function validatePendingSelections(
  stakeByColor,
  config,
  existingPlacedBets = [],
  availableBalance = null,
) {
  const entries = LUDO30X_COLORS
    .map((color) => ({ color, stake: Math.trunc(Number(stakeByColor?.[color] ?? 0)) }))
    .filter((item) => item.stake > 0);

  if (entries.length === 0) {
    return {
      valid: false,
      selections: [],
      totalStake: 0,
      maxEstimatedPayout: 0,
      capWouldApply: false,
      reason: "Select at least one zone and chip amount.",
    };
  }

  const minBet = Number(config?.minBet ?? 10);
  const maxPerColor = Number(config?.maxBetPerColor ?? 10000);
  const maxPerRound = Number(config?.maxTotalBetPerRound ?? 25000);
  const maxPayout = Number(config?.maxPayoutPerBet ?? 300000);

  const existingByColor = { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
  let existingRoundTotal = 0;

  for (const rawBet of existingPlacedBets ?? []) {
    const bet = normalizeBetRecord(rawBet);
    if (!bet || bet.status !== "PLACED") continue;
    existingRoundTotal += bet.totalStake;
    for (const sel of bet.selections) {
      existingByColor[sel.color] = (existingByColor[sel.color] ?? 0) + sel.stakeCoins;
    }
  }

  let totalStake = 0;
  for (const { color, stake } of entries) {
    if (stake < minBet) {
      return {
        valid: false,
        selections: entries,
        totalStake,
        maxEstimatedPayout: 0,
        capWouldApply: false,
        reason: `${color} stake must be at least ${formatCoins(minBet)} coins.`,
      };
    }
    if (stake % 10 !== 0) {
      return {
        valid: false,
        selections: entries,
        totalStake,
        maxEstimatedPayout: 0,
        capWouldApply: false,
        reason: `${color} stake must be a multiple of 10 coins.`,
      };
    }
    if (existingByColor[color] + stake > maxPerColor) {
      const remainingColor = Math.max(0, maxPerColor - existingByColor[color]);
      return {
        valid: false,
        selections: entries,
        totalStake,
        maxEstimatedPayout: 0,
        capWouldApply: false,
        reason: `${color} limit is ${formatCoins(maxPerColor)} coins (${formatCoins(remainingColor)} remaining this round).`,
      };
    }
    totalStake += stake;
  }

  if (existingRoundTotal + totalStake > maxPerRound) {
    const remainingRound = Math.max(0, maxPerRound - existingRoundTotal);
    return {
      valid: false,
      selections: entries,
      totalStake,
      maxEstimatedPayout: 0,
      capWouldApply: false,
      reason: `Round limit is ${formatCoins(maxPerRound)} coins (${formatCoins(remainingRound)} remaining).`,
    };
  }

  if (availableBalance !== null && totalStake > availableBalance) {
    return {
      valid: false,
      selections: entries,
      totalStake,
      maxEstimatedPayout: 0,
      capWouldApply: false,
      reason: `Insufficient wallet balance (${formatCoins(availableBalance)} available).`,
    };
  }

  // Max theoretical single-outcome return across all 4 winning zone candidates with Crown (6,6):
  // Candidate zone gets 30.0x, vertical and horizontal neighbors get 2.0x, opposite gets 0x.
  const crownBps = Number(config?.multipliersBps?.CROWN_30X ?? 300000);
  const neighborBps = Number(config?.multipliersBps?.DIRECT_2_0X ?? 20000);
  const oppMap = { RED: "YELLOW", YELLOW: "RED", GREEN: "BLUE", BLUE: "GREEN" };
  let bestUncapped = 0;

  for (const winner of LUDO30X_COLORS) {
    let candidateSum = 0;
    for (const { color, stake } of entries) {
      const bps = color === winner ? crownBps : color === oppMap[winner] ? 0 : neighborBps;
      candidateSum += Math.floor((stake * bps + 5000) / 10000);
    }
    if (candidateSum > bestUncapped) {
      bestUncapped = candidateSum;
    }
  }

  return {
    valid: true,
    selections: entries,
    totalStake,
    maxEstimatedPayout: Math.min(bestUncapped, maxPayout),
    uncappedEstimatedPayout: bestUncapped,
    capWouldApply: bestUncapped > maxPayout,
    reason: null,
  };
}
