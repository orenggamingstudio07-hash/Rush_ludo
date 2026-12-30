const { HttpError } = require("../../errors/httpError");

const COLORS = ["RED", "GREEN", "BLUE", "YELLOW"];
const VERTICAL_NEIGHBOR = { RED: "GREEN", GREEN: "RED", BLUE: "YELLOW", YELLOW: "BLUE" };
const HORIZONTAL_NEIGHBOR = { RED: "BLUE", BLUE: "RED", GREEN: "YELLOW", YELLOW: "GREEN" };
const ACTIVE_ROUND_STATUSES = ["BETTING_OPEN", "BETTING_LOCKED", "ROLLING", "SETTLING", "RESULT"];

function calculateMaxTableLiability(colorTotalsCoins = {}, multipliersBps = {}) {
  const crownBps = Number(multipliersBps.CROWN_30X ?? 300000);
  const vertMaxBps = Number(multipliersBps.VERT_GREEN_2_0X ?? 20000);
  const horizMaxBps = Number(multipliersBps.HORIZ_2_0X ?? 20000);

  let worstZone = "RED";
  let maxLiability = 0;

  for (const candidate of COLORS) {
    const directStake = Number(colorTotalsCoins[candidate] ?? 0);
    const vertStake = Number(colorTotalsCoins[VERTICAL_NEIGHBOR[candidate]] ?? 0);
    const horizStake = Number(colorTotalsCoins[HORIZONTAL_NEIGHBOR[candidate]] ?? 0);

    const candidateLiability =
      Math.floor((directStake * crownBps + 5000) / 10000) +
      Math.floor((vertStake * vertMaxBps + 5000) / 10000) +
      Math.floor((horizStake * horizMaxBps + 5000) / 10000);

    if (candidateLiability >= maxLiability) {
      maxLiability = candidateLiability;
      worstZone = candidate;
    }
  }

  return {
    worstCaseWinningZone: worstZone,
    worstCaseLiabilityCoins: maxLiability,
  };
}

function serializeRound(doc) {
  return {
    id: String(doc._id),
    roundNumber: Number(doc.roundNumber),
    tableId: doc.tableId,
    configVersion: Number(doc.configVersion ?? 1),
    status: doc.status,
    bettingStartsAt: doc.bettingStartsAt ?? null,
    bettingEndsAt: doc.bettingEndsAt ?? null,
    lockedAt: doc.lockedAt ?? null,
    rolledAt: doc.rolledAt ?? null,
    settledAt: doc.settledAt ?? null,
    completedAt: doc.completedAt ?? null,
    winningZone: doc.winningZone ?? null,
    dice1: doc.dice1 ?? null,
    dice2: doc.dice2 ?? null,
    diceSum: doc.diceSum ?? null,
    crownTriggered: Boolean(doc.crownTriggered),
    rngAuditHash: doc.rngAuditHash ?? null,
    colorTotalsCoins: doc.colorTotalsCoins || { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 },
    betCount: Number(doc.betCount ?? 0),
    playerCount: Number(doc.playerCount ?? 0),
    totalStakeCoins: Number(doc.totalStakeCoins ?? 0),
    totalPayoutCoins: Number(doc.totalPayoutCoins ?? 0),
    houseNetProfitCoins: Number(doc.houseNetProfitCoins ?? 0),
  };
}

function serializeBet(doc, { redactUser = false } = {}) {
  return {
    id: String(doc._id),
    roundId: doc.roundId,
    roundNumber: Number(doc.roundNumber ?? 0),
    tableId: doc.tableId,
    userId: redactUser ? `${String(doc.userId).slice(0, 8)}***` : doc.userId,
    displayName: doc.displayName,
    operatorId: doc.operatorId || "GUEST",
    isAutoRoll: Boolean(doc.isAutoRoll),
    autoRollPlanId: doc.autoRollPlanId ?? null,
    selections: (doc.selections || []).map((s) => ({
      color: s.color,
      stakeCoins: Number(s.stakeCoins ?? 0),
      outcomeCode: s.outcomeCode ?? null,
      multiplierBps: s.multiplierBps ?? null,
      rawPayoutCoins: s.rawPayoutCoins ?? null,
      allocatedPayoutCoins: s.allocatedPayoutCoins ?? null,
      netProfitCoins: s.netProfitCoins ?? null,
    })),
    totalStakeCoins: Number(doc.totalStakeCoins ?? 0),
    uncappedTotalPayoutCoins: Number(doc.uncappedTotalPayoutCoins ?? 0),
    capApplied: Boolean(doc.capApplied),
    cappedAmountCoins: Number(doc.cappedAmountCoins ?? 0),
    totalPayoutCoins: Number(doc.totalPayoutCoins ?? 0),
    netProfitCoins: Number(doc.netProfitCoins ?? 0),
    debitTransactionId: redactUser ? null : (doc.debitTransactionId ?? null),
    settlementTransactionId: redactUser ? null : (doc.settlementTransactionId ?? null),
    status: doc.status,
    createdAt: doc.createdAt ?? null,
    settledAt: doc.settledAt ?? null,
  };
}

