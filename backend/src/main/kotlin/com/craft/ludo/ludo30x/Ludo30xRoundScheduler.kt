package com.craft.ludo.ludo30x

import com.craft.ludo.shared.config.AppProperties
import com.craft.ludo.shared.support.newId
import com.fasterxml.jackson.databind.ObjectMapper
import jakarta.annotation.PostConstruct
import jakarta.annotation.PreDestroy
import org.slf4j.LoggerFactory
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean
import org.springframework.dao.DuplicateKeyException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.data.domain.PageRequest
import org.springframework.data.mongodb.core.FindAndModifyOptions
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.data.redis.core.ReactiveStringRedisTemplate
import org.springframework.data.redis.listener.ChannelTopic
import org.springframework.scheduling.annotation.Scheduled
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import reactor.core.Disposable
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import reactor.core.publisher.Sinks
import reactor.core.scheduler.Schedulers
import reactor.util.retry.Retry
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicLong

/**
 * Extension point implemented by Phase 5 Betting & Settlement services without coupling Phase 4's
 * round state machine directly to wallet/outbox mutations.
 */
interface Ludo30xRoundLifecycleHook {
    fun onRoundOpened(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Mono<Void> = Mono.empty()
    fun settleRound(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Mono<Ludo30xRoundDocument> =
        Mono.just(round)
    fun voidRound(round: Ludo30xRoundDocument, reason: String): Mono<Ludo30xRoundDocument> =
        Mono.just(round.copy(status = Ludo30xRoundStatus.VOIDED))
}

@Component
@ConditionalOnMissingBean(Ludo30xRoundLifecycleHook::class)
class NoOpLudo30xRoundLifecycleHook : Ludo30xRoundLifecycleHook

data class Ludo30xRealtimeEnvelope(
    val type: String,
    val seq: Long,
    val tableId: String,
    val serverTime: Instant,
    val payload: Any,
)

data class Ludo30xRedisBroadcastMessage(
    val originId: String,
    val tableId: String,
    val targetUserId: String? = null,
    val json: String,
)

@Service
class Ludo30xRealtimePublisher @Autowired constructor(
    private val objectMapper: ObjectMapper,
    private val clock: Clock,
    @Autowired(required = false) private val redisTemplate: ReactiveStringRedisTemplate? = null,
    @Autowired(required = false) appProperties: AppProperties? = null,
) {
    constructor(objectMapper: ObjectMapper, clock: Clock) : this(objectMapper, clock, null, null)

    private data class TaggedRealtimeEvent(
        val targetUserId: String? = null,
        val json: String,
    )

    private val log = LoggerFactory.getLogger(Ludo30xRealtimePublisher::class.java)
    private val tableStreams = ConcurrentHashMap<String, Sinks.Many<TaggedRealtimeEvent>>()
    private val sequences = ConcurrentHashMap<String, AtomicLong>()
    private val originId: String = newId("l30x_rt")
    internal val redisChannel: String = "${(appProperties?.realtime?.redisChannel ?: "potludo:realtime").trim().ifEmpty { "potludo:realtime" }}:ludo30x"
    private var redisSubscription: Disposable? = null

    @PostConstruct
    fun startRedisSubscription() {
        val template = redisTemplate ?: return
        redisSubscription?.dispose()
        redisSubscription = Flux.defer { template.listenTo(ChannelTopic.of(redisChannel)) }
            .flatMap { msg ->
                decodeRedisMessage(msg.message)?.let { Mono.just(it) } ?: Mono.empty()
            }
            .filter { msg -> msg.originId != originId }
            .doOnNext { msg ->
                emitLocal(msg.tableId, TaggedRealtimeEvent(targetUserId = msg.targetUserId, json = msg.json))
            }
            .doOnError { error ->
                log.warn("LUDO 30X Redis Pub/Sub subscription failed for channel '{}'. Retrying.", redisChannel, error)
            }
            .subscribeOn(Schedulers.boundedElastic())
            .retryWhen(
                Retry.backoff(Long.MAX_VALUE, Duration.ofSeconds(2))
                    .maxBackoff(Duration.ofSeconds(30)),
            )
            .subscribe(
                {},
                { error ->
                    log.error("LUDO 30X Redis Pub/Sub subscription stopped for channel '{}'.", redisChannel, error)
                },
            )
    }

    @PreDestroy
    fun stopRedisSubscription() {
        redisSubscription?.dispose()
    }

    fun stream(tableId: String): Flux<String> =
        sinkFor(tableId).asFlux()
            .filter { it.targetUserId == null }
            .map { it.json }

    fun streamForUser(tableId: String, userId: String): Flux<String> =
        sinkFor(tableId).asFlux()
            .filter { it.targetUserId == null || it.targetUserId == userId }
            .map { it.json }

    fun publish(tableId: String, type: String, payload: Any) {
        emitEnvelope(tableId = tableId, targetUserId = null, type = type, payload = payload)
    }

    fun publishToUser(tableId: String, userId: String, type: String, payload: Any) {
        emitEnvelope(tableId = tableId, targetUserId = userId, type = type, payload = payload)
    }

    private fun emitEnvelope(tableId: String, targetUserId: String?, type: String, payload: Any) {
        val seq = sequences.computeIfAbsent(tableId) { AtomicLong(0L) }.incrementAndGet()
        val envelope = Ludo30xRealtimeEnvelope(
            type = type,
            seq = seq,
            tableId = tableId,
            serverTime = Instant.now(clock),
            payload = payload,
        )
        val encoded = objectMapper.writeValueAsString(envelope)
        emitLocal(tableId, TaggedRealtimeEvent(targetUserId = targetUserId, json = encoded))

        val template = redisTemplate ?: return
        val broadcastJson = objectMapper.writeValueAsString(
            Ludo30xRedisBroadcastMessage(
                originId = originId,
                tableId = tableId,
                targetUserId = targetUserId,
                json = encoded,
            ),
        )
        template.convertAndSend(redisChannel, broadcastJson)
            .onErrorResume { error ->
                log.warn(
                    "LUDO 30X Redis Pub/Sub broadcast failed for table '{}'; local clients were notified.",
                    tableId,
                    error,
                )
                Mono.empty()
            }
            .subscribe()
    }

    internal fun receiveRemoteBroadcastForTest(encodedRedisJson: String) {
        val msg = decodeRedisMessage(encodedRedisJson) ?: return
        if (msg.originId != originId) {
            emitLocal(msg.tableId, TaggedRealtimeEvent(targetUserId = msg.targetUserId, json = msg.json))
        }
    }

    private fun decodeRedisMessage(encoded: String): Ludo30xRedisBroadcastMessage? =
        try {
            objectMapper.readValue(encoded, Ludo30xRedisBroadcastMessage::class.java)
        } catch (error: Exception) {
            log.warn("Ignoring invalid LUDO 30X Redis Pub/Sub payload.", error)
            null
        }

    private fun emitLocal(tableId: String, event: TaggedRealtimeEvent) {
        val sink = sinkFor(tableId)
        synchronized(sink) {
            sink.tryEmitNext(event)
        }
    }

    private fun sinkFor(tableId: String): Sinks.Many<TaggedRealtimeEvent> =
        tableStreams.computeIfAbsent(tableId) {
            Sinks.many().multicast().onBackpressureBuffer(256, false)
        }
}

/**
 * Authoritative shared-table round lifecycle scheduler:
 * `BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT -> COMPLETED` (plus crash-recovery `VOIDED`).
 */
@Service
class Ludo30xRoundScheduler(
    private val properties: Ludo30xProperties,
    private val configService: Ludo30xConfigService,
    private val roundRepository: Ludo30xRoundRepository,
    private val diceService: Ludo30xDiceService,
    private val boardEngine: Ludo30xBoardEngine,
    private val redisLockService: Ludo30xRedisLockService,
    private val realtimePublisher: Ludo30xRealtimePublisher,
    private val clock: Clock,
    @Autowired(required = false) private val lifecycleHook: Ludo30xRoundLifecycleHook = NoOpLudo30xRoundLifecycleHook(),
    @Autowired(required = false) private val betRepository: Ludo30xBetRepository? = null,
    @Autowired(required = false) private val mongoTemplate: ReactiveMongoTemplate? = null,
) {
    private val log = LoggerFactory.getLogger(Ludo30xRoundScheduler::class.java)
    private val activeStatuses = listOf(
        Ludo30xRoundStatus.BETTING_OPEN,
        Ludo30xRoundStatus.BETTING_LOCKED,
        Ludo30xRoundStatus.ROLLING,
        Ludo30xRoundStatus.SETTLING,
        Ludo30xRoundStatus.RESULT,
    )

    @Volatile
    private var lastDisabledCheckAt: Instant = Instant.EPOCH

    @Scheduled(fixedDelay = 250L)
    fun scheduledTick() {
        val now = Instant.now(clock)
        if (!properties.enabled && now.isBefore(lastDisabledCheckAt.plusSeconds(3))) {
            return
        }
        try {
            tickTable(properties.tableId)
                .onErrorResume { error ->
                    log.warn("LUDO 30X scheduler tick failed for table '{}': {}", properties.tableId, error.message)
                    Mono.empty()
                }
                .block(Duration.ofSeconds(10))
        } catch (ex: Exception) {
            log.warn("LUDO 30X scheduler tick timed out for table '{}': {}", properties.tableId, ex.message)
        }
    }

    fun tickTable(tableId: String = properties.tableId): Mono<Ludo30xRoundDocument> {
        return configService.getActiveConfig(tableId)
            .flatMap { config ->
                if (!config.enabled) {
                    lastDisabledCheckAt = Instant.now(clock)
                    // Q7.3 Option 1: gracefully drain an already-started round that has active bets/settlement; never open new rounds.
                    val existingMono = roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(tableId, activeStatuses)
                        ?: Mono.empty()
                    return@flatMap existingMono
                        .filter { active -> active.status != Ludo30xRoundStatus.BETTING_OPEN || active.betCount > 0 }
                        .flatMap {
                            redisLockService.withTableLock(tableId) {
                                processLockedTick(tableId, config)
                            }
                        }
                }
                redisLockService.withTableLock(tableId) {
                    processLockedTick(tableId, config)
                }
            }
    }

    private fun processLockedTick(tableId: String, config: Ludo30xConfigDocument): Mono<Ludo30xRoundDocument> {
        val now = Instant.now(clock)
        return roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(tableId, activeStatuses)
            .switchIfEmpty(
                Mono.defer {
                    if (config.enabled) openNextRound(tableId, config, now) else Mono.empty()
                },
            )
            .flatMap { current -> advanceRoundIfDue(current, config, now) }
            .onErrorResume(OptimisticLockingFailureException::class.java) {
                roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(tableId, activeStatuses)
            }
    }

    private fun advanceRoundIfDue(
        round: Ludo30xRoundDocument,
        config: Ludo30xConfigDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        return when (round.status) {
            Ludo30xRoundStatus.BETTING_OPEN -> {
                if (!now.isBefore(round.bettingEndsAt)) {
                    val locked = round.copy(
                        status = Ludo30xRoundStatus.BETTING_LOCKED,
                        lockedAt = now,
                        updatedAt = now,
                    )
                    roundRepository.save(locked).doOnSuccess { saved ->
                        realtimePublisher.publish(
                            saved.tableId,
                            "round_locked",
                            mapOf(
                                "roundId" to saved.id,
                                "roundNumber" to saved.roundNumber,
                                "colorTotals" to saved.colorTotalsCoins,
                                "totalStake" to saved.totalStakeCoins,
                                "lockedAt" to saved.lockedAt,
                            ),
                        )
                    }
                } else {
                    Mono.just(round)
                }
            }

            Ludo30xRoundStatus.BETTING_LOCKED -> {
                val lockedAt = round.lockedAt ?: round.bettingEndsAt
                val lockCutoff = lockedAt.plusMillis(config.betLockBufferMillis)
                val recoveryCutoff = lockCutoff.plusSeconds(30)
                when {
                    now.isAfter(recoveryCutoff) -> {
                        voidStalledRound(round, "BETTING_LOCKED phase stalled past crash-recovery SLA.", now)
                    }
                    !now.isBefore(lockCutoff) -> {
                        val outcome = diceService.rollRoundOutcome(round.id)
                        val evaluations = boardEngine.evaluateAllZones(
                            winningZone = outcome.winningZone,
                            dice1 = outcome.dice1,
                            dice2 = outcome.dice2,
                            multipliersBps = config.multipliersBps,
                        )
                        val rolled = round.copy(
                            status = Ludo30xRoundStatus.ROLLING,
                            rolledAt = now,
                            winningZone = outcome.winningZone,
                            dice1 = outcome.dice1,
                            dice2 = outcome.dice2,
                            diceSum = outcome.diceSum,
                            crownTriggered = outcome.crownTriggered,
                            rngAuditHash = outcome.rngAuditHash,
                            updatedAt = now,
                        )
                        roundRepository.save(rolled).doOnSuccess { saved ->
                            realtimePublisher.publish(
                                saved.tableId,
                                "dice_rolled",
                                mapOf(
                                    "roundId" to saved.id,
                                    "roundNumber" to saved.roundNumber,
                                    "winningZone" to saved.winningZone,
                                    "dice1" to saved.dice1,
                                    "dice2" to saved.dice2,
                                    "diceSum" to saved.diceSum,
                                    "crownTriggered" to saved.crownTriggered,
                                    "rngAuditHash" to saved.rngAuditHash,
                                    "boardEvaluations" to evaluations,
                                ),
                            )
                        }
                    }
                    else -> Mono.just(round)
                }
            }

            Ludo30xRoundStatus.ROLLING -> {
                val rolledAt = round.rolledAt ?: now
                val rollCutoff = rolledAt.plusMillis(config.rollingMillis)
                when {
                    round.winningZone == null || round.dice1 == null || round.dice2 == null -> {
                        // Pre-roll outcome missing: safe to void remaining PLACED bets.
                        voidStalledRound(round, "Missing RNG outcome during ROLLING phase.", now)
                    }
                    !now.isBefore(rollCutoff) -> {
                        // Outcome already persisted: always complete settlement (never void rolled rounds).
                        settleAndTransitionToResult(round, config, now)
                    }
                    else -> Mono.just(round)
                }
            }

            Ludo30xRoundStatus.SETTLING -> {
                if (round.winningZone == null || round.dice1 == null || round.dice2 == null) {
                    voidStalledRound(round, "SETTLING phase missing RNG outcome.", now)
                } else {
                    // Post-roll crash recovery: resume settling remaining PLACED bets deterministically.
                    settleAndTransitionToResult(round, config, now)
                }
            }

            Ludo30xRoundStatus.RESULT -> {
                val settledAt = round.settledAt ?: round.updatedAt
                val nextCutoff = settledAt.plusMillis(config.resultPauseMillis)
                if (!now.isBefore(nextCutoff)) {
                    countPlacedBets(round.id).flatMap { remainingPlaced ->
                        if (remainingPlaced > 0L) {
                            log.error(
                                "Blocked RESULT -> COMPLETED for round '{}' because {} bets remain PLACED.",
                                round.id,
                                remainingPlaced,
                            )
                            Mono.just(round)
                        } else {
                            conditionalCompleteResultRound(round, now)
                                .flatMap { openNextRound(round.tableId, config, now) }
                                .switchIfEmpty(
                                    Mono.defer {
                                        roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(
                                            round.tableId,
                                            activeStatuses,
                                        ).defaultIfEmpty(round)
                                    },
                                )
                        }
                    }
                } else {
                    Mono.just(round)
                }
            }

            Ludo30xRoundStatus.COMPLETED,
            Ludo30xRoundStatus.VOIDED,
            -> openNextRound(round.tableId, config, now)
        }
    }

    private fun settleAndTransitionToResult(
        round: Ludo30xRoundDocument,
        config: Ludo30xConfigDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val settlingMono = if (round.status == Ludo30xRoundStatus.ROLLING) {
            conditionalMoveToSettling(round, now)
        } else {
            Mono.just(round)
        }
        return settlingMono
            .flatMap { settling -> lifecycleHook.settleRound(settling, config) }
            .flatMap { settled ->
                countPlacedBets(settled.id).flatMap { remainingPlaced ->
                    if (remainingPlaced > 0L) {
                        log.warn(
                            "Keeping round '{}' in SETTLING: {} bets still PLACED.",
                            settled.id,
                            remainingPlaced,
                        )
                        Mono.just(settled.copy(status = Ludo30xRoundStatus.SETTLING, updatedAt = now))
                    } else {
                        val resultRound = settled.copy(
                            status = Ludo30xRoundStatus.RESULT,
                            settledAt = settled.settledAt ?: now,
                            updatedAt = now,
                        )
                        conditionalMoveToResult(settled, resultRound, now)
                            .doOnSuccess { saved ->
                                if (saved.status == Ludo30xRoundStatus.RESULT) {
                                    realtimePublisher.publish(
                                        saved.tableId,
                                        "round_settled",
                                        mapOf(
                                            "roundId" to saved.id,
                                            "roundNumber" to saved.roundNumber,
                                            "winningZone" to saved.winningZone,
                                            "dice1" to saved.dice1,
                                            "dice2" to saved.dice2,
                                            "diceSum" to saved.diceSum,
                                            "crownTriggered" to saved.crownTriggered,
                                            "totalPayout" to saved.totalPayoutCoins,
                                            "settledAt" to saved.settledAt,
                                        ),
                                    )
                                }
                            }
                    }
                }
            }
    }

    private fun voidStalledRound(
        round: Ludo30xRoundDocument,
        reason: String,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        log.warn("Voiding stalled LUDO 30X round '{}' (status={}): {}", round.id, round.status, reason)
        return lifecycleHook.voidRound(round, reason)
            .flatMap { voided ->
                countPlacedBets(voided.id).flatMap { remainingPlaced ->
                    if (remainingPlaced > 0L) {
                        log.warn(
                            "Keeping round '{}' non-VOIDED because {} bets still PLACED for refund.",
                            voided.id,
                            remainingPlaced,
                        )
                        Mono.just(voided)
                    } else {
                        conditionalMoveToVoided(round, voided, now)
                            .doOnSuccess { saved ->
                                if (saved.status == Ludo30xRoundStatus.VOIDED) {
                                    realtimePublisher.publish(
                                        saved.tableId,
                                        "round_voided",
                                        mapOf(
                                            "roundId" to saved.id,
                                            "roundNumber" to saved.roundNumber,
                                            "reason" to reason,
                                        ),
                                    )
                                }
                            }
                    }
                }
            }
    }

    private fun countPlacedBets(roundId: String): Mono<Long> =
        betRepository?.countByRoundIdAndStatus(roundId, Ludo30xBetStatus.PLACED) ?: Mono.just(0L)

    private fun conditionalMoveToSettling(
        round: Ludo30xRoundDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val template = mongoTemplate
            ?: return roundRepository.save(round.copy(status = Ludo30xRoundStatus.SETTLING, updatedAt = now))
        val query = Query.query(
            Criteria.where("_id").`is`(round.id)
                .and("status").`is`(Ludo30xRoundStatus.ROLLING),
        )
        val update = Update()
            .set("status", Ludo30xRoundStatus.SETTLING)
            .set("updatedAt", now)
        return template.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xRoundDocument::class.java,
        ).switchIfEmpty(roundRepository.findById(round.id).defaultIfEmpty(round))
    }

    private fun conditionalMoveToResult(
        source: Ludo30xRoundDocument,
        resultRound: Ludo30xRoundDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val template = mongoTemplate ?: return roundRepository.save(resultRound)
        val query = Query.query(
            Criteria.where("_id").`is`(source.id)
                .and("status").`is`(Ludo30xRoundStatus.SETTLING),
        )
        val update = Update()
            .set("status", Ludo30xRoundStatus.RESULT)
            .set("settledAt", resultRound.settledAt ?: now)
            .set("totalStakeCoins", resultRound.totalStakeCoins)
            .set("totalPayoutCoins", resultRound.totalPayoutCoins)
            .set("houseNetProfitCoins", resultRound.houseNetProfitCoins)
            .set("updatedAt", now)
        return template.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xRoundDocument::class.java,
        ).switchIfEmpty(roundRepository.findById(source.id).defaultIfEmpty(source))
    }

