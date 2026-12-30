package com.craft.ludo.ludo30x

import org.springframework.boot.context.properties.ConfigurationProperties
import org.springframework.stereotype.Component
import java.time.Clock
import java.time.Instant

/**
 * Isolated LUDO 30X configuration properties (`app.ludo30x.*`).
 *
 * `operatorSettlementEnabled` stays `false` by default (guest/staging mode),
 * `gameCode` defaults to staging placeholder `LUDO30X`, and `operatorGameId`
 * remains `null` until an official numeric operator ID is supplied.
 */
@ConfigurationProperties(prefix = "app.ludo30x")
data class Ludo30xProperties(
    val enabled: Boolean = false,
    val autoInitIndexes: Boolean = true,
    val tableId: String = "main",
    val gameCode: String = "LUDO30X",
    val operatorGameId: Int? = null,
    val operatorSettlementEnabled: Boolean = false,
    val requireRedisLock: Boolean = false,
    val participantTtlSeconds: Long = 300L,
    val minBetCoins: Long = 10L,
    val maxBetPerColorCoins: Long = 10_000L,
    val maxTotalBetPerRoundCoins: Long = 25_000L,
    /** Coin ceiling on a single bet slip payout (`300_000L` coins = `30x` Crown * `10_000L` color max). */
    val maxPayoutPerBetCoins: Long = 300_000L,
    val maxTableExposureCoins: Long = 5_000_000L,
    val chipValuesCoins: List<Long> = listOf(10L, 50L, 100L, 500L, 1_000L, 5_000L),
    val bettingSeconds: Int = 15,
    val betLockBufferMillis: Long = 1_000L,
    val rollingMillis: Long = 3_000L,
    val resultPauseMillis: Long = 4_000L,
    val autoRollPresets: List<Int> = listOf(5, 10, 20),
    val maxUnlimitedAutoRolls: Int = 500,
) {
    fun toInitialConfigDocument(clock: Clock = Clock.systemUTC()): Ludo30xConfigDocument =
        Ludo30xConfigDocument(
            id = "cfg30x_${tableId}_v1",
            version = 1,
            active = true,
            tableId = tableId,
            enabled = enabled,
            operatorSettlementEnabled = operatorSettlementEnabled,
            gameCode = gameCode,
            operatorGameId = operatorGameId,
            minBetCoins = minBetCoins,
            maxBetPerColorCoins = maxBetPerColorCoins,
            maxTotalBetPerRoundCoins = maxTotalBetPerRoundCoins,
            maxPayoutPerBetCoins = maxPayoutPerBetCoins,
            maxTableExposureCoins = maxTableExposureCoins,
            chipValuesCoins = chipValuesCoins,
            bettingSeconds = bettingSeconds,
            betLockBufferMillis = betLockBufferMillis,
            rollingMillis = rollingMillis,
            resultPauseMillis = resultPauseMillis,
            autoRollPresets = autoRollPresets,
            maxUnlimitedAutoRolls = maxUnlimitedAutoRolls,
            multipliersBps = Ludo30xOutcomeCode.defaultMultiplierMapBps(),
            updatedBy = "system-seed",
            updatedAt = Instant.now(clock),
        )
}

/**
 * Validates LUDO 30X configuration, bet selections, and Auto Roll parameters with strict unit separation
 * between coin amounts ([Long]) and multiplier basis points ([Int]).
 */
