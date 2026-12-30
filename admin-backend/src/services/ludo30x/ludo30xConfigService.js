const { HttpError } = require("../../errors/httpError");

const CONFIGS_COLLECTION = "ludo30x_configs";

const CANONICAL_MULTIPLIERS_BPS = Object.freeze({
  CROWN_30X: 300000,
  DIRECT_2_0X: 20000,
  DIRECT_1_1X: 11000,
  VERT_GREEN_2_0X: 20000,
  VERT_GREEN_1_1X: 11000,
  VERT_STAR_REFUND: 10000,
  VERT_BLANK_LOSS: 0,
  HORIZ_2_0X: 20000,
  HORIZ_1_1X: 11000,
  HORIZ_0_9X: 9000,
  HORIZ_0_5X: 5000,
  HORIZ_MISS_LOSS: 0,
  OPPOSITE_LOSS: 0,
});

function defaultSeedConfig(tableId = "main", now = new Date()) {
  return {
    _id: `cfg30x_${tableId}_v1`,
    version: 1,
    active: true,
    tableId,
    enabled: false,
    operatorSettlementEnabled: false,
    gameCode: "LUDO30X",
    operatorGameId: null,
    minBetCoins: 10,
    maxBetPerColorCoins: 10000,
    maxTotalBetPerRoundCoins: 25000,
    maxPayoutPerBetCoins: 300000,
    maxTableExposureCoins: 5000000,
    chipValuesCoins: [10, 50, 100, 500, 1000, 5000],
    bettingSeconds: 15,
    betLockBufferMillis: 1000,
    rollingMillis: 3000,
    resultPauseMillis: 4000,
    autoRollPresets: [5, 10, 20],
    maxUnlimitedAutoRolls: 500,
    multipliersBps: { ...CANONICAL_MULTIPLIERS_BPS },
    updatedBy: "system-seed",
    updatedAt: now,
  };
}

function toConfigView(doc) {
  return {
    id: String(doc._id),
    version: Number(doc.version),
    active: Boolean(doc.active),
    tableId: doc.tableId,
    enabled: Boolean(doc.enabled),
    operatorSettlementEnabled: Boolean(doc.operatorSettlementEnabled),
    gameCode: doc.gameCode || "LUDO30X",
    operatorGameId: doc.operatorGameId ?? null,
    minBetCoins: Number(doc.minBetCoins),
    maxBetPerColorCoins: Number(doc.maxBetPerColorCoins),
    maxTotalBetPerRoundCoins: Number(doc.maxTotalBetPerRoundCoins),
    maxPayoutPerBetCoins: Number(doc.maxPayoutPerBetCoins),
    maxTableExposureCoins: Number(doc.maxTableExposureCoins),
    chipValuesCoins: (doc.chipValuesCoins || []).map(Number),
    bettingSeconds: Number(doc.bettingSeconds),
    betLockBufferMillis: Number(doc.betLockBufferMillis),
    rollingMillis: Number(doc.rollingMillis),
    resultPauseMillis: Number(doc.resultPauseMillis),
    autoRollPresets: (doc.autoRollPresets || [5, 10, 20]).map(Number),
    maxUnlimitedAutoRolls: Number(doc.maxUnlimitedAutoRolls ?? 500),
    multipliersBps: { ...(doc.multipliersBps || CANONICAL_MULTIPLIERS_BPS) },
    updatedBy: doc.updatedBy || "system-seed",
    updatedAt: doc.updatedAt,
  };
}

function assertPositiveInt(val, fieldName, min, max) {
  if (!Number.isSafeInteger(val) || val < min || val > max) {
    throw new HttpError(400, "INVALID_CONFIG", `${fieldName} must be an integer between ${min} and ${max}.`);
  }
}