    private fun conditionalCompleteResultRound(
        round: Ludo30xRoundDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val template = mongoTemplate
            ?: return roundRepository.save(
                round.copy(status = Ludo30xRoundStatus.COMPLETED, completedAt = now, updatedAt = now),
            )
        val query = Query.query(
            Criteria.where("_id").`is`(round.id)
                .and("status").`is`(Ludo30xRoundStatus.RESULT),
        )
        val update = Update()
            .set("status", Ludo30xRoundStatus.COMPLETED)
            .set("completedAt", now)
            .set("updatedAt", now)
        return template.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xRoundDocument::class.java,
        )
    }

    private fun conditionalMoveToVoided(
        original: Ludo30xRoundDocument,
        voided: Ludo30xRoundDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        val template = mongoTemplate
            ?: return roundRepository.save(
                voided.copy(status = Ludo30xRoundStatus.VOIDED, completedAt = now, updatedAt = now),
            )
        val query = Query.query(
            Criteria.where("_id").`is`(original.id)
                .and("status").`in`(
                    Ludo30xRoundStatus.BETTING_LOCKED,
                    Ludo30xRoundStatus.ROLLING,
                    Ludo30xRoundStatus.SETTLING,
                ),
        )
        val update = Update()
            .set("status", Ludo30xRoundStatus.VOIDED)
            .set("completedAt", now)
            .set("updatedAt", now)
        return template.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            Ludo30xRoundDocument::class.java,
        ).switchIfEmpty(roundRepository.findById(original.id).defaultIfEmpty(original))
    }

    private fun openNextRound(
        tableId: String,
        config: Ludo30xConfigDocument,
        now: Instant,
    ): Mono<Ludo30xRoundDocument> {
        if (!config.enabled) {
            return Mono.empty()
        }
        return roundRepository.findFirstByTableIdOrderByRoundNumberDesc(tableId)
            .map { last -> last.roundNumber + 1L }
            .defaultIfEmpty(1L)
            .flatMap { nextRoundNumber ->
                val newRound = Ludo30xRoundDocument(
                    roundNumber = nextRoundNumber,
                    tableId = tableId,
                    configVersion = config.version,
                    status = Ludo30xRoundStatus.BETTING_OPEN,
                    bettingStartsAt = now,
                    bettingEndsAt = now.plusSeconds(config.bettingSeconds.toLong()),
                    createdAt = now,
                    updatedAt = now,
                )
                roundRepository.save(newRound)
                    .flatMap { saved ->
                        lifecycleHook.onRoundOpened(saved, config)
                            .thenReturn(saved)
                            .doOnSuccess { opened ->
                                realtimePublisher.publish(
                                    opened.tableId,
                                    "round_state",
                                    mapOf(
                                        "roundId" to opened.id,
                                        "roundNumber" to opened.roundNumber,
                                        "status" to opened.status,
                                        "bettingStartsAt" to opened.bettingStartsAt,
                                        "bettingEndsAt" to opened.bettingEndsAt,
                                        "colorTotals" to opened.colorTotalsCoins,
                                        "totalStake" to opened.totalStakeCoins,
                                    ),
                                )
                            }
                    }
                    .onErrorResume(DuplicateKeyException::class.java) {
                        roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(tableId, activeStatuses)
                            .switchIfEmpty(roundRepository.findFirstByTableIdOrderByRoundNumberDesc(tableId))
                    }
            }
    }

    fun getCurrentOrRecentRound(tableId: String): Mono<Ludo30xRoundDocument> =
        roundRepository.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(tableId, activeStatuses)
            .switchIfEmpty(roundRepository.findFirstByTableIdOrderByRoundNumberDesc(tableId))

    fun getRecentCompletedRounds(tableId: String, limit: Int = 20): Flux<Ludo30xRoundDocument> =
        roundRepository.findByTableIdAndStatusOrderBySettledAtDesc(
            tableId,
            Ludo30xRoundStatus.COMPLETED,
            PageRequest.of(0, limit.coerceIn(1, 50)),
        )
}
