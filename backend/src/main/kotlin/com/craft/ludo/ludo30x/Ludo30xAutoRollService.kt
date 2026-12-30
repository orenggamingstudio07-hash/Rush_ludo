package com.craft.ludo.ludo30x

import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.shared.api.DomainException
import org.slf4j.LoggerFactory
import org.springframework.dao.DuplicateKeyException
import org.springframework.data.mongodb.core.FindAndModifyOptions
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Instant

data class Ludo30xStartAutoRollRequest(
    val selections: List<Ludo30xBetSelectionRequest>,
    val rounds: Int? = null,
    val stopOnWinAmount: Long? = null,
    val stopOnCrown: Boolean = false,
    val stopLossLimit: Long? = null,
)

/**
 * Persistent server-side Auto Roll coordinator (`5 / 10 / 20 / unlimited capped at 500`, `Q5`).
 * Starts strictly on the next eligible round opened after activation (`roundNumber >= startFromRoundNumber`).
 */
@Service
class Ludo30xAutoRollService(
    private val autoRollRepository: Ludo30xAutoRollRepository,
    private val roundRepository: Ludo30xRoundRepository,
    private val betRepository: Ludo30xBetRepository,
    private val guestSessionRepository: GuestSessionRepository,
    private val configService: Ludo30xConfigService,
    private val configValidator: Ludo30xConfigValidator,
    private val walletService: Ludo30xWalletService,
    private val bettingService: Ludo30xBettingService,
    private val mongoTemplate: ReactiveMongoTemplate,
    private val realtimePublisher: Ludo30xRealtimePublisher,
    private val clock: Clock,
) : Ludo30xPostSettlementListener {
    private val log = LoggerFactory.getLogger(Ludo30xAutoRollService::class.java)

    fun startAutoRoll(
        tableId: String,
        principal: SessionPrincipal,
        request: Ludo30xStartAutoRollRequest,
    ): Mono<Ludo30xAutoRollDocument> {
        val normalizedTableId = tableId.trim()
        if (request.selections.isEmpty()) {
            return Mono.error(DomainException(HttpStatus.BAD_REQUEST, "Auto Roll requires at least one color selection."))
        }

        return configService.getActiveConfig(normalizedTableId)
            .flatMap { config ->
                if (!config.enabled) {
                    return@flatMap Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "LUDO 30X is currently disabled."))
                }

                val selections = request.selections.map { Ludo30xAutoRollSelection(it.color, it.stake) }
                val remaining = request.rounds ?: config.maxUnlimitedAutoRolls
                val totalStakePerRound = selections.fold(0L) { acc, sel -> Math.addExact(acc, sel.stakeCoins) }

                walletService.assertLocalCoinModeAllowed(principal, config)
                    .then(walletService.getAvailableBalance(principal.id))
                    .flatMap { availableBalance ->
                        if (availableBalance < totalStakePerRound) {
                            return@flatMap Mono.error(
                                DomainException(
                                    HttpStatus.PAYMENT_REQUIRED,
                                    "Insufficient balance ($availableBalance coins) to start Auto Roll requiring $totalStakePerRound coins per round.",
                                ),
                            )
                        }

                        roundRepository.findFirstByTableIdOrderByRoundNumberDesc(config.tableId)
                            .map { latest -> latest.roundNumber + 1L }
                            .defaultIfEmpty(1L)
                            .flatMap { nextEligibleRoundNumber ->
                                val now = Instant.now(clock)
                                val plan = Ludo30xAutoRollDocument(
                                    userId = principal.id,
                                    tableId = config.tableId,
                                    selections = selections,
                                    requestedRounds = request.rounds,
                                    startFromRoundNumber = nextEligibleRoundNumber,
                                    maxRoundsCap = config.maxUnlimitedAutoRolls,
                                    executedRounds = 0,
                                    remainingRounds = remaining,
                                    stopOnWinAmountCoins = request.stopOnWinAmount,
                                    stopOnCrown = request.stopOnCrown,
                                    stopLossLimitCoins = request.stopLossLimit,
                                    cumulativeNetProfitCoins = 0L,
                                    status = Ludo30xAutoRollStatus.ACTIVE,
                                    createdAt = now,
                                    updatedAt = now,
                                )

                                try {
                                    configValidator.validateAutoRollPlan(plan, config)
                                } catch (ex: IllegalArgumentException) {
                                    return@flatMap Mono.error(DomainException(HttpStatus.BAD_REQUEST, ex.message ?: "Invalid Auto Roll request."))
                                }

                                autoRollRepository.findFirstByTableIdAndUserIdAndStatus(
                                    config.tableId,
                                    principal.id,
                                    Ludo30xAutoRollStatus.ACTIVE,
                                )
                                    .flatMap<Ludo30xAutoRollDocument> {
                                        Mono.error(DomainException(HttpStatus.CONFLICT, "An active Auto Roll plan already exists on this table."))
                                    }
                                    .switchIfEmpty(
                                        Mono.defer {
                                            autoRollRepository.save(plan)
                                                .onErrorMap(DuplicateKeyException::class.java) {
                                                    DomainException(HttpStatus.CONFLICT, "An active Auto Roll plan already exists on this table.")
                                                }
                                        },
                                    )
                                    .doOnSuccess { saved -> publishAutoRollUpdate(saved) }
                            }
                    }
            }
    }

    fun stopAutoRoll(
        tableId: String,
        userId: String,
        reasonStatus: Ludo30xAutoRollStatus = Ludo30xAutoRollStatus.STOPPED_USER,
    ): Mono<Ludo30xAutoRollDocument> {
        val normalizedTableId = tableId.trim()
        val now = Instant.now(clock)
        val query = Query.query(
            Criteria.where("tableId").`is`(normalizedTableId)
                .and("userId").`is`(userId)
                .and("status").`is`(Ludo30xAutoRollStatus.ACTIVE),
        )
        val update = Update()
            .set("status", reasonStatus)
            .set("updatedAt", now)

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xAutoRollDocument::class.java,
        )
            .doOnSuccess { stopped ->
                if (stopped != null) {
                    publishAutoRollUpdate(stopped)
                }
            }
    }

    fun executeForOpenedRound(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Mono<Void> {
        if (round.status != Ludo30xRoundStatus.BETTING_OPEN) {
            return Mono.empty()
        }
        return autoRollRepository.findByTableIdAndStatusOrderByCreatedAtAsc(round.tableId, Ludo30xAutoRollStatus.ACTIVE)
            .concatMap { plan ->
                executeSinglePlanForRound(plan, round, config)
                    .onErrorResume { err ->
                        log.warn("Auto Roll execution failed for plan '{}' round '{}': {}", plan.id, round.id, err.message)
                        Mono.empty()
                    }
            }
            .then()
    }

    private fun executeSinglePlanForRound(
        plan: Ludo30xAutoRollDocument,
        round: Ludo30xRoundDocument,
        config: Ludo30xConfigDocument,
    ): Mono<Ludo30xAutoRollDocument> {
        if (round.roundNumber < plan.startFromRoundNumber || plan.lastExecutedRoundNumber >= round.roundNumber) {
            // Q5 invariant: starts strictly on >= startFromRoundNumber and executes at most once per roundNumber.
            return Mono.just(plan)
        }
        if (!config.enabled) {
            return stopPlanById(plan.id, Ludo30xAutoRollStatus.STOPPED_TABLE_DISABLED)
        }
        if (plan.remainingRounds <= 0) {
            return stopPlanById(plan.id, Ludo30xAutoRollStatus.COMPLETED)
        }

        val now = Instant.now(clock)
        val deterministicRequestId = "ar_${plan.id}_rnd_${round.roundNumber}"
        return betRepository.findByRoundIdAndUserIdAndClientRequestId(round.id, plan.userId, deterministicRequestId)
            .flatMap {
                // Bet already recorded (e.g. scheduler retry); ensure plan counters synced without double-decrement.
                decrementPlanOnBetPlaced(plan, round.roundNumber)
            }
            .switchIfEmpty(
                Mono.defer {
                    guestSessionRepository.findFirstByUserIdOrderByUpdatedAtDesc(plan.userId)
                        .filter { it.expiresAt.isAfter(now) }
                        .switchIfEmpty(Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Session expired.")))
                        .flatMap { session ->
                            val principal = SessionPrincipal(
                                id = session.userId,
                                sessionToken = session.sessionToken,
                                displayName = session.displayName,
                                operatorUserId = session.operatorUserId,
                                operatorId = session.operatorId,
                            )
                            val betSelections = plan.selections.map { Ludo30xBetSelection(color = it.color, stakeCoins = it.stakeCoins) }

                            bettingService.placeAutoBet(
                                roundId = round.id,
                                principal = principal,
                                clientRequestId = deterministicRequestId,
                                selections = betSelections,
                                autoRollPlanId = plan.id,
                            )
                                .flatMap {
                                    decrementPlanOnBetPlaced(plan, round.roundNumber)
                                }
                        }
                },
            )
            .onErrorResume(DomainException::class.java) { err ->
                when (err.status) {
                    HttpStatus.PAYMENT_REQUIRED ->
                        stopPlanById(plan.id, Ludo30xAutoRollStatus.STOPPED_INSUFFICIENT_FUNDS)
                    HttpStatus.UNAUTHORIZED, HttpStatus.LOCKED ->
                        stopPlanById(plan.id, Ludo30xAutoRollStatus.STOPPED_USER)
                    HttpStatus.SERVICE_UNAVAILABLE ->
                        stopPlanById(plan.id, Ludo30xAutoRollStatus.STOPPED_TABLE_DISABLED)
                    else -> Mono.just(plan)
                }
            }
    }

    override fun onBetSettled(bet: Ludo30xBetDocument, round: Ludo30xRoundDocument): Mono<Void> {
        val planId = bet.autoRollPlanId ?: return Mono.empty()
        if (!bet.isAutoRoll) return Mono.empty()

        return autoRollRepository.findById(planId)
            .filter { it.status == Ludo30xAutoRollStatus.ACTIVE }
            .flatMap { plan ->
                val newCumulativeProfit = plan.cumulativeNetProfitCoins + bet.netProfitCoins
                val hitCrown = plan.stopOnCrown &&
                    round.crownTriggered &&
                    bet.selections.any { it.outcomeCode == Ludo30xOutcomeCode.CROWN_30X }
                val hitWinLimit = plan.stopOnWinAmountCoins != null &&
                    bet.totalPayoutCoins >= plan.stopOnWinAmountCoins
                val hitLossLimit = plan.stopLossLimitCoins != null &&
                    newCumulativeProfit <= -plan.stopLossLimitCoins

                val nextStatus = when {
                    hitCrown || hitWinLimit -> Ludo30xAutoRollStatus.STOPPED_WIN_LIMIT
                    hitLossLimit -> Ludo30xAutoRollStatus.STOPPED_LOSS_LIMIT
                    plan.remainingRounds <= 0 -> Ludo30xAutoRollStatus.COMPLETED
                    else -> Ludo30xAutoRollStatus.ACTIVE
                }

                val now = Instant.now(clock)
                val query = Query.query(
                    Criteria.where("_id").`is`(plan.id)
                        .and("status").`is`(Ludo30xAutoRollStatus.ACTIVE),
                )
                val update = Update()
                    .set("cumulativeNetProfitCoins", newCumulativeProfit)
                    .set("status", nextStatus)
                    .set("updatedAt", now)

                mongoTemplate.findAndModify(
                    query,
                    update,
                    FindAndModifyOptions.options().upsert(false).returnNew(true),
                    Ludo30xAutoRollDocument::class.java,
                )
                    .doOnSuccess { updated ->
                        if (updated != null && updated.status != Ludo30xAutoRollStatus.ACTIVE) {
                            publishAutoRollUpdate(updated)
                        }
                    }
                    .then()
            }
            .then()
    }

    private fun decrementPlanOnBetPlaced(plan: Ludo30xAutoRollDocument, roundNumber: Long): Mono<Ludo30xAutoRollDocument> {
        val now = Instant.now(clock)
        val query = Query.query(
            Criteria.where("_id").`is`(plan.id)
                .and("status").`is`(Ludo30xAutoRollStatus.ACTIVE)
                .and("remainingRounds").gt(0)
                .and("lastExecutedRoundNumber").lt(roundNumber),
        )
        val update = Update()
            .inc("executedRounds", 1)
            .inc("remainingRounds", -1)
            .set("lastExecutedRoundNumber", roundNumber)
            .set("updatedAt", now)

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xAutoRollDocument::class.java,
        )
            .flatMap { updated ->
                publishAutoRollUpdate(updated)
                Mono.just(updated)
            }
            .defaultIfEmpty(plan)
    }

    private fun stopPlanById(planId: String, targetStatus: Ludo30xAutoRollStatus): Mono<Ludo30xAutoRollDocument> {
        val now = Instant.now(clock)
        val query = Query.query(
            Criteria.where("_id").`is`(planId)
                .and("status").`is`(Ludo30xAutoRollStatus.ACTIVE),
        )
        val update = Update()
            .set("status", targetStatus)
            .set("updatedAt", now)

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xAutoRollDocument::class.java,
        )
            .doOnSuccess { updated ->
                if (updated != null) {
                    publishAutoRollUpdate(updated)
                }
            }
    }

    private fun publishAutoRollUpdate(plan: Ludo30xAutoRollDocument) {
        realtimePublisher.publishToUser(
            tableId = plan.tableId,
            userId = plan.userId,
            type = "auto_roll_updated",
            payload = mapOf(
                "autoRollPlan" to mapOf(
                    "planId" to plan.id,
                    "status" to plan.status,
                    "startFromRoundNumber" to plan.startFromRoundNumber,
                    "remainingRounds" to plan.remainingRounds,
                    "executedRounds" to plan.executedRounds,
                    "cumulativeNetProfit" to plan.cumulativeNetProfitCoins,
                    "selections" to plan.selections,
                ),
            ),
        )
    }
}

/**
 * Coordinates Phase 5 lifecycle hooks cleanly into `Ludo30xRoundScheduler` without circular dependencies.
 */
@Component
class Ludo30xLifecycleCoordinator(
    private val autoRollService: Ludo30xAutoRollService,
    private val settlementService: Ludo30xSettlementService,
) : Ludo30xRoundLifecycleHook {
    override fun onRoundOpened(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Mono<Void> =
        autoRollService.executeForOpenedRound(round, config)

    override fun settleRound(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Mono<Ludo30xRoundDocument> =
        settlementService.settleRoundBets(round, config).map { it.round }

    override fun voidRound(round: Ludo30xRoundDocument, reason: String): Mono<Ludo30xRoundDocument> =
        settlementService.voidRoundBets(round, reason).thenReturn(round)
}
