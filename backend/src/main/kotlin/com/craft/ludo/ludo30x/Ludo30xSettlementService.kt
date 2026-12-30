package com.craft.ludo.ludo30x

import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.wallet.WalletTransactionType
import com.mongodb.MongoException
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.ObjectProvider
import org.springframework.dao.DuplicateKeyException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.data.domain.PageRequest
import org.springframework.data.mongodb.core.FindAndModifyOptions
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.http.HttpStatus
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Service
import org.springframework.transaction.reactive.TransactionalOperator
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import reactor.util.retry.Retry
import java.time.Clock
import java.time.Duration
import java.time.Instant

interface Ludo30xPostSettlementListener {
    fun onBetSettled(bet: Ludo30xBetDocument, round: Ludo30xRoundDocument): Mono<Void> = Mono.empty()
}

data class Ludo30xSettlementBatchResult(
    val round: Ludo30xRoundDocument,
    val settledCount: Int,
    val remainingPlacedCount: Long,
    val userResults: Map<String, List<Ludo30xBetDocument>>,
)

/**
 * Authoritative independent per-bet settlement & crash-recovery service (`Q1`, `Q3`, `Q6`).
 *
 * - Settles each `PLACED` bet in an independent atomic MongoDB transaction (`l30x:settle:${bet.id}`).
 * - Uses conditional `findAndModify(status == PLACED -> SETTLED / VOID_REFUNDED)` so concurrent
 *   workers cannot double-credit any bet.
 * - Never dispatches external operator calls while `operatorSettlementEnabled=false` or `operatorGameId=null` (`Q4`).
 */