@Component
class Ludo30xConfigValidator {
    fun validateConfig(config: Ludo30xConfigDocument): List<String> {
        val errors = mutableListOf<String>()

        if (config.tableId.isBlank()) {
            errors += "tableId must not be blank."
        }
        if (config.version < 1) {
            errors += "version must be >= 1."
        }
        if (config.gameCode.isBlank()) {
            errors += "gameCode must not be blank."
        }
        if (config.operatorGameId != null && config.operatorGameId <= 0) {
            errors += "operatorGameId must be positive when configured."
        }
        if (config.minBetCoins <= 0L) {
            errors += "minBetCoins must be > 0 coins."
        }
        if (config.maxBetPerColorCoins < config.minBetCoins) {
            errors += "maxBetPerColorCoins (${config.maxBetPerColorCoins}) must be >= minBetCoins (${config.minBetCoins})."
        }
        if (config.maxTotalBetPerRoundCoins < config.maxBetPerColorCoins) {
            errors += "maxTotalBetPerRoundCoins (${config.maxTotalBetPerRoundCoins}) must be >= maxBetPerColorCoins (${config.maxBetPerColorCoins})."
        }
        if (config.maxTotalBetPerRoundCoins > config.maxBetPerColorCoins * Ludo30xZoneColor.entries.size) {
            errors += "maxTotalBetPerRoundCoins (${config.maxTotalBetPerRoundCoins}) cannot exceed 4 * maxBetPerColorCoins."
        }
        if (config.maxPayoutPerBetCoins < config.maxBetPerColorCoins) {
            errors += "maxPayoutPerBetCoins (${config.maxPayoutPerBetCoins} coins) must be >= maxBetPerColorCoins (${config.maxBetPerColorCoins} coins)."
        }
        val crownBps = config.multipliersBps[Ludo30xOutcomeCode.CROWN_30X.name]
        if (crownBps != null && crownBps > 0) {
            val maxSingleColorCrownCoins = Ludo30xUnits.computePayoutCoins(config.maxBetPerColorCoins, crownBps)
            if (config.maxPayoutPerBetCoins < maxSingleColorCrownCoins) {
                errors += "maxPayoutPerBetCoins (${config.maxPayoutPerBetCoins} coins) is below full Crown payout for maxBetPerColorCoins ($maxSingleColorCrownCoins coins)."
            }
        }
        if (config.maxTableExposureCoins < config.maxPayoutPerBetCoins) {
            errors += "maxTableExposureCoins (${config.maxTableExposureCoins}) must be >= maxPayoutPerBetCoins (${config.maxPayoutPerBetCoins})."
        }

        if (config.chipValuesCoins.isEmpty()) {
            errors += "chipValuesCoins must not be empty."
        } else {
            if (config.chipValuesCoins.any { it < config.minBetCoins || it > config.maxBetPerColorCoins }) {
                errors += "All chipValuesCoins must lie within [${config.minBetCoins}, ${config.maxBetPerColorCoins}] coins."
            }
            if (config.chipValuesCoins.any { it % 10L != 0L }) {
                errors += "All chipValuesCoins must be multiples of 10 coins."
            }
            if (config.chipValuesCoins.distinct().size != config.chipValuesCoins.size) {
                errors += "chipValuesCoins must not contain duplicates."
            }
            if (config.chipValuesCoins != config.chipValuesCoins.sorted()) {
                errors += "chipValuesCoins must be sorted in ascending order."
            }
        }

        if (config.bettingSeconds !in 5..120) {
            errors += "bettingSeconds (${config.bettingSeconds}) must be within 5..120 seconds."
        }
        if (config.betLockBufferMillis < 200L) {
            errors += "betLockBufferMillis must be >= 200ms."
        }
        if (config.rollingMillis <= 0L) {
            errors += "rollingMillis must be > 0ms."
        }
        if (config.resultPauseMillis <= 0L) {
            errors += "resultPauseMillis must be > 0ms."
        }
        if (config.autoRollPresets.isEmpty() || config.autoRollPresets.any { it <= 0 }) {
            errors += "autoRollPresets must contain positive round counts."
        }
        if (config.maxUnlimitedAutoRolls <= 0) {
            errors += "maxUnlimitedAutoRolls must be > 0."
        }

        validateMultiplierMap(config.multipliersBps, errors)
        return errors
    }

    fun requireValidConfig(config: Ludo30xConfigDocument): Ludo30xConfigDocument {
        val errors = validateConfig(config)
        require(errors.isEmpty()) { "Invalid LUDO 30X configuration: ${errors.joinToString("; ")}" }
        return config
    }

