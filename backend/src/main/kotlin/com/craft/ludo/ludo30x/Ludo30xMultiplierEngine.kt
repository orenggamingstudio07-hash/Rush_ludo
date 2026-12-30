package com.craft.ludo.ludo30x

import com.craft.ludo.wallet.WalletTransactionType
import org.springframework.stereotype.Service

data class Ludo30xBetSettlementCalculation(
    val selections: List<Ludo30xBetSelection>,
    val totalStakeCoins: Long,
    val uncappedTotalPayoutCoins: Long,
    val capApplied: Boolean,
    val cappedAmountCoins: Long,
    val totalPayoutCoins: Long,
    val netProfitCoins: Long,
    val walletTransactionType: WalletTransactionType?,
)

/**
 * Deterministic Model 1 multiplier & payout-cap calculator.
 *
 * Uses integer basis points ([Ludo30xUnits]) with zero floating-point math and applies
 * Largest-Remainder (Hamilton) allocation ordered by `(-remainder, -rawPayoutCoins, color.ordinal)`
 * whenever a multi-color slip exceeds [Ludo30xConfigDocument.maxPayoutPerBetCoins].
 */
@Service
class Ludo30xMultiplierEngine(
    private val boardEngine: Ludo30xBoardEngine,
) {
    private data class QuotaRow(
        val index: Int,
        val color: Ludo30xZoneColor,
        val rawPayoutCoins: Long,
        val baseCoins: Long,
        val remainder: Long,
    )

    fun evaluateBetSlip(
        selections: List<Ludo30xBetSelection>,
        winningZone: Ludo30xZoneColor,
        dice1: Int,
        dice2: Int,
        config: Ludo30xConfigDocument,
    ): Ludo30xBetSettlementCalculation {
        require(selections.isNotEmpty()) { "selections must not be empty." }
        val maxCapCoins = config.maxPayoutPerBetCoins
        require(maxCapCoins > 0L) { "maxPayoutPerBetCoins must be positive." }

        val evaluations = selections.map { sel ->
            val eval = boardEngine.evaluateColor(
                betColor = sel.color,
                winningZone = winningZone,
                dice1 = dice1,
                dice2 = dice2,
                multipliersBps = config.multipliersBps,
            )
            val rawCoins = Ludo30xUnits.computePayoutCoins(sel.stakeCoins, eval.multiplierBps)
            Triple(sel, eval, rawCoins)
        }

        val totalStakeCoins = evaluations.fold(0L) { acc, (sel, _, _) -> Math.addExact(acc, sel.stakeCoins) }
        val uncappedTotalCoins = evaluations.fold(0L) { acc, (_, _, raw) -> Math.addExact(acc, raw) }

        val allocatedByIndex: LongArray = if (uncappedTotalCoins <= maxCapCoins) {
            LongArray(evaluations.size) { idx -> evaluations[idx].third }
        } else {
            allocateWithLargestRemainder(
                rawValues = evaluations.mapIndexed { idx, (sel, _, raw) -> Triple(idx, sel.color, raw) },
                totalRaw = uncappedTotalCoins,
                capCoins = maxCapCoins,
            )
        }

        val finalSelections = evaluations.mapIndexed { idx, (sel, eval, rawCoins) ->
            val allocated = allocatedByIndex[idx]
            sel.copy(
                outcomeCode = eval.outcomeCode,
                multiplierBps = eval.multiplierBps,
                rawPayoutCoins = rawCoins,
                allocatedPayoutCoins = allocated,
                grossPayoutCoins = allocated,
                netProfitCoins = allocated - sel.stakeCoins,
            )
        }

        val totalPayoutCoins = finalSelections.fold(0L) { acc, sel ->
            Math.addExact(acc, sel.allocatedPayoutCoins ?: 0L)
        }
        check(totalPayoutCoins <= maxCapCoins) {
            "Allocated payout ($totalPayoutCoins) exceeded cap ($maxCapCoins)."
        }

        val capApplied = uncappedTotalCoins > maxCapCoins
        val cappedAmountCoins = (uncappedTotalCoins - totalPayoutCoins).coerceAtLeast(0L)
        val netProfitCoins = totalPayoutCoins - totalStakeCoins

        val txType = resolveWalletTransactionType(finalSelections, totalPayoutCoins)

        return Ludo30xBetSettlementCalculation(
            selections = finalSelections,
            totalStakeCoins = totalStakeCoins,
            uncappedTotalPayoutCoins = uncappedTotalCoins,
            capApplied = capApplied,
            cappedAmountCoins = cappedAmountCoins,
            totalPayoutCoins = totalPayoutCoins,
            netProfitCoins = netProfitCoins,
            walletTransactionType = txType,
        )
    }

    private fun allocateWithLargestRemainder(
        rawValues: List<Triple<Int, Ludo30xZoneColor, Long>>,
        totalRaw: Long,
        capCoins: Long,
    ): LongArray {
        val result = LongArray(rawValues.size)
        val positiveRows = rawValues
            .filter { it.third > 0L }
            .map { (idx, color, raw) ->
                val numerator = Math.multiplyExact(capCoins, raw)
                QuotaRow(
                    index = idx,
                    color = color,
                    rawPayoutCoins = raw,
                    baseCoins = numerator / totalRaw,
                    remainder = numerator % totalRaw,
                )
            }

        var allocatedSum = 0L
        for (row in positiveRows) {
            result[row.index] = row.baseCoins
            allocatedSum = Math.addExact(allocatedSum, row.baseCoins)
        }

        val leftover = (capCoins - allocatedSum).toInt()
        check(leftover in 0 until positiveRows.size) {
            "Invalid Hamilton allocation leftover=$leftover for ${positiveRows.size} positive selections."
        }

        val prioritized = positiveRows.sortedWith(
            compareByDescending<QuotaRow> { it.remainder }
                .thenByDescending { it.rawPayoutCoins }
                .thenBy { it.color.ordinal },
        )

        for (i in 0 until leftover) {
            val row = prioritized[i]
            result[row.index] = result[row.index] + 1L
        }

        return result
    }

    private fun resolveWalletTransactionType(
        selections: List<Ludo30xBetSelection>,
        totalPayoutCoins: Long,
    ): WalletTransactionType? {
        if (totalPayoutCoins <= 0L) return null
        val positiveOutcomes = selections
            .filter { (it.allocatedPayoutCoins ?: 0L) > 0L }
            .mapNotNull { it.outcomeCode }

        return when {
            positiveOutcomes.any {
                it == Ludo30xOutcomeCode.CROWN_30X ||
                    it == Ludo30xOutcomeCode.DIRECT_2_0X ||
                    it == Ludo30xOutcomeCode.DIRECT_1_1X ||
                    it == Ludo30xOutcomeCode.VERT_GREEN_2_0X ||
                    it == Ludo30xOutcomeCode.VERT_GREEN_1_1X ||
                    it == Ludo30xOutcomeCode.HORIZ_2_0X ||
                    it == Ludo30xOutcomeCode.HORIZ_1_1X
            } -> WalletTransactionType.LUDO30X_PAYOUT
            positiveOutcomes.isNotEmpty() && positiveOutcomes.all { it == Ludo30xOutcomeCode.VERT_STAR_REFUND } ->
                WalletTransactionType.LUDO30X_REFUND
            else -> WalletTransactionType.LUDO30X_PARTIAL_PAYOUT
        }
    }
}
