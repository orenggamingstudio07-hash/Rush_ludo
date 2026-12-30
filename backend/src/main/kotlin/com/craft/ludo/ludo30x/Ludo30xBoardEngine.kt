package com.craft.ludo.ludo30x

import org.springframework.stereotype.Service

enum class Ludo30xArmSide {
    ZONE,
    TOP_ARM,
    BOTTOM_ARM,
    LEFT_ARM,
    RIGHT_ARM,
    OPPOSITE,
}

data class Ludo30xZoneEvaluation(
    val betColor: Ludo30xZoneColor,
    val winningZone: Ludo30xZoneColor,
    val outcomeCode: Ludo30xOutcomeCode,
    val multiplierBps: Int,
    val boardRegion: Ludo30xArmSide,
    val highlightedTileId: String,
    val isCrown: Boolean,
)

/**
 * Deterministic Model 1 board & multiplier resolution engine matching the verified 4-zone,
 * 4-arm, 8-star, 4-blank, Center-Crown board artwork (`95.3472%` theoretical RTP).
 */
@Service
class Ludo30xBoardEngine {
    fun evaluateColor(
        betColor: Ludo30xZoneColor,
        winningZone: Ludo30xZoneColor,
        dice1: Int,
        dice2: Int,
        multipliersBps: Map<String, Int> = Ludo30xOutcomeCode.defaultMultiplierMapBps(),
    ): Ludo30xZoneEvaluation {
        require(dice1 in 1..6) { "dice1 must be in 1..6, got $dice1." }
        require(dice2 in 1..6) { "dice2 must be in 1..6, got $dice2." }
        val diceSum = dice1 + dice2

        val outcomeCode: Ludo30xOutcomeCode
        val boardRegion: Ludo30xArmSide
        val tileId: String

        when {
            betColor == winningZone -> {
                boardRegion = Ludo30xArmSide.ZONE
                when {
                    dice1 == 6 && dice2 == 6 -> {
                        outcomeCode = Ludo30xOutcomeCode.CROWN_30X
                        tileId = "CENTER_CROWN"
                    }
                    diceSum >= 8 || dice1 == dice2 -> {
                        outcomeCode = Ludo30xOutcomeCode.DIRECT_2_0X
                        tileId = "ZONE_${betColor.name}_2_0X"
                    }
                    else -> {
                        outcomeCode = Ludo30xOutcomeCode.DIRECT_1_1X
                        tileId = "ZONE_${betColor.name}_1_1X"
                    }
                }
            }

            betColor.verticalNeighbor() == winningZone -> {
                val isTopArm = (betColor == Ludo30xZoneColor.RED || betColor == Ludo30xZoneColor.GREEN)
                boardRegion = if (isTopArm) Ludo30xArmSide.TOP_ARM else Ludo30xArmSide.BOTTOM_ARM
                val prefix = if (isTopArm) "TOP_ARM" else "BOTTOM_ARM"
                when (diceSum) {
                    2, 12 -> {
                        outcomeCode = Ludo30xOutcomeCode.VERT_GREEN_2_0X
                        tileId = "${prefix}_GREEN_2_0X"
                    }
                    9, 10, 11 -> {
                        outcomeCode = Ludo30xOutcomeCode.VERT_GREEN_1_1X
                        tileId = "${prefix}_GREEN_1_1X"
                    }
                    6, 8 -> {
                        outcomeCode = Ludo30xOutcomeCode.VERT_STAR_REFUND
                        tileId = "${prefix}_GOLD_STAR"
                    }
                    else -> {
                        outcomeCode = Ludo30xOutcomeCode.VERT_BLANK_LOSS
                        tileId = "${prefix}_BLANK"
                    }
                }
            }

            betColor.horizontalNeighbor() == winningZone -> {
                val isLeftArm = (betColor == Ludo30xZoneColor.RED || betColor == Ludo30xZoneColor.BLUE)
                boardRegion = if (isLeftArm) Ludo30xArmSide.LEFT_ARM else Ludo30xArmSide.RIGHT_ARM
                val prefix = if (isLeftArm) "LEFT_ARM" else "RIGHT_ARM"
                when (diceSum) {
                    11, 12 -> {
                        outcomeCode = Ludo30xOutcomeCode.HORIZ_2_0X
                        tileId = "${prefix}_2_0X"
                    }
                    9, 10 -> {
                        outcomeCode = Ludo30xOutcomeCode.HORIZ_1_1X
                        tileId = "${prefix}_1_1X"
                    }
                    7, 8 -> {
                        outcomeCode = Ludo30xOutcomeCode.HORIZ_0_9X
                        tileId = "${prefix}_0_9X"
                    }
                    4, 5, 6 -> {
                        outcomeCode = Ludo30xOutcomeCode.HORIZ_0_5X
                        tileId = "${prefix}_0_5X"
                    }
                    else -> {
                        outcomeCode = Ludo30xOutcomeCode.HORIZ_MISS_LOSS
                        tileId = "${prefix}_MISS"
                    }
                }
            }

            else -> {
                boardRegion = Ludo30xArmSide.OPPOSITE
                outcomeCode = Ludo30xOutcomeCode.OPPOSITE_LOSS
                tileId = "OPPOSITE_${betColor.name}"
            }
        }

        val resolvedBps = multipliersBps[outcomeCode.name] ?: outcomeCode.defaultMultiplierBps
        return Ludo30xZoneEvaluation(
            betColor = betColor,
            winningZone = winningZone,
            outcomeCode = outcomeCode,
            multiplierBps = resolvedBps,
            boardRegion = boardRegion,
            highlightedTileId = tileId,
            isCrown = (outcomeCode == Ludo30xOutcomeCode.CROWN_30X),
        )
    }

