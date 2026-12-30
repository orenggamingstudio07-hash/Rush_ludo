package com.craft.ludo.ludo30x

import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.shared.support.newId
import com.craft.ludo.wallet.WalletTransactionType
import com.mongodb.MongoException
import org.springframework.dao.DuplicateKeyException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.data.domain.PageRequest
import org.springframework.data.mongodb.core.FindAndModifyOptions
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import org.springframework.transaction.reactive.TransactionalOperator
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import reactor.util.retry.Retry
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap

data class Ludo30xBetSelectionRequest(
    val color: Ludo30xZoneColor,
    val stake: Long,
)

data class Ludo30xPlaceBetRequest(
    val clientRequestId: String,
    val selections: List<Ludo30xBetSelectionRequest>,
)

data class Ludo30xBetReceipt(
    val betId: String,
    val roundId: String,
    val roundNumber: Long,
    val clientRequestId: String,
    val isAutoRoll: Boolean,
    val selections: List<Ludo30xBetSelection>,
    val totalStake: Long,
    val uncappedTotalPayout: Long,
    val capApplied: Boolean,
    val cappedAmount: Long,
    val totalPayout: Long,
    val netProfit: Long,
    val status: Ludo30xBetStatus,
    val walletBalance: Long,
    val createdAt: Instant,
)

/**
 * Authoritative guest/local-coin betting engine for LUDO 30X.
 *
 * Lifecycle enforced per submission: `VALIDATED -> DEBIT_PENDING -> PLACED`.
 */