function validateConfigCandidate(candidate) {
  assertPositiveInt(candidate.minBetCoins, "minBetCoins", 10, 10000);
  assertPositiveInt(candidate.maxBetPerColorCoins, "maxBetPerColorCoins", 10, 100000);
  assertPositiveInt(candidate.maxTotalBetPerRoundCoins, "maxTotalBetPerRoundCoins", 10, 250000);
  assertPositiveInt(candidate.maxPayoutPerBetCoins, "maxPayoutPerBetCoins", 10, 10000000);
  assertPositiveInt(candidate.maxTableExposureCoins, "maxTableExposureCoins", 100, 100000000);
  assertPositiveInt(candidate.bettingSeconds, "bettingSeconds", 5, 120);
  assertPositiveInt(candidate.betLockBufferMillis, "betLockBufferMillis", 200, 10000);
  assertPositiveInt(candidate.rollingMillis, "rollingMillis", 500, 15000);
  assertPositiveInt(candidate.resultPauseMillis, "resultPauseMillis", 500, 30000);
  assertPositiveInt(candidate.maxUnlimitedAutoRolls, "maxUnlimitedAutoRolls", 10, 1000);

  if (candidate.minBetCoins % 10 !== 0) {
    throw new HttpError(400, "INVALID_CONFIG", "minBetCoins must be a multiple of 10.");
  }
  if (candidate.minBetCoins > candidate.maxBetPerColorCoins) {
    throw new HttpError(400, "INVALID_CONFIG", "minBetCoins cannot exceed maxBetPerColorCoins.");
  }
  if (candidate.maxBetPerColorCoins > candidate.maxTotalBetPerRoundCoins) {
    throw new HttpError(400, "INVALID_CONFIG", "maxBetPerColorCoins cannot exceed maxTotalBetPerRoundCoins.");
  }
  if (candidate.maxPayoutPerBetCoins < candidate.maxBetPerColorCoins) {
    throw new HttpError(400, "INVALID_CONFIG", "maxPayoutPerBetCoins cannot be less than maxBetPerColorCoins.");
  }
  if (candidate.maxTableExposureCoins < candidate.maxPayoutPerBetCoins) {
    throw new HttpError(400, "INVALID_CONFIG", "maxTableExposureCoins cannot be less than maxPayoutPerBetCoins.");
  }

  if (!Array.isArray(candidate.chipValuesCoins) || candidate.chipValuesCoins.length === 0) {
    throw new HttpError(400, "INVALID_CONFIG", "chipValuesCoins must include at least one chip.");
  }
  const uniqueChips = new Set(candidate.chipValuesCoins);
  if (uniqueChips.size !== candidate.chipValuesCoins.length) {
    throw new HttpError(400, "INVALID_CONFIG", "chipValuesCoins must not contain duplicates.");
  }
  for (const chip of candidate.chipValuesCoins) {
    if (!Number.isSafeInteger(chip) || chip <= 0 || chip % 10 !== 0) {
      throw new HttpError(400, "INVALID_CONFIG", `Chip ${chip} must be a positive multiple of 10.`);
    }
    if (chip < candidate.minBetCoins || chip > candidate.maxBetPerColorCoins) {
      throw new HttpError(
        400,
        "INVALID_CONFIG",
        `Chip ${chip} must lie within [${candidate.minBetCoins}, ${candidate.maxBetPerColorCoins}] coins.`,
      );
    }
  }
  const sortedChips = [...candidate.chipValuesCoins].sort((a, b) => a - b);
  if (candidate.maxTotalBetPerRoundCoins > candidate.maxBetPerColorCoins * 4) {
    throw new HttpError(
      400,
      "INVALID_CONFIG",
      "maxTotalBetPerRoundCoins cannot exceed 4 * maxBetPerColorCoins.",
    );
  }
  const crownBps = Number((candidate.multipliersBps || {}).CROWN_30X ?? CANONICAL_MULTIPLIERS_BPS.CROWN_30X);
  const minRequiredCrownCap = Math.floor((candidate.maxBetPerColorCoins * crownBps + 5000) / 10000);
  if (candidate.maxPayoutPerBetCoins < minRequiredCrownCap) {
    throw new HttpError(
      400,
      "INVALID_CONFIG",
      `maxPayoutPerBetCoins (${candidate.maxPayoutPerBetCoins}) is below full Crown payout for maxBetPerColorCoins (${minRequiredCrownCap}).`,
    );
  }
  if (!sortedChips.some((c) => c === candidate.minBetCoins || (candidate.minBetCoins % c === 0 && c <= candidate.minBetCoins))) {
    throw new HttpError(400, "INVALID_CONFIG", "minBetCoins must be constructible from chipValuesCoins.");
  }

  // Enforce strict Model 1 basis-points immutability matching Kotlin Ludo30xConfigValidator
  const bpsMap = candidate.multipliersBps || {};
  const expectedKeys = Object.keys(CANONICAL_MULTIPLIERS_BPS);
  if (Object.keys(bpsMap).length !== expectedKeys.length) {
    throw new HttpError(400, "INVALID_CONFIG", "Model 1 multipliersBps map size mismatch.");
  }
  for (const key of expectedKeys) {
    if (Number(bpsMap[key]) !== CANONICAL_MULTIPLIERS_BPS[key]) {
      throw new HttpError(
        400,
        "INVALID_CONFIG",
        `Model 1 invariant locked: ${key} must remain ${CANONICAL_MULTIPLIERS_BPS[key]} bps.`,
      );
    }
  }
}

class Ludo30xConfigService {
  constructor(database, auditLogService) {
    this.collection = database.collection(CONFIGS_COLLECTION);
    this.auditLogService = auditLogService;
  }

  async getActiveConfig(tableId = "main") {
    const cleanTableId = String(tableId || "main").trim() || "main";
    let doc = await this.collection
      .find({ tableId: cleanTableId, active: true })
      .sort({ version: -1 })
      .limit(1)
      .next();

    if (!doc) {
      const seed = defaultSeedConfig(cleanTableId);
      try {
        await this.collection.insertOne(seed);
        doc = seed;
      } catch {
        doc = await this.collection
          .find({ tableId: cleanTableId })
          .sort({ version: -1 })
          .limit(1)
          .next();
      }
    }

    return toConfigView(doc);
  }