    fun evaluateAllZones(
        winningZone: Ludo30xZoneColor,
        dice1: Int,
        dice2: Int,
        multipliersBps: Map<String, Int> = Ludo30xOutcomeCode.defaultMultiplierMapBps(),
    ): Map<Ludo30xZoneColor, Ludo30xZoneEvaluation> =
        Ludo30xZoneColor.entries.associateWith { color ->
            evaluateColor(
                betColor = color,
                winningZone = winningZone,
                dice1 = dice1,
                dice2 = dice2,
                multipliersBps = multipliersBps,
            )
        }

    /**
     * Exact worst-case Model 1 table liability across the 4 candidate winning zones:
     * max over Z of (30x on Z + 2x on vertical neighbor + 2x on horizontal neighbor).
     */
    fun calculateMaxTableLiabilityCoins(
        colorTotalsCoins: Map<Ludo30xZoneColor, Long>,
        multipliersBps: Map<String, Int> = Ludo30xOutcomeCode.defaultMultiplierMapBps(),
    ): Long {
        val crownBps = multipliersBps[Ludo30xOutcomeCode.CROWN_30X.name] ?: Ludo30xOutcomeCode.CROWN_30X.defaultMultiplierBps
        val vertMaxBps = multipliersBps[Ludo30xOutcomeCode.VERT_GREEN_2_0X.name] ?: Ludo30xOutcomeCode.VERT_GREEN_2_0X.defaultMultiplierBps
        val horizMaxBps = multipliersBps[Ludo30xOutcomeCode.HORIZ_2_0X.name] ?: Ludo30xOutcomeCode.HORIZ_2_0X.defaultMultiplierBps

        return Ludo30xZoneColor.entries.maxOf { candidateZone ->
            val direct = Ludo30xUnits.computePayoutCoins(colorTotalsCoins[candidateZone] ?: 0L, crownBps)
            val vert = Ludo30xUnits.computePayoutCoins(colorTotalsCoins[candidateZone.verticalNeighbor()] ?: 0L, vertMaxBps)
            val horiz = Ludo30xUnits.computePayoutCoins(colorTotalsCoins[candidateZone.horizontalNeighbor()] ?: 0L, horizMaxBps)
            Math.addExact(Math.addExact(direct, vert), horiz)
        }
    }
}