class Ludo30xRoundsService {
  constructor(database, configService) {
    this.rounds = database.collection("ludo30x_rounds");
    this.bets = database.collection("ludo30x_bets");
    this.participants = database.collection("ludo30x_table_participants");
    this.autoRolls = database.collection("ludo30x_auto_rolls");
    this.configService = configService;
  }

  async getLiveState(tableId = "main") {
    const cleanTableId = String(tableId || "main").trim() || "main";
    const config = await this.configService.getActiveConfig(cleanTableId);
    const activeCutoff = new Date(Date.now() - 5 * 60 * 1000);

    const [currentActive, latestAny, activePlayersCount, activeAutoRollPlansCount] = await Promise.all([
      this.rounds
        .find({ tableId: cleanTableId, status: { $in: ACTIVE_ROUND_STATUSES } })
        .sort({ roundNumber: -1 })
        .limit(1)
        .next(),
      this.rounds
        .find({ tableId: cleanTableId })
        .sort({ roundNumber: -1 })
        .limit(1)
        .next(),
      this.participants.countDocuments({ tableId: cleanTableId, lastSeenAt: { $gte: activeCutoff } }),
      this.autoRolls.countDocuments({ tableId: cleanTableId, status: "ACTIVE" }),
    ]);

    const currentRound = currentActive || latestAny;
    const totals = currentRound?.colorTotalsCoins || { RED: 0, GREEN: 0, BLUE: 0, YELLOW: 0 };
    const { worstCaseWinningZone, worstCaseLiabilityCoins } = calculateMaxTableLiability(
      totals,
      config.multipliersBps,
    );
    const maxCap = Math.max(1, Number(config.maxTableExposureCoins || 5000000));
    const utilizationPercent = Number(((worstCaseLiabilityCoins / maxCap) * 100).toFixed(2));

    return {
      tableId: cleanTableId,
      serverTime: new Date().toISOString(),
      configEnabled: config.enabled,
      operatorSettlementEnabled: config.operatorSettlementEnabled,
      activePlayersCount,
      activeAutoRollPlansCount,
      currentRound: currentRound ? serializeRound(currentRound) : null,
      exposure: {
        maxTableExposureCoins: maxCap,
        worstCaseWinningZone,
        worstCaseLiabilityCoins,
        utilizationPercent,
      },
    };
  }

  async listRounds({ tableId = "main", status = null, crownOnly = false, from = null, to = null, page = 1, limit = 25 } = {}) {
    const filter = { tableId: String(tableId || "main").trim() || "main" };
    if (status && status !== "ALL") filter.status = String(status);
    if (crownOnly) filter.crownTriggered = true;
    if (from || to) {
      filter.createdAt = {
        ...(from && { $gte: from }),
        ...(to && { $lte: to }),
      };
    }

    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 25)));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await Promise.all([
      this.rounds.find(filter).sort({ roundNumber: -1 }).skip(skip).limit(safeLimit).toArray(),
      this.rounds.countDocuments(filter),
    ]);

    return {
      data: rows.map(serializeRound),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async getRoundDetail(roundId, { redactUser = false } = {}) {
    const cleanId = String(roundId || "").trim();
    const round = await this.rounds.findOne({ _id: cleanId });
    if (!round) {
      throw new HttpError(404, "ROUND_NOT_FOUND", `LUDO 30X round "${cleanId}" not found.`);
    }
    const bets = await this.bets.find({ roundId: cleanId }).sort({ createdAt: 1 }).toArray();
    return {
      round: serializeRound(round),
      bets: bets.map((b) => serializeBet(b, { redactUser })),
    };
  }

  async listBets({
    tableId = "main",
    roundId = null,
    userId = null,
    status = null,
    isAutoRoll = null,
    from = null,
    to = null,
    page = 1,
    limit = 25,
    redactUser = false,
  } = {}) {
    const filter = { tableId: String(tableId || "main").trim() || "main" };
    if (roundId) filter.roundId = String(roundId).trim();
    if (userId) filter.userId = String(userId).trim();
    if (status && status !== "ALL") filter.status = String(status);
    if (isAutoRoll === true || isAutoRoll === false) filter.isAutoRoll = isAutoRoll;
    if (from || to) {
      filter.createdAt = {
        ...(from && { $gte: from }),
        ...(to && { $lte: to }),
      };
    }

    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 25)));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await Promise.all([
      this.bets.find(filter).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).toArray(),
      this.bets.countDocuments(filter),
    ]);

    return {
      data: rows.map((b) => serializeBet(b, { redactUser })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }
}

module.exports = {
  Ludo30xRoundsService,
  calculateMaxTableLiability,
};