@Service
class Ludo30xSettlementService(
    private val multiplierEngine: Ludo30xMultiplierEngine,
    private val walletService: Ludo30xWalletService,
    private val betRepository: Ludo30xBetRepository,
    private val outboxRepository: Ludo30xCreditOutboxRepository,
    private val configService: Ludo30xConfigService,
    private val mongoTemplate: ReactiveMongoTemplate,
    private val transactionalOperator: TransactionalOperator,
    private val realtimePublisher: Ludo30xRealtimePublisher,
    private val postSettlementListenerProvider: ObjectProvider<Ludo30xPostSettlementListener>,
    private val clock: Clock,
) {
    private val log = LoggerFactory.getLogger(Ludo30xSettlementService::class.java)

    fun settleRoundBets(
        round: Ludo30xRoundDocument,
        config: Ludo30xConfigDocument,
    ): Mono<Ludo30xSettlementBatchResult> {
        val winningZone = round.winningZone
            ?: return Mono.error(IllegalStateException("Cannot settle round '${round.id}' without winningZone."))
        val dice1 = round.dice1
            ?: return Mono.error(IllegalStateException("Cannot settle round '${round.id}' without dice1."))
        val dice2 = round.dice2
            ?: return Mono.error(IllegalStateException("Cannot settle round '${round.id}' without dice2."))

        return betRepository.findByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED)
            .concatMap { bet ->
                settleSingleBet(bet.id, round, winningZone, dice1, dice2, config)
                    .onErrorResume { error ->
                        log.error(
                            "Independent bet settlement failed for betId='{}' roundId='{}'; leaving PLACED for retry: {}",
                            bet.id,
                            round.id,
                            error.message,
                        )
                        Mono.empty()
                    }
            }
            .collectList()
            .flatMap { newlySettled ->
                betRepository.countByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED)
                    .flatMap { remainingPlaced ->
                        if (remainingPlaced > 0L) {
                            Mono.just(
                                Ludo30xSettlementBatchResult(
                                    round = round,
                                    settledCount = newlySettled.size,
                                    remainingPlacedCount = remainingPlaced,
                                    userResults = newlySettled.groupBy { it.userId },
                                ),
                            )
                        } else {
                            betRepository.findByRoundId(round.id)
                                .collectList()
                                .map { allRoundBets ->
                                    val settledOrRefunded = allRoundBets.filter { it.status == Ludo30xBetStatus.SETTLED }
                                    val totalStake = settledOrRefunded.sumOf { it.totalStakeCoins }
                                    val totalPayout = settledOrRefunded.sumOf { it.totalPayoutCoins }
                                    val updatedRound = round.copy(
                                        totalStakeCoins = if (settledOrRefunded.isEmpty()) round.totalStakeCoins else totalStake,
                                        totalPayoutCoins = totalPayout,
                                        houseNetProfitCoins = if (settledOrRefunded.isEmpty()) 0L else (totalStake - totalPayout),
                                    )
                                    Ludo30xSettlementBatchResult(
                                        round = updatedRound,
                                        settledCount = newlySettled.size,
                                        remainingPlacedCount = 0L,
                                        userResults = settledOrRefunded.groupBy { it.userId },
                                    )
                                }
                        }
                    }
            }
    }

    fun settleSingleBet(
        betId: String,
        round: Ludo30xRoundDocument,
        winningZone: Ludo30xZoneColor,
        dice1: Int,
        dice2: Int,
        config: Ludo30xConfigDocument,
    ): Mono<Ludo30xBetDocument> {
        return betRepository.findById(betId)
            .filter { it.status == Ludo30xBetStatus.PLACED }
            .flatMap { bet ->
                val calc = multiplierEngine.evaluateBetSlip(
                    selections = bet.selections,
                    winningZone = winningZone,
                    dice1 = dice1,
                    dice2 = dice2,
                    config = config,
                )
                val settlementTxnId = if (calc.totalPayoutCoins > 0L) "l30x_win_${bet.id}" else null
                val now = Instant.now(clock)

                val txWorkflow = Mono.defer {
                    walletService.claimIdempotencyInTx(scope = "l30x:settle", key = bet.id)
                        .then(
                            claimAndUpdatePlacedBetInTx(
                                betId = bet.id,
                                calc = calc,
                                settlementTransactionId = settlementTxnId,
                                settledAt = now,
                            ),
                        )
                        .flatMap { settledBet ->
                            if (calc.totalPayoutCoins <= 0L || calc.walletTransactionType == null) {
                                Mono.just(settledBet to null as Long?)
                            } else {
                                val capNote = if (calc.capApplied) {
                                    " [capped at ${calc.totalPayoutCoins} from ${calc.uncappedTotalPayoutCoins}]"
                                } else {
                                    ""
                                }
                                val description =
                                    "LUDO 30X round ${round.roundNumber} settlement (${calc.totalPayoutCoins} coins)$capNote"

                                walletService.creditAvailableBalanceInTx(bet.userId, calc.totalPayoutCoins)
                                    .flatMap { updatedAccount ->
                                        walletService.recordLedgerInTx(
                                            transactionId = settlementTxnId!!,
                                            userId = bet.userId,
                                            amountCoins = calc.totalPayoutCoins,
                                            type = calc.walletTransactionType,
                                            tableId = bet.tableId,
                                            roundId = round.id,
                                            description = description,
                                            idempotencyKey = "settle:${bet.id}",
                                        ).thenReturn(settledBet to updatedAccount.availableBalance)
                                    }
                            }
                        }
                }

                transactionalOperator.transactional(txWorkflow)
                    .retryWhen(
                        Retry.backoff(8, Duration.ofMillis(30))
                            .maxBackoff(Duration.ofMillis(350))
                            .jitter(0.5)
                            .filter { err -> isTransientWriteConflict(err) },
                    )
                    .onErrorResume(::isAlreadySettledOrConflict) { Mono.empty() }
                    .flatMap { (settledBet, newBalance) ->
                        if (newBalance != null && settledBet.totalPayoutCoins > 0L) {
                            realtimePublisher.publishToUser(
                                tableId = settledBet.tableId,
                                userId = settledBet.userId,
                                type = "balance_updated",
                                payload = mapOf(
                                    "reason" to "ROUND_SETTLEMENT",
                                    "roundId" to round.id,
                                    "betId" to settledBet.id,
                                    "deltaCoins" to settledBet.totalPayoutCoins,
                                    "walletBalance" to newBalance,
                                ),
                            )
                        }
                        realtimePublisher.publishToUser(
                            tableId = settledBet.tableId,
                            userId = settledBet.userId,
                            type = "bet_settled",
                            payload = mapOf(
                                "roundId" to round.id,
                                "betId" to settledBet.id,
                                "selections" to settledBet.selections,
                                "uncappedTotalPayout" to settledBet.uncappedTotalPayoutCoins,
                                "capApplied" to settledBet.capApplied,
                                "cappedAmount" to settledBet.cappedAmountCoins,
                                "totalPayout" to settledBet.totalPayoutCoins,
                                "netProfit" to settledBet.netProfitCoins,
                            ),
                        )
                        val listener = postSettlementListenerProvider.ifAvailable
                        val hookMono = listener?.onBetSettled(settledBet, round) ?: Mono.empty()
                        hookMono.onErrorResume { err ->
                            log.warn("Post-settlement hook error for bet '{}': {}", settledBet.id, err.message)
                            Mono.empty()
                        }.thenReturn(settledBet)
                    }
            }
    }

    fun voidRoundBets(round: Ludo30xRoundDocument, reason: String): Mono<Long> {
        return betRepository.findByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED)
            .concatMap { bet ->
                voidSingleBet(bet.id, round, reason)
                    .onErrorResume { error ->
                        log.error(
                            "Void refund failed for betId='{}' roundId='{}'; keeping PLACED for retry: {}",
                            bet.id,
                            round.id,
                            error.message,
                        )
                        Mono.empty()
                    }
            }
            .then(betRepository.countByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED))
    }

    fun voidSingleBet(betId: String, round: Ludo30xRoundDocument, reason: String): Mono<Ludo30xBetDocument> {
        return betRepository.findById(betId)
            .filter { it.status == Ludo30xBetStatus.PLACED }
            .flatMap { bet ->
                val refundTxnId = "l30x_void_${bet.id}"
                val now = Instant.now(clock)

                val txWorkflow = Mono.defer {
                    walletService.claimIdempotencyInTx(scope = "l30x:void", key = bet.id)
                        .then(claimAndVoidPlacedBetInTx(bet.id, refundTxnId, now))
                        .flatMap { voidedBet ->
                            walletService.creditAvailableBalanceInTx(bet.userId, bet.totalStakeCoins)
                                .flatMap { updatedAccount ->
                                    walletService.recordLedgerInTx(
                                        transactionId = refundTxnId,
                                        userId = bet.userId,
                                        amountCoins = bet.totalStakeCoins,
                                        type = WalletTransactionType.LUDO30X_VOID_REFUND,
                                        tableId = bet.tableId,
                                        roundId = round.id,
                                        description = "LUDO 30X round ${round.roundNumber} void refund: $reason",
                                        idempotencyKey = "void:${bet.id}",
                                    ).thenReturn(voidedBet to updatedAccount.availableBalance)
                                }
                        }
                }

                transactionalOperator.transactional(txWorkflow)
                    .retryWhen(
                        Retry.backoff(8, Duration.ofMillis(30))
                            .maxBackoff(Duration.ofMillis(350))
                            .jitter(0.5)
                            .filter { err -> isTransientWriteConflict(err) },
                    )
                    .onErrorResume(::isAlreadySettledOrConflict) { Mono.empty() }
                    .doOnSuccess { pair ->
                        if (pair != null) {
                            val (voidedBet, newBalance) = pair
                            realtimePublisher.publishToUser(
                                tableId = voidedBet.tableId,
                                userId = voidedBet.userId,
                                type = "balance_updated",
                                payload = mapOf(
                                    "reason" to "VOID_REFUND",
                                    "roundId" to round.id,
                                    "betId" to voidedBet.id,
                                    "deltaCoins" to voidedBet.totalStakeCoins,
                                    "walletBalance" to newBalance,
                                ),
                            )
                        }
                    }
                    .map { it.first }
            }
    }

    /**
     * Dormant outbox dispatcher: strictly executes zero external HTTP/SDK calls while
     * `operatorSettlementEnabled == false` or `operatorGameId == null` (`Q4`).
     */
    @Scheduled(fixedDelay = 2_000L)
    fun scheduledOutboxCheck() {
        processOutboxCycle().onErrorResume { Mono.empty() }.block(Duration.ofSeconds(5))
    }

    fun processOutboxCycle(tableId: String = "main"): Mono<Int> {
        return configService.getActiveConfig(tableId)
            .flatMap { cfg ->
                if (!cfg.operatorSettlementEnabled || cfg.operatorGameId == null) {
                    return@flatMap Mono.just(0)
                }
                // External dispatch stays blocked pending written operator ttype contract (Q4).
                outboxRepository.findByStatusAndNextRetryAtLessThanEqualOrderByNextRetryAtAsc(
                    Ludo30xOutboxStatus.PENDING,
                    Instant.now(clock),
                    PageRequest.of(0, 20),
                )
                    .count()
                    .map { 0 }
            }
            .onErrorReturn(0)
    }

    private fun claimAndUpdatePlacedBetInTx(
        betId: String,
        calc: Ludo30xBetSettlementCalculation,
        settlementTransactionId: String?,
        settledAt: Instant,
    ): Mono<Ludo30xBetDocument> {
        val query = Query.query(
            Criteria.where("_id").`is`(betId)
                .and("status").`is`(Ludo30xBetStatus.PLACED),
        )
        val update = Update()
            .set("status", Ludo30xBetStatus.SETTLED)
            .set("selections", calc.selections)
            .set("uncappedTotalPayoutCoins", calc.uncappedTotalPayoutCoins)
            .set("capApplied", calc.capApplied)
            .set("cappedAmountCoins", calc.cappedAmountCoins)
            .set("totalPayoutCoins", calc.totalPayoutCoins)
            .set("netProfitCoins", calc.netProfitCoins)
            .set("settlementTransactionId", settlementTransactionId)
            .set("settledAt", settledAt)

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xBetDocument::class.java,
        )
            .switchIfEmpty(
                Mono.error(DomainException(HttpStatus.CONFLICT, "Bet '$betId' already settled or not PLACED.")),
            )
    }

    private fun claimAndVoidPlacedBetInTx(
        betId: String,
        refundTxnId: String,
        settledAt: Instant,
    ): Mono<Ludo30xBetDocument> {
        val query = Query.query(
            Criteria.where("_id").`is`(betId)
                .and("status").`is`(Ludo30xBetStatus.PLACED),
        )
        val update = Update()
            .set("status", Ludo30xBetStatus.VOID_REFUNDED)
            .set("settlementTransactionId", refundTxnId)
            .set("settledAt", settledAt)

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xBetDocument::class.java,
        )
            .switchIfEmpty(
                Mono.error(DomainException(HttpStatus.CONFLICT, "Bet '$betId' already voided or settled.")),
            )
    }

    private fun isAlreadySettledOrConflict(err: Throwable): Boolean =
        err is DuplicateKeyException ||
            (err is DomainException && err.status == HttpStatus.CONFLICT)

    private fun isTransientWriteConflict(error: Throwable): Boolean =
        generateSequence(error) { it.cause }.any {
            it is OptimisticLockingFailureException ||
                (it is MongoException && it.hasErrorLabel("TransientTransactionError"))
        }
}