@Service
class Ludo30xBettingService(
    private val configService: Ludo30xConfigService,
    private val configValidator: Ludo30xConfigValidator,
    private val boardEngine: Ludo30xBoardEngine,
    private val redisLockService: Ludo30xRedisLockService,
    private val persistenceService: Ludo30xPersistenceService,
    private val walletService: Ludo30xWalletService,
    private val roundRepository: Ludo30xRoundRepository,
    private val betRepository: Ludo30xBetRepository,
    private val mongoTemplate: ReactiveMongoTemplate,
    private val transactionalOperator: TransactionalOperator,
    private val realtimePublisher: Ludo30xRealtimePublisher,
    private val clock: Clock,
) {
    private val roundTxQueue = ConcurrentHashMap<String, CompletableFuture<Void>>()

    fun placeBet(
        roundId: String,
        principal: SessionPrincipal,
        request: Ludo30xPlaceBetRequest,
    ): Mono<Ludo30xBetReceipt> {
        val normalizedRoundId = roundId.trim()
        val normalizedClientRequestId = request.clientRequestId.trim()
        if (normalizedRoundId.isBlank()) {
            return Mono.error(DomainException(HttpStatus.BAD_REQUEST, "roundId must not be blank."))
        }
        if (normalizedClientRequestId.length !in 8..64) {
            return Mono.error(DomainException(HttpStatus.BAD_REQUEST, "clientRequestId must be between 8 and 64 characters."))
        }
        if (request.selections.isEmpty()) {
            return Mono.error(DomainException(HttpStatus.BAD_REQUEST, "At least one color selection is required."))
        }

        val selections = request.selections.map { Ludo30xBetSelection(color = it.color, stakeCoins = it.stake) }
        return placeBetInternal(
            roundId = normalizedRoundId,
            principal = principal,
            clientRequestId = normalizedClientRequestId,
            selections = selections,
            isAutoRoll = false,
            autoRollPlanId = null,
            emitRejectionEvent = true,
        )
    }

    fun placeAutoBet(
        roundId: String,
        principal: SessionPrincipal,
        clientRequestId: String,
        selections: List<Ludo30xBetSelection>,
        autoRollPlanId: String,
    ): Mono<Ludo30xBetReceipt> =
        placeBetInternal(
            roundId = roundId,
            principal = principal,
            clientRequestId = clientRequestId,
            selections = selections,
            isAutoRoll = true,
            autoRollPlanId = autoRollPlanId,
            emitRejectionEvent = false,
        )

    fun getPlayerHistory(userId: String, page: Int, limit: Int): Flux<Ludo30xBetReceipt> {
        val safePage = (page - 1).coerceAtLeast(0)
        val safeLimit = limit.coerceIn(1, 100)
        return betRepository.findByUserIdOrderByCreatedAtDesc(userId, PageRequest.of(safePage, safeLimit))
            .map { bet -> toReceipt(bet, walletBalance = 0L) }
    }

    private fun placeBetInternal(
        roundId: String,
        principal: SessionPrincipal,
        clientRequestId: String,
        selections: List<Ludo30xBetSelection>,
        isAutoRoll: Boolean,
        autoRollPlanId: String?,
        emitRejectionEvent: Boolean,
    ): Mono<Ludo30xBetReceipt> {
        return betRepository.findByRoundIdAndUserIdAndClientRequestId(roundId, principal.id, clientRequestId)
            .flatMap { existing ->
                walletService.getAvailableBalance(principal.id)
                    .map { balance -> toReceipt(existing, balance) }
            }
            .switchIfEmpty(
                Mono.defer {
                    roundRepository.findById(roundId)
                        .switchIfEmpty(Mono.error(DomainException(HttpStatus.NOT_FOUND, "LUDO 30X round '$roundId' not found.")))
                        .flatMap { round ->
                            configService.getActiveConfig(round.tableId)
                                .flatMap { config ->
                                    executeValidatedPlacement(
                                        round = round,
                                        config = config,
                                        principal = principal,
                                        clientRequestId = clientRequestId,
                                        selections = selections,
                                        isAutoRoll = isAutoRoll,
                                        autoRollPlanId = autoRollPlanId,
                                        emitRejectionEvent = emitRejectionEvent,
                                    )
                                }
                        }
                },
            )
    }

    private fun executeValidatedPlacement(
        round: Ludo30xRoundDocument,
        config: Ludo30xConfigDocument,
        principal: SessionPrincipal,
        clientRequestId: String,
        selections: List<Ludo30xBetSelection>,
        isAutoRoll: Boolean,
        autoRollPlanId: String?,
        emitRejectionEvent: Boolean,
    ): Mono<Ludo30xBetReceipt> {
        if (!config.enabled) {
            return Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "LUDO 30X is currently disabled."))
        }
        try {
            configValidator.validateBetSelections(selections, config)
        } catch (ex: IllegalArgumentException) {
            return Mono.error(DomainException(HttpStatus.BAD_REQUEST, ex.message ?: "Invalid LUDO 30X bet selections."))
        }

        val totalStakeCoins = selections.fold(0L) { acc, sel -> Math.addExact(acc, sel.stakeCoins) }

        return walletService.assertLocalCoinModeAllowed(principal, config)
            .then(walletService.ensureLocalWalletReady(principal.id))
            .then(
                redisLockService.withBetLock(round.id, principal.id) {
                    betRepository.findByRoundIdAndUserIdAndClientRequestId(round.id, principal.id, clientRequestId)
                        .flatMap { existing ->
                            walletService.getAvailableBalance(principal.id)
                                .map { balance -> toReceipt(existing, balance) }
                        }
                        .switchIfEmpty(
                            Mono.defer {
                                commitAtomicBet(
                                    roundId = round.id,
                                    config = config,
                                    principal = principal,
                                    clientRequestId = clientRequestId,
                                    selections = selections,
                                    totalStakeCoins = totalStakeCoins,
                                    isAutoRoll = isAutoRoll,
                                    autoRollPlanId = autoRollPlanId,
                                )
                            },
                        )
                },
            )
            .onErrorResume { error ->
                if (emitRejectionEvent && error is DomainException) {
                    realtimePublisher.publishToUser(
                        tableId = round.tableId,
                        userId = principal.id,
                        type = "bet_rejected",
                        payload = mapOf(
                            "roundId" to round.id,
                            "clientRequestId" to clientRequestId,
                            "status" to error.status.value(),
                            "message" to error.message,
                        ),
                    )
                }
                Mono.error(error)
            }
    }

    private fun commitAtomicBet(
        roundId: String,
        config: Ludo30xConfigDocument,
        principal: SessionPrincipal,
        clientRequestId: String,
        selections: List<Ludo30xBetSelection>,
        totalStakeCoins: Long,
        isAutoRoll: Boolean,
        autoRollPlanId: String?,
    ): Mono<Ludo30xBetReceipt> {
        val now = Instant.now(clock)
        val avatarId = resolveAvatarId(principal.id)

        return roundRepository.findById(roundId)
            .switchIfEmpty(Mono.error(DomainException(HttpStatus.NOT_FOUND, "LUDO 30X round '$roundId' not found.")))
            .flatMap { latestRound ->
                if (latestRound.status != Ludo30xRoundStatus.BETTING_OPEN || !now.isBefore(latestRound.bettingEndsAt)) {
                    return@flatMap Mono.error(DomainException(HttpStatus.CONFLICT, "Betting window is closed for this round."))
                }

                betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(roundId, principal.id)
                    .collectList()
                    .flatMap { existingUserBets ->
                        validateCumulativeUserCaps(existingUserBets, selections, config)

                        val isNewRoundPlayer = existingUserBets.none { it.status == Ludo30xBetStatus.PLACED }
                        val debitTxnId = newId("l30x_txn")
                        val betId = newId("l30x_bet")
                        val betDoc = Ludo30xBetDocument(
                            id = betId,
                            roundId = latestRound.id,
                            roundNumber = latestRound.roundNumber,
                            tableId = latestRound.tableId,
                            userId = principal.id,
                            displayName = principal.displayName,
                            avatarId = avatarId,
                            operatorId = "GUEST",
                            operatorUserId = null,
                            clientRequestId = clientRequestId,
                            isAutoRoll = isAutoRoll,
                            autoRollPlanId = autoRollPlanId,
                            selections = selections,
                            totalStakeCoins = totalStakeCoins,
                            debitTransactionId = debitTxnId,
                            status = Ludo30xBetStatus.PLACED,
                            createdAt = now,
                        )

                        val txWorkflow = Mono.defer {
                            val txNow = Instant.now(clock)
                            walletService.claimIdempotencyInTx(
                                scope = "l30x:bet:${latestRound.id}:${principal.id}",
                                key = clientRequestId,
                            )
                                .then(walletService.debitAvailableBalanceInTx(principal.id, totalStakeCoins))
                                .flatMap { debitedAccount ->
                                    walletService.recordLedgerInTx(
                                        transactionId = debitTxnId,
                                        userId = principal.id,
                                        amountCoins = totalStakeCoins,
                                        type = WalletTransactionType.LUDO30X_BET,
                                        tableId = latestRound.tableId,
                                        roundId = latestRound.id,
                                        description = "LUDO 30X round ${latestRound.roundNumber} bet ($totalStakeCoins coins)",
                                        idempotencyKey = "${latestRound.id}:${principal.id}:$clientRequestId",
                                    )
                                        .then(
                                            incrementRoundAndEnforceExposureInTx(
                                                roundId = latestRound.id,
                                                selections = selections,
                                                totalStakeCoins = totalStakeCoins,
                                                isNewRoundPlayer = isNewRoundPlayer,
                                                config = config,
                                                now = txNow,
                                            ),
                                        )
                                        .flatMap { updatedRound ->
                                            betRepository.save(betDoc)
                                                .map { savedBet -> Triple(savedBet, updatedRound, debitedAccount.availableBalance) }
                                        }
                                }
                        }

                        serializeRoundTx(latestRound.id) {
                            transactionalOperator.transactional(txWorkflow)
                                .retryWhen(
                                    Retry.backoff(10, Duration.ofMillis(30))
                                        .maxBackoff(Duration.ofMillis(400))
                                        .jitter(0.5)
                                        .filter { err -> isTransientWriteConflict(err) }
                                        .onRetryExhaustedThrow { _, _ ->
                                            DomainException(
                                                HttpStatus.CONFLICT,
                                                "Betting round is experiencing high concurrency; please retry.",
                                            )
                                        },
                                )
                        }
                            .onErrorResume({ err ->
                                err is DuplicateKeyException ||
                                    (err is DomainException &&
                                        err.status == HttpStatus.CONFLICT &&
                                        err.message.contains("Duplicate idempotency key"))
                            }) { err ->
                                betRepository.findByRoundIdAndUserIdAndClientRequestId(roundId, principal.id, clientRequestId)
                                    .switchIfEmpty(Mono.error(err))
                                    .flatMap { existing ->
                                        walletService.getAvailableBalance(principal.id)
                                            .map { balance -> Triple(existing, latestRound, balance) }
                                    }
                            }
                            .flatMap { (savedBet, updatedRound, newBalance) ->
                                persistenceService.upsertParticipant(
                                    tableId = latestRound.tableId,
                                    userId = principal.id,
                                    displayName = principal.displayName,
                                    avatarId = avatarId,
                                )
                                    .onErrorResume { Mono.empty() }
                                    .thenReturn(Triple(savedBet, updatedRound, newBalance))
                            }
                            .doOnSuccess { (savedBet, updatedRound, newBalance) ->
                                emitAcceptedEvents(savedBet, updatedRound, newBalance)
                            }
                            .map { (savedBet, _, newBalance) -> toReceipt(savedBet, newBalance) }
                    }
            }
    }

    private fun incrementRoundAndEnforceExposureInTx(
        roundId: String,
        selections: List<Ludo30xBetSelection>,
        totalStakeCoins: Long,
        isNewRoundPlayer: Boolean,
        config: Ludo30xConfigDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val query = Query.query(
            Criteria.where("_id").`is`(roundId)
                .and("status").`is`(Ludo30xRoundStatus.BETTING_OPEN)
                .and("bettingEndsAt").gt(now),
        )
        val update = Update()
            .inc("totalStakeCoins", totalStakeCoins)
            .inc("betCount", 1)
            .set("updatedAt", now)
        if (isNewRoundPlayer) {
            update.inc("playerCount", 1)
        }
        for (sel in selections) {
            update.inc("colorTotalsCoins.${sel.color.name}", sel.stakeCoins)
        }

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xRoundDocument::class.java,
        )
            .switchIfEmpty(
                Mono.error(DomainException(HttpStatus.CONFLICT, "Betting window closed while placing bet.")),
            )
            .flatMap { updatedRound ->
                val projectedLiability = boardEngine.calculateMaxTableLiabilityCoins(
                    colorTotalsCoins = updatedRound.colorTotalsCoins,
                    multipliersBps = config.multipliersBps,
                )
                if (projectedLiability > config.maxTableExposureCoins) {
                    Mono.error(
                        DomainException(
                            HttpStatus.CONFLICT,
                            "Table exposure limit (${config.maxTableExposureCoins} coins) reached for this round.",
                        ),
                    )
                } else {
                    Mono.just(updatedRound)
                }
            }
    }

    private fun validateCumulativeUserCaps(
        existingUserBets: List<Ludo30xBetDocument>,
        newSelections: List<Ludo30xBetSelection>,
        config: Ludo30xConfigDocument,
    ) {
        val placedBets = existingUserBets.filter { it.status == Ludo30xBetStatus.PLACED }
        val existingByColor = mutableMapOf<Ludo30xZoneColor, Long>()
        var existingTotal = 0L

        for (bet in placedBets) {
            existingTotal = Math.addExact(existingTotal, bet.totalStakeCoins)
            for (sel in bet.selections) {
                existingByColor[sel.color] = Math.addExact(existingByColor[sel.color] ?: 0L, sel.stakeCoins)
            }
        }

        var addedTotal = 0L
        for (sel in newSelections) {
            addedTotal = Math.addExact(addedTotal, sel.stakeCoins)
            val cumulativeColor = Math.addExact(existingByColor[sel.color] ?: 0L, sel.stakeCoins)
            if (cumulativeColor > config.maxBetPerColorCoins) {
                throw DomainException(
                    HttpStatus.BAD_REQUEST,
                    "Cumulative stake for ${sel.color} ($cumulativeColor coins) exceeds maxBetPerColor (${config.maxBetPerColorCoins} coins).",
                )
            }
        }

        val cumulativeRoundTotal = Math.addExact(existingTotal, addedTotal)
        if (cumulativeRoundTotal > config.maxTotalBetPerRoundCoins) {
            throw DomainException(
                HttpStatus.BAD_REQUEST,
                "Cumulative round stake ($cumulativeRoundTotal coins) exceeds maxTotalBetPerRound (${config.maxTotalBetPerRoundCoins} coins).",
            )
        }
    }

    private fun emitAcceptedEvents(
        bet: Ludo30xBetDocument,
        round: Ludo30xRoundDocument,
        newBalance: Long,
    ) {
        // Public table broadcast excludes walletBalance and private tokens
        realtimePublisher.publish(
            tableId = bet.tableId,
            type = "bet_accepted",
            payload = mapOf(
                "roundId" to bet.roundId,
                "roundNumber" to bet.roundNumber,
                "userId" to bet.userId,
                "displayName" to bet.displayName,
                "avatarId" to bet.avatarId,
                "selections" to bet.selections.map { mapOf("color" to it.color, "stake" to it.stakeCoins) },
                "colorTotals" to round.colorTotalsCoins,
                "totalStake" to round.totalStakeCoins,
            ),
        )
        realtimePublisher.publishToUser(
            tableId = bet.tableId,
            userId = bet.userId,
            type = "balance_updated",
            payload = mapOf(
                "reason" to "BET_DEBIT",
                "roundId" to bet.roundId,
                "betId" to bet.id,
                "deltaCoins" to -bet.totalStakeCoins,
                "walletBalance" to newBalance,
            ),
        )
    }

    private fun toReceipt(bet: Ludo30xBetDocument, walletBalance: Long): Ludo30xBetReceipt =
        Ludo30xBetReceipt(
            betId = bet.id,
            roundId = bet.roundId,
            roundNumber = bet.roundNumber,
            clientRequestId = bet.clientRequestId,
            isAutoRoll = bet.isAutoRoll,
            selections = bet.selections,
            totalStake = bet.totalStakeCoins,
            uncappedTotalPayout = bet.uncappedTotalPayoutCoins,
            capApplied = bet.capApplied,
            cappedAmount = bet.cappedAmountCoins,
            totalPayout = bet.totalPayoutCoins,
            netProfit = bet.netProfitCoins,
            status = bet.status,
            walletBalance = walletBalance,
            createdAt = bet.createdAt,
        )

    private fun isTransientWriteConflict(error: Throwable): Boolean =
        generateSequence(error) { it.cause }.any {
            it is OptimisticLockingFailureException ||
                (it is MongoException && it.hasErrorLabel("TransientTransactionError"))
        }

    private fun <T : Any> serializeRoundTx(roundId: String, action: () -> Mono<T>): Mono<T> {
        return Mono.defer {
            val myTurn = CompletableFuture<Void>()
            val predecessor = roundTxQueue.put(roundId, myTurn)
            val waitPredecessor = if (predecessor == null) {
                Mono.empty()
            } else {
                Mono.fromFuture(predecessor).onErrorComplete()
            }
            waitPredecessor
                .then(Mono.defer(action))
                .doFinally {
                    myTurn.complete(null)
                    roundTxQueue.remove(roundId, myTurn)
                }
        }
    }

    private fun resolveAvatarId(userId: String): String {
        val index = ((userId.hashCode() and 0x7FFFFFFF) % 6) + 1
        return "avatar_$index"
    }
}
