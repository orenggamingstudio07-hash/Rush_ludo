const THEORETICAL_RTP_PERCENT = 95.3472;
const DEFAULT_TIMEZONE = "Asia/Kolkata";

function sanitizeCsvCell(value) {
  const str = value === null || value === undefined ? "" : String(value);
  // Neutralize CSV formula injection (=, +, -, @, tab, CR)
  const needsPrefix = /^[=+\-@\t\r]/.test(str);
  const safe = needsPrefix ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replaceAll('"', '""')}"`;
  }
  return safe;
}

class Ludo30xProfitLossService {
  constructor(database, configService, auditLogService) {
    this.rounds = database.collection("ludo30x_rounds");
    this.bets = database.collection("ludo30x_bets");
    this.configService = configService;
    this.auditLogService = auditLogService;
  }

  async getSummary({ tableId = "main", from = null, to = null, operatorId = null } = {}) {
    const cleanTableId = String(tableId || "main").trim() || "main";
    const config = await this.configService.getActiveConfig(cleanTableId);

    const roundDateFilter = from || to
      ? { settledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }
      : {};
    const betDateFilter = from || to
      ? { settledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } }
      : {};

    const roundMatch = {
      tableId: cleanTableId,
      status: { $in: ["COMPLETED", "VOIDED"] },
      ...roundDateFilter,
    };
    const betMatch = {
      tableId: cleanTableId,
      status: { $in: ["SETTLED", "VOID_REFUNDED"] },
      ...(operatorId && operatorId !== "all" ? { operatorId: String(operatorId) } : {}),
      ...betDateFilter,
    };

