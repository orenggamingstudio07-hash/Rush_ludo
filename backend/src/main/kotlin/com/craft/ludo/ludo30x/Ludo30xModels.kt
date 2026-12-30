package com.craft.ludo.ludo30x

import com.craft.ludo.shared.support.newId
import org.springframework.data.annotation.Id
import org.springframework.data.annotation.Version
import org.springframework.data.mongodb.core.mapping.Document
import java.time.Instant

/**
 * Fixed numeric scale helpers keeping monetary coins ([Long]) strictly separate from
 * multiplier basis points ([Int]).
 *
 * - Monetary amounts are whole base units ("coins", `Long`), e.g. `10_000L` coins.
 * - Multipliers are expressed in basis points (`Int`) where `10_000 bps == 1.0000x`,
 *   so `30.0x` Crown == `300_000 bps`, `2.0x` == `20_000 bps`, `0.5x` == `5_000 bps`.
 */
object Ludo30xUnits {
    const val BPS_SCALE: Int = 10_000
    const val BPS_HALF_ROUND: Long = 5_000L
    const val MODEL_1_STATE_COUNT: Int = 144
    const val MODEL_1_TOTAL_PAYOUT_NUMERATOR_BPS: Long = 13_730_000L // 137.3x across 144 states => 95.3472% RTP

    /** Computes deterministic integer payout in coins (round-half-up) capped at [maxPayoutCoins]. */
    fun computePayoutCoins(stakeCoins: Long, multiplierBps: Int, maxPayoutCoins: Long? = null): Long {
        require(stakeCoins >= 0L) { "stakeCoins must be non-negative." }
        require(multiplierBps >= 0) { "multiplierBps must be non-negative." }
        val numerator = Math.multiplyExact(stakeCoins, multiplierBps.toLong()) + BPS_HALF_ROUND
        val rawPayout = numerator / BPS_SCALE
        return if (maxPayoutCoins != null) minOf(rawPayout, maxPayoutCoins) else rawPayout
    }
}

enum class Ludo30xZoneColor {
    RED,
    GREEN,
    BLUE,
    YELLOW,
    ;

    fun verticalNeighbor(): Ludo30xZoneColor = when (this) {
        RED -> GREEN
        GREEN -> RED
        BLUE -> YELLOW
        YELLOW -> BLUE
    }

    fun horizontalNeighbor(): Ludo30xZoneColor = when (this) {
        RED -> BLUE
        BLUE -> RED
        GREEN -> YELLOW
        YELLOW -> GREEN
    }

    fun opposite(): Ludo30xZoneColor = when (this) {
        RED -> YELLOW
        YELLOW -> RED
        GREEN -> BLUE
        BLUE -> GREEN
    }
}

enum class Ludo30xRoundStatus {
    BETTING_OPEN,
    BETTING_LOCKED,
    ROLLING,
    SETTLING,
    RESULT,
    COMPLETED,
    VOIDED,
}

/**
 * Canonical Model 1 outcome codes mapped to exact basis-point multipliers (`10_000 bps = 1.0x`).
 */
enum class Ludo30xOutcomeCode(val defaultMultiplierBps: Int) {
    CROWN_30X(300_000),
    DIRECT_2_0X(20_000),
    DIRECT_1_1X(11_000),
    VERT_GREEN_2_0X(20_000),
    VERT_GREEN_1_1X(11_000),
    VERT_STAR_REFUND(10_000),
    VERT_BLANK_LOSS(0),
    HORIZ_2_0X(20_000),
    HORIZ_1_1X(11_000),
    HORIZ_0_9X(9_000),
    HORIZ_0_5X(5_000),
    HORIZ_MISS_LOSS(0),
    OPPOSITE_LOSS(0),
    ;

    companion object {
        fun defaultMultiplierMapBps(): Map<String, Int> =
            entries.associate { it.name to it.defaultMultiplierBps }
    }
}

enum class Ludo30xBetStatus {
    PLACED,
    SETTLED,
    VOID_REFUNDED,
}

enum class Ludo30xAutoRollStatus {
    ACTIVE,
    COMPLETED,
    STOPPED_USER,
    STOPPED_ADMIN,
    STOPPED_INSUFFICIENT_FUNDS,
    STOPPED_WIN_LIMIT,
    STOPPED_LOSS_LIMIT,
    STOPPED_TABLE_DISABLED,
}