  async listVersions(tableId = "main", page = 1, limit = 20) {
    const cleanTableId = String(tableId || "main").trim() || "main";
    const safePage = Math.max(1, Math.trunc(Number(page) || 1));
    const safeLimit = Math.min(100, Math.max(1, Math.trunc(Number(limit) || 20)));
    const skip = (safePage - 1) * safeLimit;

    const filter = { tableId: cleanTableId };
    const [rows, total] = await Promise.all([
      this.collection.find(filter).sort({ version: -1 }).skip(skip).limit(safeLimit).toArray(),
      this.collection.countDocuments(filter),
    ]);

    return {
      data: rows.map(toConfigView),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async publishConfigUpdate({ tableId = "main", patch = {}, admin, ip = null }) {
    if (patch.operatorSettlementEnabled === true || (patch.operatorGameId !== undefined && patch.operatorGameId !== null && patch.operatorGameId !== "")) {
      throw new HttpError(
        423,
        "Q4_OPERATOR_LOCKED",
        "External operator settlement and operatorGameId remain locked pending Q4 verification.",
      );
    }

    const reason = String(patch.reason || "").trim();
    if (reason.length < 3 || reason.length > 300) {
      throw new HttpError(400, "INVALID_REASON", "Configuration change reason (3-300 characters) is required.");
    }

    const cleanTableId = String(tableId || patch.tableId || "main").trim() || "main";
    const current = await this.getActiveConfig(cleanTableId);
    const highestDoc = await this.collection
      .find({ tableId: cleanTableId })
      .sort({ version: -1 })
      .limit(1)
      .next();
    const nextVersion = Math.max(current.version, Number(highestDoc?.version || 0)) + 1;
    const now = new Date();

    const candidate = {
      _id: `cfg30x_${cleanTableId}_v${nextVersion}`,
      version: nextVersion,
      active: true,
      tableId: cleanTableId,
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : current.enabled,
      operatorSettlementEnabled: false,
      gameCode: current.gameCode || "LUDO30X",
      operatorGameId: null,
      minBetCoins: patch.minBetCoins !== undefined ? Number(patch.minBetCoins) : current.minBetCoins,
      maxBetPerColorCoins: patch.maxBetPerColorCoins !== undefined ? Number(patch.maxBetPerColorCoins) : current.maxBetPerColorCoins,
      maxTotalBetPerRoundCoins: patch.maxTotalBetPerRoundCoins !== undefined ? Number(patch.maxTotalBetPerRoundCoins) : current.maxTotalBetPerRoundCoins,
      maxPayoutPerBetCoins: patch.maxPayoutPerBetCoins !== undefined ? Number(patch.maxPayoutPerBetCoins) : current.maxPayoutPerBetCoins,
      maxTableExposureCoins: patch.maxTableExposureCoins !== undefined ? Number(patch.maxTableExposureCoins) : current.maxTableExposureCoins,
      chipValuesCoins: Array.isArray(patch.chipValuesCoins)
        ? patch.chipValuesCoins.map(Number).sort((a, b) => a - b)
        : current.chipValuesCoins,
      bettingSeconds: patch.bettingSeconds !== undefined ? Number(patch.bettingSeconds) : current.bettingSeconds,
      betLockBufferMillis: patch.betLockBufferMillis !== undefined ? Number(patch.betLockBufferMillis) : current.betLockBufferMillis,
      rollingMillis: patch.rollingMillis !== undefined ? Number(patch.rollingMillis) : current.rollingMillis,
      resultPauseMillis: patch.resultPauseMillis !== undefined ? Number(patch.resultPauseMillis) : current.resultPauseMillis,
      autoRollPresets: current.autoRollPresets,
      maxUnlimitedAutoRolls: patch.maxUnlimitedAutoRolls !== undefined ? Number(patch.maxUnlimitedAutoRolls) : current.maxUnlimitedAutoRolls,
      multipliersBps: patch.multipliersBps ?? current.multipliersBps,
      updatedBy: admin.email || admin.id,
      updatedAt: now,
    };

    validateConfigCandidate(candidate);

    try {
      await this.collection.insertOne(candidate);
    } catch (err) {
      if (err?.code === 11000) {
        throw new HttpError(
          409,
          "CONCURRENT_CONFIG_UPDATE",
          "Configuration was updated concurrently by another admin. Please reload and retry.",
        );
      }
      throw err;
    }
    await this.collection.updateMany(
      { tableId: cleanTableId, _id: { $ne: candidate._id }, active: true },
      { $set: { active: false } },
    );

    const savedView = toConfigView(candidate);
    await this.auditLogService.recordAudit({
      admin,
      action: "LUDO30X_CONFIG_UPDATE",
      targetType: "LUDO30X_CONFIG",
      targetId: cleanTableId,
      before: current,
      after: savedView,
      reason,
      ip,
    });

    return savedView;
  }
}

module.exports = {
  CANONICAL_MULTIPLIERS_BPS,
  Ludo30xConfigService,
  validateConfigCandidate,
};
