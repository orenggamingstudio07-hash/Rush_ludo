const { HttpError } = require("../../errors/httpError");

class Ludo30xOpsService {
  constructor(database, configService, auditLogService) {
    this.autoRolls = database.collection("ludo30x_auto_rolls");
    this.outbox = database.collection("ludo30x_credit_outbox");
    this.configService = configService;
    this.auditLogService = auditLogService;
  }

  async listAutoRolls({ tableId = "main", status = null, userId = null, page = 1, limit = 25, redactUser = false } = {}) {
    const filter = { tableId: String(tableId || "main").trim() || "main" };
    if (status && status !== "ALL") filter.status = String(status);
    if (userId) filter.userId = String(userId).trim();

    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 25)));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await Promise.all([
      this.autoRolls.find(filter).sort({ updatedAt: -1 }).skip(skip).limit(safeLimit).toArray(),
      this.autoRolls.countDocuments(filter),
    ]);

    return {
      data: rows.map((p) => ({
        id: String(p._id),
        userId: redactUser ? `${String(p.userId).slice(0, 8)}***` : p.userId,
        tableId: p.tableId,
        selections: (p.selections || []).map((s) => ({
          color: s.color,
          stakeCoins: Number(s.stakeCoins ?? 0),
        })),
        requestedRounds: p.requestedRounds ?? null,
        startFromRoundNumber: Number(p.startFromRoundNumber ?? 0),
        lastExecutedRoundNumber: Number(p.lastExecutedRoundNumber ?? 0),
        executedRounds: Number(p.executedRounds ?? 0),
        remainingRounds: Number(p.remainingRounds ?? 0),
        cumulativeNetProfitCoins: Number(p.cumulativeNetProfitCoins ?? 0),
        stopOnCrown: Boolean(p.stopOnCrown),
        stopOnWinAmountCoins: p.stopOnWinAmountCoins ?? null,
        stopLossLimitCoins: p.stopLossLimitCoins ?? null,
        status: p.status,
        createdAt: p.createdAt ?? null,
        updatedAt: p.updatedAt ?? null,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async stopAutoRollPlan({ planId, reason, admin, ip = null }) {
    const cleanId = String(planId || "").trim();
    const cleanReason = String(reason || "").trim();
    if (cleanReason.length < 3 || cleanReason.length > 300) {
      throw new HttpError(400, "INVALID_REASON", "Stop reason (3-300 characters) is required.");
    }

    const now = new Date();
    const existing = await this.autoRolls.findOne({ _id: cleanId });
    if (!existing) {
      throw new HttpError(404, "AUTO_ROLL_NOT_FOUND", `Auto Roll plan "${cleanId}" not found.`);
    }

    const updated = await this.autoRolls.findOneAndUpdate(
      { _id: cleanId, status: "ACTIVE" },
      { $set: { status: "STOPPED_ADMIN", updatedAt: now } },
      { returnDocument: "after" },
    );

    if (!updated) {
      throw new HttpError(409, "AUTO_ROLL_NOT_ACTIVE", `Auto Roll plan "${cleanId}" is already ${existing.status}.`);
    }

    await this.auditLogService.recordAudit({
      admin,
      action: "LUDO30X_AUTOROLL_STOP",
      targetType: "LUDO30X_AUTO_ROLL",
      targetId: cleanId,
      before: { status: existing.status, remainingRounds: existing.remainingRounds },
      after: { status: updated.status, remainingRounds: updated.remainingRounds },
      reason: cleanReason,
      ip,
    });

    return {
      stopped: true,
      id: String(updated._id),
      status: updated.status,
    };
  }

  async listOutbox({ tableId = "main", status = null, page = 1, limit = 25 } = {}) {
    const config = await this.configService.getActiveConfig(tableId);
    const filter = {};
    if (status && status !== "ALL") filter.status = String(status);

    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 25)));
    const skip = (safePage - 1) * safeLimit;

    const [rows, total] = await Promise.all([
      this.outbox.find(filter).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).toArray(),
      this.outbox.countDocuments(filter),
    ]);

    return {
      operatorSettlementEnabled: config.operatorSettlementEnabled,
      operatorGameId: config.operatorGameId,
      blockedReason: "External operator settlement and ttype dispatch remain disabled pending Q4 written provider contract.",
      data: rows.map((entry) => ({
        id: String(entry._id),
        betId: entry.betId,
        roundId: entry.roundId,
        userId: entry.userId,
        operatorId: entry.operatorId ?? null,
        txType: entry.txType,
        amountCoins: Number(entry.amountCoins ?? 0),
        tranId: entry.tranId,
        status: entry.status,
        attempts: Number(entry.attempts ?? 0),
        lastError: entry.lastError ?? null,
        createdAt: entry.createdAt ?? null,
        sentAt: entry.sentAt ?? null,
      })),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async retryOutboxEntry({ id, tableId = "main", admin, ip = null }) {
    const config = await this.configService.getActiveConfig(tableId);
    if (!config.operatorSettlementEnabled || !config.operatorGameId) {
      await this.auditLogService.recordAudit({
        admin,
        action: "LUDO30X_OUTBOX_RETRY_BLOCKED",
        targetType: "LUDO30X_CREDIT_OUTBOX",
        targetId: String(id || "unknown"),
        reason: "Blocked manual outbox retry while Q4 operator settlement is disabled",
        ip,
      });
      throw new HttpError(
        423,
        "Q4_OPERATOR_LOCKED",
        "External operator credit outbox retry is locked while operatorSettlementEnabled=false or operatorGameId is empty (Q4).",
      );
    }

    throw new HttpError(423, "Q4_OPERATOR_LOCKED", "External dispatch requires Stage 8 provider contract sign-off.");
  }
}

module.exports = { Ludo30xOpsService };