enum class Ludo30xOutboxStatus {
    PENDING,
    SENT,
    FAILED_RETRY,
    DEAD_LETTER,
}

enum class Ludo30xOutboxTxType {
    LUDO30X_PAYOUT,
    LUDO30X_PARTIAL_PAYOUT,
    LUDO30X_REFUND,
    LUDO30X_VOID_REFUND,
}

/**
 * Versioned table configuration snapshot in `ludo30x_configs`.
 * Monetary bounds end in `Coins` ([Long]); multipliers use basis points (`Bps`, [Int]).
 */
@Document("ludo30x_configs")
data class Ludo30xConfigDocument(
    @Id
    val id: String = newId("cfg30x"),
    val version: Int = 1,
    val active: Boolean = true,
    val tableId: String = "main",
    val enabled: Boolean = false,
    val operatorSettlementEnabled: Boolean = false,
    val gameCode: String = "LUDO30X",
    val operatorGameId: Int? = null,
    val minBetCoins: Long = 10L,
    val maxBetPerColorCoins: Long = 10_000L,
    val maxTotalBetPerRoundCoins: Long = 25_000L,
    /**
     * Maximum gross payout in **coins** allowed on a single bet slip (`Ludo30xBetDocument.totalPayoutCoins`).
     * Default `300_000L` coins equals `maxBetPerColorCoins (10_000L) * 30X Crown` and is NOT a basis-points value.
     */
    val maxPayoutPerBetCoins: Long = 300_000L,
    val maxTableExposureCoins: Long = 5_000_000L,
    val chipValuesCoins: List<Long> = listOf(10L, 50L, 100L, 500L, 1_000L, 5_000L),
    val bettingSeconds: Int = 15,
    val betLockBufferMillis: Long = 1_000L,
    val rollingMillis: Long = 3_000L,
    val resultPauseMillis: Long = 4_000L,
    val autoRollPresets: List<Int> = listOf(5, 10, 20),
    val maxUnlimitedAutoRolls: Int = 500,
    val multipliersBps: Map<String, Int> = Ludo30xOutcomeCode.defaultMultiplierMapBps(),
    val updatedBy: String = "system-seed",
    val updatedAt: Instant = Instant.now(),
)

/**
 * Server-authoritative shared round lifecycle state stored in `ludo30x_rounds`.
 */
@Document("ludo30x_rounds")
data class Ludo30xRoundDocument(
    @Id
    val id: String = newId("l30x_rnd"),
    val roundNumber: Long,
    val tableId: String,
    val configVersion: Int,
    val status: Ludo30xRoundStatus = Ludo30xRoundStatus.BETTING_OPEN,
    val bettingStartsAt: Instant,
    val bettingEndsAt: Instant,
    val lockedAt: Instant? = null,
    val rolledAt: Instant? = null,
    val settledAt: Instant? = null,
    val completedAt: Instant? = null,
    val winningZone: Ludo30xZoneColor? = null,
    val dice1: Int? = null,
    val dice2: Int? = null,
    val diceSum: Int? = null,
    val crownTriggered: Boolean = false,
    val rngAuditHash: String? = null,
    val colorTotalsCoins: Map<Ludo30xZoneColor, Long> = Ludo30xZoneColor.entries.associateWith { 0L },
    val betCount: Int = 0,
    val playerCount: Int = 0,
    val totalStakeCoins: Long = 0L,
    val totalPayoutCoins: Long = 0L,
    val houseNetProfitCoins: Long = 0L,
    val createdAt: Instant = Instant.now(),
    val updatedAt: Instant = Instant.now(),
    @Version
    val version: Long? = null,
)

data class Ludo30xBetSelection(
    val color: Ludo30xZoneColor,
    val stakeCoins: Long,
    val outcomeCode: Ludo30xOutcomeCode? = null,
    val multiplierBps: Int? = null,
    val rawPayoutCoins: Long? = null,
    val allocatedPayoutCoins: Long? = null,
    val grossPayoutCoins: Long? = null,
    val netProfitCoins: Long? = null,
)

