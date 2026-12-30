package com.craft.ludo.ludo30x

import org.springframework.stereotype.Service
import java.nio.charset.StandardCharsets
import java.security.MessageDigest
import java.security.SecureRandom

data class Ludo30xDiceRollResult(
    val winningZone: Ludo30xZoneColor,
    val dice1: Int,
    val dice2: Int,
    val diceSum: Int,
    val crownTriggered: Boolean,
    val rngAuditHash: String,
)

/**
 * Cryptographically strong RNG outcome generator for LUDO 30X Model 1 (`4 zones × 6 × 6 = 144 states`).
 * Uses [java.security.SecureRandom.nextInt] (rejection sampling; zero modulo bias, zero outcome manipulation).
 */
@Service
class Ludo30xDiceService {
    private val secureRandom = SecureRandom()

    fun rollRoundOutcome(roundId: String): Ludo30xDiceRollResult {
        require(roundId.isNotBlank()) { "roundId must not be blank." }
        val zoneIndex = secureRandom.nextInt(Ludo30xZoneColor.entries.size)
        val dice1 = secureRandom.nextInt(6) + 1
        val dice2 = secureRandom.nextInt(6) + 1
        val nonce = ByteArray(16).also { secureRandom.nextBytes(it) }.toHex()
        return buildOutcome(
            roundId = roundId,
            winningZone = Ludo30xZoneColor.entries[zoneIndex],
            dice1 = dice1,
            dice2 = dice2,
            nonceHex = nonce,
        )
    }

    internal fun buildOutcome(
        roundId: String,
        winningZone: Ludo30xZoneColor,
        dice1: Int,
        dice2: Int,
        nonceHex: String,
    ): Ludo30xDiceRollResult {
        require(dice1 in 1..6) { "dice1 must be in 1..6, got $dice1." }
        require(dice2 in 1..6) { "dice2 must be in 1..6, got $dice2." }
        val diceSum = dice1 + dice2
        val crownTriggered = (dice1 == 6 && dice2 == 6)
        val payload = "$roundId|${winningZone.name}|$dice1|$dice2|$nonceHex"
        val digest = MessageDigest.getInstance("SHA-256")
            .digest(payload.toByteArray(StandardCharsets.UTF_8))
            .toHex()

        return Ludo30xDiceRollResult(
            winningZone = winningZone,
            dice1 = dice1,
            dice2 = dice2,
            diceSum = diceSum,
            crownTriggered = crownTriggered,
            rngAuditHash = digest,
        )
    }

    private fun ByteArray.toHex(): String = joinToString(separator = "") { "%02x".format(it) }
}