    fun validateBetSelections(selections: List<Ludo30xBetSelection>, config: Ludo30xConfigDocument) {
        require(selections.isNotEmpty()) { "At least one color selection is required." }
        require(selections.size <= Ludo30xZoneColor.entries.size) { "At most 4 color selections are allowed per bet slip." }
        require(selections.map { it.color }.distinct().size == selections.size) {
            "Duplicate colors in a single bet slip are not allowed."
        }
        var totalCoins = 0L
        for (selection in selections) {
            require(selection.stakeCoins in config.minBetCoins..config.maxBetPerColorCoins) {
                "Stake for ${selection.color} (${selection.stakeCoins} coins) must be within [${config.minBetCoins}, ${config.maxBetPerColorCoins}] coins."
            }
            require(selection.stakeCoins % 10L == 0L) {
                "Stake for ${selection.color} (${selection.stakeCoins} coins) must be a multiple of 10 coins."
            }
            require(canFormFromConfiguredChips(selection.stakeCoins, config.chipValuesCoins)) {
                "Stake for ${selection.color} (${selection.stakeCoins} coins) cannot be formed from configured chips ${config.chipValuesCoins}."
            }
            totalCoins = Math.addExact(totalCoins, selection.stakeCoins)
        }
        require(totalCoins <= config.maxTotalBetPerRoundCoins) {
            "Total bet slip stake ($totalCoins coins) exceeds maxTotalBetPerRoundCoins (${config.maxTotalBetPerRoundCoins} coins)."
        }
    }

    fun validateAutoRollPlan(plan: Ludo30xAutoRollDocument, config: Ludo30xConfigDocument) {
        require(plan.tableId == config.tableId) { "Auto Roll tableId mismatch." }
        val asBetSelections = plan.selections.map { Ludo30xBetSelection(color = it.color, stakeCoins = it.stakeCoins) }
        validateBetSelections(asBetSelections, config)
        if (plan.requestedRounds != null) {
            require(plan.requestedRounds in config.autoRollPresets) {
                "requestedRounds (${plan.requestedRounds}) must be one of ${config.autoRollPresets}."
            }
            require(plan.remainingRounds == plan.requestedRounds) {
                "Initial remainingRounds (${plan.remainingRounds}) must match requestedRounds (${plan.requestedRounds})."
            }
        } else {
            require(plan.maxRoundsCap in 1..config.maxUnlimitedAutoRolls) {
                "Unlimited Auto Roll cap (${plan.maxRoundsCap}) must be within 1..${config.maxUnlimitedAutoRolls}."
            }
            require(plan.remainingRounds == plan.maxRoundsCap) {
                "Initial remainingRounds (${plan.remainingRounds}) must match maxRoundsCap (${plan.maxRoundsCap})."
            }
        }
        plan.stopOnWinAmountCoins?.let { require(it > 0L) { "stopOnWinAmountCoins must be > 0 coins." } }
        plan.stopLossLimitCoins?.let { require(it > 0L) { "stopLossLimitCoins must be > 0 coins." } }
    }

    private fun canFormFromConfiguredChips(targetCoins: Long, chipValuesCoins: List<Long>): Boolean {
        if (targetCoins <= 0L || chipValuesCoins.isEmpty()) return false
        if (targetCoins in chipValuesCoins) return true
        // Fast path when canonical 10-coin chip is configured and target is a positive multiple of 10.
        if (10L in chipValuesCoins && targetCoins % 10L == 0L) return true
        // Bounded coin-change check scaled down by GCD (always >= 10) for custom chip sets.
        val scaledTarget = (targetCoins / 10L).toInt()
        val scaledChips = chipValuesCoins.map { (it / 10L).toInt() }.filter { it > 0 }.distinct()
        val reachable = BooleanArray(scaledTarget + 1)
        reachable[0] = true
        for (chip in scaledChips) {
            for (amt in chip..scaledTarget) {
                if (reachable[amt - chip]) {
                    reachable[amt] = true
                }
            }
        }
        return reachable[scaledTarget]
    }

    private fun validateMultiplierMap(multipliersBps: Map<String, Int>, errors: MutableList<String>) {
        if (multipliersBps.size != Ludo30xOutcomeCode.entries.size) {
            errors += "multipliersBps must define exactly ${Ludo30xOutcomeCode.entries.size} Model 1 outcome codes."
        }
        for (code in Ludo30xOutcomeCode.entries) {
            val configured = multipliersBps[code.name]
            if (configured == null) {
                errors += "Missing multiplier basis points entry for ${code.name}."
            } else if (configured != code.defaultMultiplierBps) {
                errors += "Model 1 invariant mismatch for ${code.name}: expected ${code.defaultMultiplierBps} bps, found $configured bps."
            }
        }
    }
}