/**
 * Immutable idempotent bet slip in `ludo30x_bets`.
 */
@Document("ludo30x_bets")
data class Ludo30xBetDocument(
    @Id
    val id: String = newId("l30x_bet"),
    val roundId: String,
    val roundNumber: Long,
    val tableId: String,
    val userId: String,
    val displayName: String,
    val avatarId: String,
    val operatorId: String = "GUEST",
    val operatorUserId: String? = null,
    val clientRequestId: String,
    val isAutoRoll: Boolean = false,
    val autoRollPlanId: String? = null,
    val selections: List<Ludo30xBetSelection>,
    val totalStakeCoins: Long,
    val uncappedTotalPayoutCoins: Long = 0L,
    val capApplied: Boolean = false,
    val cappedAmountCoins: Long = 0L,
    val totalPayoutCoins: Long = 0L,
    val netProfitCoins: Long = 0L,
    val debitTransactionId: String,
    val settlementTransactionId: String? = null,
    val status: Ludo30xBetStatus = Ludo30xBetStatus.PLACED,
    val createdAt: Instant = Instant.now(),
    val settledAt: Instant? = null,
)

data class Ludo30xAutoRollSelection(
    val color: Ludo30xZoneColor,
    val stakeCoins: Long,
)

/**
 * Server-managed Auto Roll plan in `ludo30x_auto_rolls`.
 */
@Document("ludo30x_auto_rolls")
data class Ludo30xAutoRollDocument(
    @Id
    val id: String = newId("l30x_ar"),
    val userId: String,
    val tableId: String,
    val selections: List<Ludo30xAutoRollSelection>,
    val requestedRounds: Int? = null,
    val startFromRoundNumber: Long = 0L,
    val lastExecutedRoundNumber: Long = 0L,
    val maxRoundsCap: Int = 500,
    val executedRounds: Int = 0,
    val remainingRounds: Int,
    val stopOnWinAmountCoins: Long? = null,
    val stopOnCrown: Boolean = false,
    val stopLossLimitCoins: Long? = null,
    val cumulativeNetProfitCoins: Long = 0L,
    val status: Ludo30xAutoRollStatus = Ludo30xAutoRollStatus.ACTIVE,
    val createdAt: Instant = Instant.now(),
    val updatedAt: Instant = Instant.now(),
    @Version
    val version: Long? = null,
)

/**
 * Lightweight table presence record in `ludo30x_table_participants` (5-minute TTL).
 */
@Document("ludo30x_table_participants")
data class Ludo30xParticipantDocument(
    @Id
    val id: String,
    val tableId: String,
    val userId: String,
    val displayName: String,
    val avatarId: String,
    val joinedAt: Instant = Instant.now(),
    val lastSeenAt: Instant = Instant.now(),
) {
    companion object {
        fun compositeId(tableId: String, userId: String): String = "$tableId::$userId"
    }
}

/**
 * Transactional outbox record for external operator credits in `ludo30x_credit_outbox`.
 */
@Document("ludo30x_credit_outbox")
data class Ludo30xCreditOutboxDocument(
    @Id
    val id: String = newId("l30x_obx"),
    val betId: String,
    val roundId: String,
    val userId: String,
    val operatorId: String? = null,
    val operatorUserId: String? = null,
    val txType: Ludo30xOutboxTxType,
    val amountCoins: Long,
    val tranId: String,
    val status: Ludo30xOutboxStatus = Ludo30xOutboxStatus.PENDING,
    val attempts: Int = 0,
    val nextRetryAt: Instant = Instant.now(),
    val lastError: String? = null,
    val createdAt: Instant = Instant.now(),
    val sentAt: Instant? = null,
)

/**
 * Immutable admin audit trail record stored in `admin_audit_logs`.
 */
@Document("admin_audit_logs")
data class AdminAuditLogDocument(
    @Id
    val id: String = newId("aud"),
    val adminId: String,
    val adminEmail: String,
    val role: String,
    val action: String,
    val targetType: String,
    val targetId: String,
    val before: Map<String, Any?>? = null,
    val after: Map<String, Any?>? = null,
    val reason: String,
    val ip: String? = null,
    val createdAt: Instant = Instant.now(),
)