    const [roundAgg, operatorAgg, dailyAgg] = await Promise.all([
      this.rounds.aggregate([
        { $match: roundMatch },
        {
          $group: {
            _id: null,
            roundsCompleted: { $sum: { $cond: [{ $eq: ["$status", "COMPLETED"] }, 1, 0] } },
            roundsVoided: { $sum: { $cond: [{ $eq: ["$status", "VOIDED"] }, 1, 0] } },
            crownHits: { $sum: { $cond: [{ $eq: ["$crownTriggered", true] }, 1, 0] } },
          },
        },
      ]).toArray(),

      this.bets.aggregate([
        { $match: betMatch },
        {
          $group: {
            _id: { $ifNull: ["$operatorId", "GUEST"] },
            totalBets: { $sum: 1 },
            settledBets: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, 1, 0] } },
            totalStakeCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalStakeCoins", 0] } },
            totalGrossPayoutCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalPayoutCoins", 0] } },
            cappedBetsCount: { $sum: { $cond: [{ $eq: ["$capApplied", true] }, 1, 0] } },
            totalCappedReductionCoins: { $sum: { $ifNull: ["$cappedAmountCoins", 0] } },
            voidRefundedCoins: { $sum: { $cond: [{ $eq: ["$status", "VOID_REFUNDED"] }, "$totalStakeCoins", 0] } },
          },
        },
        { $sort: { totalStakeCoins: -1 } },
      ]).toArray(),

      this.bets.aggregate([
        { $match: betMatch },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: { $ifNull: ["$settledAt", "$createdAt"] },
                timezone: DEFAULT_TIMEZONE,
              },
            },
            betsCount: { $sum: 1 },
            totalStakeCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalStakeCoins", 0] } },
            totalGrossPayoutCoins: { $sum: { $cond: [{ $eq: ["$status", "SETTLED"] }, "$totalPayoutCoins", 0] } },
          },
        },
        { $sort: { _id: -1 } },
        { $limit: 31 },
      ]).toArray(),
    ]);

    const rStats = roundAgg[0] || { roundsCompleted: 0, roundsVoided: 0, crownHits: 0 };

    let totalBets = 0;
    let totalStakeCoins = 0;
    let totalGrossPayoutCoins = 0;
    let cappedBetsCount = 0;
    let totalCappedReductionCoins = 0;
    let voidRefundedCoins = 0;

    const byOperator = operatorAgg.map((row) => {
      const stake = Number(row.totalStakeCoins || 0);
      const payout = Number(row.totalGrossPayoutCoins || 0);
      const profit = stake - payout;
      const rtp = stake > 0 ? Number(((payout / stake) * 100).toFixed(4)) : 0;

      totalBets += Number(row.totalBets || 0);
      totalStakeCoins += stake;
      totalGrossPayoutCoins += payout;
      cappedBetsCount += Number(row.cappedBetsCount || 0);
      totalCappedReductionCoins += Number(row.totalCappedReductionCoins || 0);
      voidRefundedCoins += Number(row.voidRefundedCoins || 0);

      return {
        operatorId: String(row._id || "GUEST"),
        totalBets: Number(row.totalBets || 0),
        totalStakeCoins: stake,
        totalGrossPayoutCoins: payout,
        houseNetProfitCoins: profit,
        observedRtpPercent: rtp,
      };
    });

    const houseNetProfitCoins = totalStakeCoins - totalGrossPayoutCoins;
    const observedRtpPercent =
      totalStakeCoins > 0
        ? Number(((totalGrossPayoutCoins / totalStakeCoins) * 100).toFixed(4))
        : 0;

    const dailySeries = dailyAgg.map((d) => {
      const stake = Number(d.totalStakeCoins || 0);
      const payout = Number(d.totalGrossPayoutCoins || 0);
      return {
        dateIst: d._id,
        betsCount: Number(d.betsCount || 0),
        totalStakeCoins: stake,
        totalGrossPayoutCoins: payout,
        houseNetProfitCoins: stake - payout,
        observedRtpPercent: stake > 0 ? Number(((payout / stake) * 100).toFixed(4)) : 0,
      };
    });

    return {
      currency: "COINS",
      timezone: DEFAULT_TIMEZONE,
      mode: config.operatorSettlementEnabled ? "OPERATOR" : "GUEST_LOCAL_COIN",
      operatorSettlementEnabled: config.operatorSettlementEnabled,
      theoreticalRtpPercent: THEORETICAL_RTP_PERCENT,
      totals: {
        roundsCompleted: Number(rStats.roundsCompleted || 0),
        roundsVoided: Number(rStats.roundsVoided || 0),
        crownHits: Number(rStats.crownHits || 0),
        totalBets,
        totalStakeCoins,
        totalGrossPayoutCoins,
        houseNetProfitCoins,
        observedRtpPercent,
        rtpDriftPercent: Number((observedRtpPercent - THEORETICAL_RTP_PERCENT).toFixed(4)),
        cappedBetsCount,
        totalCappedReductionCoins,
        voidRefundedCoins,
      },
      byOperator,
      dailySeries,
    };
  }

  async exportCsv({ type = "pnl", tableId = "main", from = null, to = null, operatorId = null, admin, ip = null }) {
    let lines = [];
    const cleanType = String(type || "pnl").toLowerCase();

    if (cleanType === "rounds") {
      const filter = {
        tableId,
        ...(from || to ? { createdAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {}),
      };
      const rows = await this.rounds.find(filter).sort({ roundNumber: -1 }).limit(1000).toArray();
      lines.push(["RoundId", "RoundNumber", "Status", "WinningZone", "Dice1", "Dice2", "Crown30X", "TotalStakeCoins", "TotalPayoutCoins", "HouseNetProfitCoins", "SettledAt"].join(","));
      for (const r of rows) {
        lines.push([
          r._id, r.roundNumber, r.status, r.winningZone || "", r.dice1 ?? "", r.dice2 ?? "",
          Boolean(r.crownTriggered), r.totalStakeCoins ?? 0, r.totalPayoutCoins ?? 0,
          r.houseNetProfitCoins ?? 0, r.settledAt ? new Date(r.settledAt).toISOString() : "",
        ].map(sanitizeCsvCell).join(","));
      }
    } else if (cleanType === "bets") {
      const filter = {
        tableId,
        ...(operatorId && operatorId !== "all" ? { operatorId } : {}),
        ...(from || to ? { settledAt: { ...(from && { $gte: from }), ...(to && { $lte: to }) } } : {}),
      };
      const rows = await this.bets.find(filter).sort({ createdAt: -1 }).limit(2000).toArray();
      lines.push(["BetId", "RoundNumber", "UserId", "DisplayName", "OperatorId", "AutoRoll", "TotalStakeCoins", "UncappedPayoutCoins", "CapApplied", "TotalPayoutCoins", "NetProfitCoins", "Status", "CreatedAt"].join(","));
      for (const b of rows) {
        lines.push([
          b._id, b.roundNumber, b.userId, b.displayName, b.operatorId || "GUEST",
          Boolean(b.isAutoRoll), b.totalStakeCoins ?? 0, b.uncappedTotalPayoutCoins ?? 0,
          Boolean(b.capApplied), b.totalPayoutCoins ?? 0, b.netProfitCoins ?? 0,
          b.status, b.createdAt ? new Date(b.createdAt).toISOString() : "",
        ].map(sanitizeCsvCell).join(","));
      }
    } else {
      const summary = await this.getSummary({ tableId, from, to, operatorId });
      lines.push(["DateIST", "BetsCount", "TotalStakeCoins", "TotalGrossPayoutCoins", "HouseNetProfitCoins", "ObservedRtpPercent"].join(","));
      for (const d of summary.dailySeries) {
        lines.push([
          d.dateIst, d.betsCount, d.totalStakeCoins, d.totalGrossPayoutCoins, d.houseNetProfitCoins, d.observedRtpPercent,
        ].map(sanitizeCsvCell).join(","));
      }
    }

    await this.auditLogService.recordAudit({
      admin,
      action: "LUDO30X_REPORT_EXPORT",
      targetType: "LUDO30X_REPORT",
      targetId: `${tableId}:${cleanType}`,
      after: { rowCount: Math.max(0, lines.length - 1), timezone: DEFAULT_TIMEZONE },
      reason: `Exported ${cleanType} CSV report`,
      ip,
    });

    return `${lines.join("\n")}\n`;
  }
}

module.exports = {
  Ludo30xProfitLossService,
  sanitizeCsvCell,
  THEORETICAL_RTP_PERCENT,
};
