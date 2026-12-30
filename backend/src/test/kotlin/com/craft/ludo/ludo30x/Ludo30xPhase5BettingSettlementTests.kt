package com.craft.ludo.ludo30x

import com.craft.ludo.identity.GuestSessionDocument
import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.session.SessionBindingService
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.shared.config.AppProperties
import com.craft.ludo.wallet.WalletAccountDocument
import com.craft.ludo.wallet.WalletAccountRepository
import com.craft.ludo.wallet.WalletEntryRepository
import com.craft.ludo.wallet.WalletService
import com.craft.ludo.wallet.WalletTransactionRepository
import com.craft.ludo.wallet.WalletTransactionType
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import com.mongodb.MongoCommandException
import com.mongodb.ServerAddress
import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.bson.BsonArray
import org.bson.BsonDocument
import org.bson.BsonInt32
import org.bson.BsonString
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyCollection
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.redis.RedisConnectionFailureException
import org.springframework.data.redis.core.ReactiveStringRedisTemplate
import org.springframework.data.redis.core.ReactiveValueOperations
import org.springframework.http.HttpStatus
import org.springframework.transaction.reactive.TransactionalOperator
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import reactor.test.StepVerifier
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset

private class Phase5MutableClock(initial: Instant) : Clock() {
    var current: Instant = initial
    override fun getZone(): ZoneId = ZoneOffset.UTC
    override fun withZone(zone: ZoneId): Clock = this
    override fun instant(): Instant = current
    fun advanceSeconds(seconds: Long) { current = current.plusSeconds(seconds) }
    fun advanceMillis(millis: Long) { current = current.plusMillis(millis) }
}

class Ludo30xPhase5BettingSettlementTests {
    private val fixedClock: Clock = Clock.fixed(Instant.parse("2026-12-30T10:00:00Z"), ZoneOffset.UTC)
    private val properties = Ludo30xProperties()
    private val defaultConfig = properties.toInitialConfigDocument(fixedClock)
    private val boardEngine = Ludo30xBoardEngine()
    private val multiplierEngine = Ludo30xMultiplierEngine(boardEngine)
    private val validator = Ludo30xConfigValidator()
    private val objectMapper: ObjectMapper = jacksonObjectMapper().findAndRegisterModules()

    @Test
    fun `multiplier engine applies Q1 Largest-Remainder cap deterministically across permutations and preserves audit fields`() {
        // {10k RED, 10k GREEN, 5k BLUE} on winningZone=RED, dice=(6,6) -> raw {300_000, 20_000, 10_000}, sum=330_000
        val baseSelections = listOf(
            Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
            Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 10_000L),
            Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 5_000L),
        )
        val result = multiplierEngine.evaluateBetSlip(baseSelections, Ludo30xZoneColor.RED, 6, 6, defaultConfig)

        assertThat(result.uncappedTotalPayoutCoins).isEqualTo(330_000L)
        assertThat(result.capApplied).isTrue()
        assertThat(result.cappedAmountCoins).isEqualTo(30_000L)
        assertThat(result.totalPayoutCoins).isEqualTo(300_000L)
        assertThat(result.netProfitCoins).isEqualTo(275_000L)
        assertThat(result.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PAYOUT)

        val byColor = result.selections.associateBy { it.color }
        assertThat(byColor[Ludo30xZoneColor.RED]?.rawPayoutCoins).isEqualTo(300_000L)
        assertThat(byColor[Ludo30xZoneColor.RED]?.allocatedPayoutCoins).isEqualTo(272_727L)
        assertThat(byColor[Ludo30xZoneColor.GREEN]?.rawPayoutCoins).isEqualTo(20_000L)
        assertThat(byColor[Ludo30xZoneColor.GREEN]?.allocatedPayoutCoins).isEqualTo(18_182L)
        assertThat(byColor[Ludo30xZoneColor.BLUE]?.rawPayoutCoins).isEqualTo(10_000L)
        assertThat(byColor[Ludo30xZoneColor.BLUE]?.allocatedPayoutCoins).isEqualTo(9_091L)

        // Symmetric tie-break {10k RED, 7.5k GREEN, 7.5k BLUE}: GREEN (ordinal 1) precedes BLUE (ordinal 2)
        // regardless of input list order.
        val tieA = multiplierEngine.evaluateBetSlip(
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 7_500L),
                Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 7_500L),
            ),
            Ludo30xZoneColor.RED,
            6,
            6,
            defaultConfig,
        )
        val tieReversed = multiplierEngine.evaluateBetSlip(
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 7_500L),
                Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 7_500L),
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
            ),
            Ludo30xZoneColor.RED,
            6,
            6,
            defaultConfig,
        )
        assertThat(tieA.totalPayoutCoins).isEqualTo(300_000L)
        assertThat(tieA.selections.associate { it.color to it.allocatedPayoutCoins })
            .isEqualTo(tieReversed.selections.associate { it.color to it.allocatedPayoutCoins })
            .containsEntry(Ludo30xZoneColor.RED, 272_727L)
            .containsEntry(Ludo30xZoneColor.GREEN, 13_637L)
            .containsEntry(Ludo30xZoneColor.BLUE, 13_636L)
    }

    @Test
    fun `multiplier engine honors Q3 Gold Star 1_0x gross return and verified 144-state capped RTP bounds`() {
        // Gold Star 1.0x gross return on 100 coins -> 100 gross payout, 0 net profit, LUDO30X_REFUND
        val starCalc = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 100L)),
            winningZone = Ludo30xZoneColor.GREEN,
            dice1 = 3,
            dice2 = 5,
            config = defaultConfig,
        )
        assertThat(starCalc.totalPayoutCoins).isEqualTo(100L)
        assertThat(starCalc.netProfitCoins).isEqualTo(0L)
        assertThat(starCalc.capApplied).isFalse()
        assertThat(starCalc.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_REFUND)

        // Exact 144-state capped RTP assertions for documented slips
        val slips = listOf(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L)) to 95.3472,
            Ludo30xZoneColor.entries.map { Ludo30xBetSelection(it, 6_250L) } to 95.3472,
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 7_500L),
                Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 7_500L),
            ) to 94.5139,
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 10_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 5_000L),
            ) to 93.9583,
        )

        for ((slip, expectedRtpPercent) in slips) {
            val totalStake = slip.sumOf { it.stakeCoins }
            var totalCappedPayout = 0L
            for (wz in Ludo30xZoneColor.entries) {
                for (d1 in 1..6) {
                    for (d2 in 1..6) {
                        val res = multiplierEngine.evaluateBetSlip(slip, wz, d1, d2, defaultConfig)
                        assertThat(res.totalPayoutCoins).isLessThanOrEqualTo(300_000L)
                        totalCappedPayout += res.totalPayoutCoins
                    }
                }
            }
            val observedRtp = (totalCappedPayout.toDouble() / (144.0 * totalStake.toDouble())) * 100.0
            assertThat(observedRtp).isCloseTo(expectedRtpPercent, org.assertj.core.data.Offset.offset(0.0002))
        }
    }

    @Test
    fun `Q2 validator enforces multiples of 10 from configured chip denominations`() {
        validator.validateBetSelections(
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 110L),
                Ludo30xBetSelection(Ludo30xZoneColor.YELLOW, 5_000L),
            ),
            defaultConfig,
        )

        // Not a multiple of 10
        assertThatThrownBy {
            validator.validateBetSelections(
                listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 25L)),
                defaultConfig,
            )
        }.hasMessageContaining("multiple of 10")

        // Custom config without 10 chip -> 30 coins cannot be formed from [20, 50, 100]
        val customCfg = defaultConfig.copy(
            minBetCoins = 20L,
            chipValuesCoins = listOf(20L, 50L, 100L),
        )
        assertThatThrownBy {
            validator.validateBetSelections(
                listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 30L)),
                customCfg,
            )
        }.hasMessageContaining("configured chips")
    }

    @Test
    fun `wallet service blocks operator-bound accounts while Q4 operator settlement is disabled`() {
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val walAccRepo = mock(WalletAccountRepository::class.java)
        val walTxnRepo = mock(WalletTransactionRepository::class.java)
        val walEntRepo = mock(WalletEntryRepository::class.java)
        val guestRepo = mock(GuestSessionRepository::class.java)
        val bindingService = mock(SessionBindingService::class.java)
        val coreWalletService = mock(WalletService::class.java)

        `when`(guestRepo.findFirstByUserIdOrderByUpdatedAtDesc("usr_guest")).thenReturn(
            Mono.just(
                GuestSessionDocument(
                    userId = "usr_guest",
                    sessionToken = "tok_g",
                    displayName = "Guest",
                    createdAt = fixedClock.instant(),
                    updatedAt = fixedClock.instant(),
                    expiresAt = fixedClock.instant().plusSeconds(3600),
                ),
            ),
        )
        `when`(bindingService.findBindingByUserId("usr_guest")).thenReturn(Mono.empty())

        val svc = Ludo30xWalletService(
            mongoTemplate = mongo,
            walletAccountRepository = walAccRepo,
            walletTransactionRepository = walTxnRepo,
            walletEntryRepository = walEntRepo,
            guestSessionRepository = guestRepo,
            sessionBindingService = bindingService,
            walletService = coreWalletService,
            appProperties = AppProperties(),
            clock = fixedClock,
        )

        val guestPrincipal = SessionPrincipal(id = "usr_guest", sessionToken = "tok_g", displayName = "Guest")
        StepVerifier.create(svc.assertLocalCoinModeAllowed(guestPrincipal, defaultConfig))
            .verifyComplete()

        val opPrincipal = SessionPrincipal(
            id = "usr_op",
            sessionToken = "tok_op",
            displayName = "Operator Player",
            operatorId = "PARTNER1",
            operatorUserId = "op_123",
        )
        StepVerifier.create(svc.assertLocalCoinModeAllowed(opPrincipal, defaultConfig))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.LOCKED)
            }
            .verify()

        // Even if config.operatorSettlementEnabled=true without operatorGameId/Q4, stays blocked
        StepVerifier.create(svc.assertLocalCoinModeAllowed(opPrincipal, defaultConfig.copy(operatorSettlementEnabled = true)))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE)
            }
            .verify()
    }

    @Test
    fun `outbox cycle remains dormant when operator settlement is disabled or operatorGameId is missing`() {
        val walletSvc = mock(Ludo30xWalletService::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val outboxRepo = mock(Ludo30xCreditOutboxRepository::class.java)
        val configService = mock(Ludo30xConfigService::class.java)
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val txOp = mock(org.springframework.transaction.reactive.TransactionalOperator::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, fixedClock)
        @Suppress("UNCHECKED_CAST")
        val listenerProvider = mock(org.springframework.beans.factory.ObjectProvider::class.java) as org.springframework.beans.factory.ObjectProvider<Ludo30xPostSettlementListener>

        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(defaultConfig))

        val settlementService = Ludo30xSettlementService(
            multiplierEngine = multiplierEngine,
            walletService = walletSvc,
            betRepository = betRepo,
            outboxRepository = outboxRepo,
            configService = configService,
            mongoTemplate = mongo,
            transactionalOperator = txOp,
            realtimePublisher = publisher,
            postSettlementListenerProvider = listenerProvider,
            clock = fixedClock,
        )

        StepVerifier.create(settlementService.processOutboxCycle("main"))
            .expectNext(0)
            .verifyComplete()
        org.mockito.Mockito.verifyNoInteractions(outboxRepo)
    }

    @Test
    fun `Q6 round scheduler blocks RESULT and COMPLETED while PLACED bets remain and resumes post-roll crashes`() {
        val clock = Phase5MutableClock(Instant.parse("2026-12-30T11:00:00Z"))
        val props = Ludo30xProperties(enabled = true, requireRedisLock = false)
        val enabledCfg = props.toInitialConfigDocument(clock).copy(enabled = true)

        val configService = mock(Ludo30xConfigService::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val lifecycleHook = mock(Ludo30xRoundLifecycleHook::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Single-node")))
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))

        // Post-roll stalled SETTLING round with winningZone & dice ALREADY persisted
        val stalledSettlingRound = Ludo30xRoundDocument(
            id = "rnd_settling_stall",
            roundNumber = 12L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.SETTLING,
            bettingStartsAt = clock.instant().minusSeconds(60),
            bettingEndsAt = clock.instant().minusSeconds(45),
            rolledAt = clock.instant().minusSeconds(40),
            winningZone = Ludo30xZoneColor.YELLOW,
            dice1 = 4,
            dice2 = 2,
            diceSum = 6,
            updatedAt = clock.instant().minusSeconds(35),
        )
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.just(stalledSettlingRound))
        `when`(lifecycleHook.settleRound(stalledSettlingRound, enabledCfg)).thenReturn(Mono.just(stalledSettlingRound))

        // Case 1: 1 bet still PLACED -> MUST stay in SETTLING (not RESULT, not VOIDED)
        `when`(betRepo.countByRoundIdAndStatus("rnd_settling_stall", Ludo30xBetStatus.PLACED))
            .thenReturn(Mono.just(1L), Mono.just(0L))

        val scheduler = Ludo30xRoundScheduler(
            properties = props,
            configService = configService,
            roundRepository = roundRepo,
            diceService = Ludo30xDiceService(),
            boardEngine = boardEngine,
            redisLockService = Ludo30xRedisLockService(redis, props),
            realtimePublisher = publisher,
            clock = clock,
            lifecycleHook = lifecycleHook,
            betRepository = betRepo,
            mongoTemplate = null,
        )

        val stillSettling = scheduler.tickTable("main").block()!!
        assertThat(stillSettling.status).isEqualTo(Ludo30xRoundStatus.SETTLING)
        verify(lifecycleHook, never()).voidRound(
            any<Ludo30xRoundDocument>() ?: stalledSettlingRound,
            anyString(),
        )

        // Case 2: Remaining PLACED count drops to 0 -> moves to RESULT cleanly
        `when`(roundRepo.save(any(Ludo30xRoundDocument::class.java)))
            .thenAnswer { inv -> Mono.just(inv.getArgument<Ludo30xRoundDocument>(0)) }

        val resultRound = scheduler.tickTable("main").block()!!
        assertThat(resultRound.status).isEqualTo(Ludo30xRoundStatus.RESULT)

        // Case 3: Attempt RESULT -> COMPLETED when an unexpected PLACED bet exists -> MUST block COMPLETED
        val resultRoundExpiredPause = resultRound.copy(settledAt = clock.instant().minusSeconds(10))
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.just(resultRoundExpiredPause))
        `when`(betRepo.countByRoundIdAndStatus("rnd_settling_stall", Ludo30xBetStatus.PLACED))
            .thenReturn(Mono.just(1L))

        val blockedCompletion = scheduler.tickTable("main").block()!!
        assertThat(blockedCompletion.status).isEqualTo(Ludo30xRoundStatus.RESULT)
    }

    @Test
    fun `Q5 Auto Roll activation starts from strictly next round and skips current open round`() {
        val clock = Phase5MutableClock(Instant.parse("2026-12-30T11:30:00Z"))
        val enabledCfg = defaultConfig.copy(enabled = true)

        val autoRollRepo = mock(Ludo30xAutoRollRepository::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val guestRepo = mock(GuestSessionRepository::class.java)
        val configService = mock(Ludo30xConfigService::class.java)
        val walletService = mock(Ludo30xWalletService::class.java)
        val bettingService = mock(Ludo30xBettingService::class.java)
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        val currentOpenRound = Ludo30xRoundDocument(
            id = "rnd_4",
            roundNumber = 4L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.BETTING_OPEN,
            bettingStartsAt = clock.instant().minusSeconds(3),
            bettingEndsAt = clock.instant().plusSeconds(12),
        )

        val principal = SessionPrincipal(id = "usr_ar", sessionToken = "tok_ar", displayName = "Auto Player")
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))
        `when`(walletService.assertLocalCoinModeAllowed(principal, enabledCfg)).thenReturn(Mono.empty())
        `when`(walletService.getAvailableBalance("usr_ar")).thenReturn(Mono.just(50_000L))
        `when`(roundRepo.findFirstByTableIdOrderByRoundNumberDesc("main")).thenReturn(Mono.just(currentOpenRound))
        `when`(autoRollRepo.findFirstByTableIdAndUserIdAndStatus("main", "usr_ar", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Mono.empty())
        `when`(autoRollRepo.save(any(Ludo30xAutoRollDocument::class.java)))
            .thenAnswer { inv -> Mono.just(inv.getArgument<Ludo30xAutoRollDocument>(0)) }

        val service = Ludo30xAutoRollService(
            autoRollRepository = autoRollRepo,
            roundRepository = roundRepo,
            betRepository = mock(Ludo30xBetRepository::class.java),
            guestSessionRepository = guestRepo,
            configService = configService,
            configValidator = validator,
            walletService = walletService,
            bettingService = bettingService,
            mongoTemplate = mongo,
            realtimePublisher = publisher,
            clock = clock,
        )

        val plan = service.startAutoRoll(
            tableId = "main",
            principal = principal,
            request = Ludo30xStartAutoRollRequest(
                selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 100L)),
                rounds = 5,
            ),
        ).block()!!

        // Activated during Round #4 -> startFromRoundNumber MUST be 5
        assertThat(plan.startFromRoundNumber).isEqualTo(5L)
        assertThat(plan.remainingRounds).isEqualTo(5)

        // Executing for Round #4 MUST skip betting cleanly
        `when`(autoRollRepo.findByTableIdAndStatusOrderByCreatedAtAsc("main", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Flux.just(plan))

        StepVerifier.create(service.executeForOpenedRound(currentOpenRound, enabledCfg))
            .verifyComplete()
        org.mockito.Mockito.verifyNoInteractions(bettingService)
    }

    @Test
    fun `multiplier engine verifies all Model 1 outcomes 30x 2x 1_1x 1_0x 0_9x 0_5x 0_0x exact cap boundary and 1-to-4 colors`() {
        // Check exact outcomes on YELLOW stake = 1_000L:
        // Crown (YELLOW, 6, 6) -> 30.0x gross=30_000, net=29_000, LUDO30X_PAYOUT
        val crown = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.YELLOW, 1_000L)),
            Ludo30xZoneColor.YELLOW,
            6,
            6,
            defaultConfig,
        )
        assertThat(crown.totalPayoutCoins).isEqualTo(30_000L)
        assertThat(crown.netProfitCoins).isEqualTo(29_000L)
        assertThat(crown.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PAYOUT)

        // Direct winner non-crown (DIRECT_2_0X) -> 2.0x gross=2_000, net=1_000, LUDO30X_PAYOUT
        val sample2x = (1..6).flatMap { d1 ->
            (1..6).mapNotNull { d2 ->
                val eval = boardEngine.evaluateAllZones(Ludo30xZoneColor.YELLOW, d1, d2, defaultConfig.multipliersBps)
                if (eval[Ludo30xZoneColor.YELLOW]?.outcomeCode == Ludo30xOutcomeCode.DIRECT_2_0X) d1 to d2 else null
            }
        }.first()
        val win2x = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.YELLOW, 1_000L)),
            Ludo30xZoneColor.YELLOW,
            sample2x.first,
            sample2x.second,
            defaultConfig,
        )
        assertThat(win2x.totalPayoutCoins).isEqualTo(2_000L)
        assertThat(win2x.netProfitCoins).isEqualTo(1_000L)
        assertThat(win2x.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PAYOUT)

        // 1.1x (VERT_GREEN_1_1X / HORIZ_1_1X) -> 1,100 gross, +100 net, LUDO30X_PAYOUT
        val sample11x = (1..6).flatMap { d1 ->
            (1..6).flatMap { d2 ->
                boardEngine.evaluateAllZones(Ludo30xZoneColor.GREEN, d1, d2, defaultConfig.multipliersBps)
                    .entries
                    .filter { it.value.multiplierBps == 11_000 }
                    .map { Triple(it.key, d1, d2) }
            }
        }.first()
        val win11x = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(sample11x.first, 1_000L)),
            Ludo30xZoneColor.GREEN,
            sample11x.second,
            sample11x.third,
            defaultConfig,
        )
        assertThat(win11x.totalPayoutCoins).isEqualTo(1_100L)
        assertThat(win11x.netProfitCoins).isEqualTo(100L)
        assertThat(win11x.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PAYOUT)

        // Partial 0.9x & 0.5x -> LUDO30X_PARTIAL_PAYOUT with negative net profit
        val sample09x = (1..6).flatMap { d1 ->
            (1..6).flatMap { d2 ->
                boardEngine.evaluateAllZones(Ludo30xZoneColor.GREEN, d1, d2, defaultConfig.multipliersBps)
                    .entries
                    .filter { it.value.outcomeCode == Ludo30xOutcomeCode.HORIZ_0_9X }
                    .map { Triple(it.key, d1, d2) }
            }
        }.first()
        val partial09x = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(sample09x.first, 1_000L)),
            Ludo30xZoneColor.GREEN,
            sample09x.second,
            sample09x.third,
            defaultConfig,
        )
        assertThat(partial09x.totalPayoutCoins).isEqualTo(900L)
        assertThat(partial09x.netProfitCoins).isEqualTo(-100L)
        assertThat(partial09x.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PARTIAL_PAYOUT)

        val sample05x = (1..6).flatMap { d1 ->
            (1..6).flatMap { d2 ->
                boardEngine.evaluateAllZones(Ludo30xZoneColor.GREEN, d1, d2, defaultConfig.multipliersBps)
                    .entries
                    .filter { it.value.outcomeCode == Ludo30xOutcomeCode.HORIZ_0_5X }
                    .map { Triple(it.key, d1, d2) }
            }
        }.first()
        val partial05x = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(sample05x.first, 1_000L)),
            Ludo30xZoneColor.GREEN,
            sample05x.second,
            sample05x.third,
            defaultConfig,
        )
        assertThat(partial05x.totalPayoutCoins).isEqualTo(500L)
        assertThat(partial05x.netProfitCoins).isEqualTo(-500L)
        assertThat(partial05x.walletTransactionType).isEqualTo(WalletTransactionType.LUDO30X_PARTIAL_PAYOUT)

        // Blank / Miss 0.0x -> zero credit, null tx type, netProfit = -1_000
        val loss0x = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 1_000L)),
            Ludo30xZoneColor.GREEN,
            3,
            5,
            defaultConfig,
        )
        assertThat(loss0x.totalPayoutCoins).isEqualTo(0L)
        assertThat(loss0x.netProfitCoins).isEqualTo(-1_000L)
        assertThat(loss0x.walletTransactionType).isNull()

        // Exact cap boundary: single color max bet 10_000 * 30.0x = 300_000 -> capApplied = false
        val exactCap = multiplierEngine.evaluateBetSlip(
            listOf(Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 10_000L)),
            Ludo30xZoneColor.BLUE,
            6,
            6,
            defaultConfig,
        )
        assertThat(exactCap.uncappedTotalPayoutCoins).isEqualTo(300_000L)
        assertThat(exactCap.capApplied).isFalse()
        assertThat(exactCap.cappedAmountCoins).isEqualTo(0L)
        assertThat(exactCap.totalPayoutCoins).isEqualTo(300_000L)

        // Distinct remainders across all 4 colors on RED + (6,6) Crown:
        // RED=30.0x (300_000), GREEN=2.0x (10_000), BLUE=2.0x (8_000), YELLOW=OPPOSITE 0.0x (0)
        // Total stake=22_000 <= 25_000, uncapped sum=318_000 -> capped at 300_000 (-18_000)
        val fourColorCapped = multiplierEngine.evaluateBetSlip(
            listOf(
                Ludo30xBetSelection(Ludo30xZoneColor.YELLOW, 3_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.BLUE, 4_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.GREEN, 5_000L),
                Ludo30xBetSelection(Ludo30xZoneColor.RED, 10_000L),
            ),
            Ludo30xZoneColor.RED,
            6,
            6,
            defaultConfig,
        )
        assertThat(fourColorCapped.uncappedTotalPayoutCoins).isEqualTo(318_000L)
        assertThat(fourColorCapped.capApplied).isTrue()
        assertThat(fourColorCapped.cappedAmountCoins).isEqualTo(18_000L)
        assertThat(fourColorCapped.totalPayoutCoins).isEqualTo(300_000L)
        assertThat(fourColorCapped.selections.sumOf { it.allocatedPayoutCoins ?: 0L }).isEqualTo(300_000L)
        assertThat(fourColorCapped.selections.all { (it.allocatedPayoutCoins ?: -1L) >= 0L }).isTrue()
    }

    @Test
    fun `Auto Roll presets 10 20 unlimited 500 cap eager-save guard and stop conditions work safely`() {
        val clock = Phase5MutableClock(Instant.parse("2026-12-30T11:30:00Z"))
        val enabledCfg = defaultConfig.copy(enabled = true)

        val autoRollRepo = mock(Ludo30xAutoRollRepository::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val guestRepo = mock(GuestSessionRepository::class.java)
        val configService = mock(Ludo30xConfigService::class.java)
        val walletService = mock(Ludo30xWalletService::class.java)
        val bettingService = mock(Ludo30xBettingService::class.java)
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        val principal = SessionPrincipal(id = "usr_ar2", sessionToken = "tok_ar2", displayName = "Auto Two")
        val openRound = Ludo30xRoundDocument(
            id = "rnd_10",
            roundNumber = 10L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.BETTING_OPEN,
            bettingStartsAt = clock.instant().minusSeconds(2),
            bettingEndsAt = clock.instant().plusSeconds(13),
        )
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))
        `when`(walletService.assertLocalCoinModeAllowed(principal, enabledCfg)).thenReturn(Mono.empty())
        `when`(walletService.getAvailableBalance("usr_ar2")).thenReturn(Mono.just(50_000L))
        `when`(roundRepo.findFirstByTableIdOrderByRoundNumberDesc("main")).thenReturn(Mono.just(openRound))
        `when`(autoRollRepo.save(any(Ludo30xAutoRollDocument::class.java)))
            .thenAnswer { inv -> Mono.just(inv.getArgument<Ludo30xAutoRollDocument>(0)) }

        val service = Ludo30xAutoRollService(
            autoRollRepository = autoRollRepo,
            roundRepository = roundRepo,
            betRepository = mock(Ludo30xBetRepository::class.java),
            guestSessionRepository = guestRepo,
            configService = configService,
            configValidator = validator,
            walletService = walletService,
            bettingService = bettingService,
            mongoTemplate = mongo,
            realtimePublisher = publisher,
            clock = clock,
        )

        // 1. Existing ACTIVE plan conflict MUST NOT trigger eager autoRollRepo.save(...)
        val existingActive = Ludo30xAutoRollDocument(
            id = "ar_existing",
            tableId = "main",
            userId = "usr_ar2",
            selections = listOf(Ludo30xAutoRollSelection(Ludo30xZoneColor.RED, 100L)),
            requestedRounds = 10,
            remainingRounds = 10,
            startFromRoundNumber = 11L,
        )
        `when`(autoRollRepo.findFirstByTableIdAndUserIdAndStatus("main", "usr_ar2", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Mono.just(existingActive))
        StepVerifier.create(
            service.startAutoRoll(
                "main",
                principal,
                Ludo30xStartAutoRollRequest(listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)), rounds = 10),
            ),
        ).expectErrorSatisfies { err ->
            assertThat(err).isInstanceOf(DomainException::class.java)
            assertThat((err as DomainException).status).isEqualTo(HttpStatus.CONFLICT)
        }.verify()
        verify(autoRollRepo, never()).save(any<Ludo30xAutoRollDocument>() ?: existingActive)

        // 2. Presets 10, 20, and null (UNLIMITED -> cap 500)
        `when`(autoRollRepo.findFirstByTableIdAndUserIdAndStatus("main", "usr_ar2", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Mono.empty())
        val plan10 = service.startAutoRoll(
            "main",
            principal,
            Ludo30xStartAutoRollRequest(listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)), rounds = 10),
        ).block()!!
        assertThat(plan10.requestedRounds).isEqualTo(10)
        assertThat(plan10.remainingRounds).isEqualTo(10)

        val plan20 = service.startAutoRoll(
            "main",
            principal,
            Ludo30xStartAutoRollRequest(listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 100L)), rounds = 20),
        ).block()!!
        assertThat(plan20.requestedRounds).isEqualTo(20)
        assertThat(plan20.remainingRounds).isEqualTo(20)

        val planUnlimited = service.startAutoRoll(
            "main",
            principal,
            Ludo30xStartAutoRollRequest(listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.YELLOW, 100L)), rounds = null),
        ).block()!!
        assertThat(planUnlimited.requestedRounds).isNull()
        assertThat(planUnlimited.maxRoundsCap).isEqualTo(500)
        assertThat(planUnlimited.remainingRounds).isEqualTo(500)

        // 3. Disabled table mid-cycle transitions Auto Roll plan to STOPPED_TABLE_DISABLED
        val readyPlan = plan10.copy(startFromRoundNumber = 10L)
        `when`(autoRollRepo.findByTableIdAndStatusOrderByCreatedAtAsc("main", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Flux.just(readyPlan))
        `when`(
            mongo.findAndModify(
                any(org.springframework.data.mongodb.core.query.Query::class.java)
                    ?: org.springframework.data.mongodb.core.query.Query(),
                any(org.springframework.data.mongodb.core.query.Update::class.java)
                    ?: org.springframework.data.mongodb.core.query.Update(),
                any(org.springframework.data.mongodb.core.FindAndModifyOptions::class.java)
                    ?: org.springframework.data.mongodb.core.FindAndModifyOptions.options(),
                org.mockito.ArgumentMatchers.eq(Ludo30xAutoRollDocument::class.java),
            ),
        ).thenAnswer {
            Mono.just(readyPlan.copy(status = Ludo30xAutoRollStatus.STOPPED_TABLE_DISABLED))
        }

        StepVerifier.create(service.executeForOpenedRound(openRound, defaultConfig.copy(enabled = false)))
            .verifyComplete()

        // 4. Outbox remains dormant with operatorSettlementEnabled=false and even if enabled when operatorGameId=null
        val outboxRepo = mock(Ludo30xCreditOutboxRepository::class.java)
        val outboxConfigSvc = mock(Ludo30xConfigService::class.java)
        `when`(outboxConfigSvc.getActiveConfig("main"))
            .thenReturn(Mono.just(defaultConfig.copy(operatorSettlementEnabled = false, operatorGameId = null)))
        val settlementSvc = Ludo30xSettlementService(
            multiplierEngine = multiplierEngine,
            walletService = walletService,
            betRepository = mock(Ludo30xBetRepository::class.java),
            outboxRepository = outboxRepo,
            configService = outboxConfigSvc,
            mongoTemplate = mongo,
            transactionalOperator = mock(org.springframework.transaction.reactive.TransactionalOperator::class.java),
            realtimePublisher = publisher,
            postSettlementListenerProvider = mock(org.springframework.beans.factory.ObjectProvider::class.java)
                as org.springframework.beans.factory.ObjectProvider<Ludo30xPostSettlementListener>,
            clock = clock,
        )
        assertThat(settlementSvc.processOutboxCycle("main").block()).isEqualTo(0)
        org.mockito.Mockito.verifyNoInteractions(outboxRepo)
    }

    @Test
    fun `Auto Roll stop-on-crown stop-win stop-loss and Redis lock strict 503 failure work accurately`() {
        val clock = Phase5MutableClock(Instant.parse("2026-12-30T12:00:00Z"))
        val enabledCfg = defaultConfig.copy(enabled = true)
        val autoRollRepo = mock(Ludo30xAutoRollRepository::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val guestRepo = mock(GuestSessionRepository::class.java)
        val configService = mock(Ludo30xConfigService::class.java)
        val walletService = mock(Ludo30xWalletService::class.java)
        val bettingService = mock(Ludo30xBettingService::class.java)
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        val service = Ludo30xAutoRollService(
            autoRollRepository = autoRollRepo,
            roundRepository = roundRepo,
            betRepository = betRepo,
            guestSessionRepository = guestRepo,
            configService = configService,
            configValidator = validator,
            walletService = walletService,
            bettingService = bettingService,
            mongoTemplate = mongo,
            realtimePublisher = publisher,
            clock = clock,
        )

        val basePlan = Ludo30xAutoRollDocument(
            id = "ar_stop",
            userId = "u_stop",
            tableId = "main",
            selections = listOf(Ludo30xAutoRollSelection(Ludo30xZoneColor.RED, 100L)),
            requestedRounds = 5,
            remainingRounds = 4,
            startFromRoundNumber = 2L,
            stopOnCrown = true,
            stopOnWinAmountCoins = 250L,
            stopLossLimitCoins = 500L,
            cumulativeNetProfitCoins = 0L,
        )

        val crownRound = Ludo30xRoundDocument(
            id = "r_crown",
            roundNumber = 2L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.SETTLING,
            bettingStartsAt = clock.instant().minusSeconds(20),
            bettingEndsAt = clock.instant().minusSeconds(5),
            winningZone = Ludo30xZoneColor.RED,
            dice1 = 6,
            dice2 = 6,
            diceSum = 12,
            crownTriggered = true,
        )
        val crownBet = Ludo30xBetDocument(
            id = "b_crown",
            roundId = "r_crown",
            roundNumber = 2L,
            tableId = "main",
            userId = "u_stop",
            displayName = "Stopper",
            avatarId = "avatar_1",
            clientRequestId = "ar_ar_stop_rnd_2",
            isAutoRoll = true,
            autoRollPlanId = "ar_stop",
            selections = listOf(
                Ludo30xBetSelection(
                    color = Ludo30xZoneColor.RED,
                    stakeCoins = 100L,
                    outcomeCode = Ludo30xOutcomeCode.CROWN_30X,
                    allocatedPayoutCoins = 3_000L,
                    grossPayoutCoins = 3_000L,
                    netProfitCoins = 2_900L,
                ),
            ),
            totalStakeCoins = 100L,
            totalPayoutCoins = 3_000L,
            netProfitCoins = 2_900L,
            debitTransactionId = "tx_1",
            status = Ludo30xBetStatus.SETTLED,
        )

        `when`(autoRollRepo.findById("ar_stop")).thenReturn(Mono.just(basePlan))
        val capturedStatuses = mutableListOf<Ludo30xAutoRollStatus>()
        `when`(
            mongo.findAndModify(
                any(org.springframework.data.mongodb.core.query.Query::class.java)
                    ?: org.springframework.data.mongodb.core.query.Query(),
                any(org.springframework.data.mongodb.core.query.Update::class.java)
                    ?: org.springframework.data.mongodb.core.query.Update(),
                any(org.springframework.data.mongodb.core.FindAndModifyOptions::class.java)
                    ?: org.springframework.data.mongodb.core.FindAndModifyOptions.options(),
                org.mockito.ArgumentMatchers.eq(Ludo30xAutoRollDocument::class.java),
            ),
        ).thenAnswer { inv ->
            val upd = inv.getArgument<org.springframework.data.mongodb.core.query.Update>(1)
            val st = upd.updateObject.get("\$set", org.bson.Document::class.java)?.get("status") as? Ludo30xAutoRollStatus
            if (st != null) capturedStatuses.add(st)
            Mono.just(basePlan.copy(status = st ?: Ludo30xAutoRollStatus.ACTIVE))
        }

        // 1. Crown hit triggers STOPPED_WIN_LIMIT
        service.onBetSettled(crownBet, crownRound).block()
        assertThat(capturedStatuses.last()).isEqualTo(Ludo30xAutoRollStatus.STOPPED_WIN_LIMIT)

        // 2. Loss limit exceeded (-500 >= stopLossLimitCoins 500) triggers STOPPED_LOSS_LIMIT
        val lossPlan = basePlan.copy(stopOnCrown = false, stopOnWinAmountCoins = null, cumulativeNetProfitCoins = -400L)
        `when`(autoRollRepo.findById("ar_stop")).thenReturn(Mono.just(lossPlan))
        val lossBet = crownBet.copy(
            selections = listOf(
                Ludo30xBetSelection(
                    color = Ludo30xZoneColor.BLUE,
                    stakeCoins = 100L,
                    outcomeCode = Ludo30xOutcomeCode.OPPOSITE_LOSS,
                    multiplierBps = 0,
                    rawPayoutCoins = 0L,
                    allocatedPayoutCoins = 0L,
                    grossPayoutCoins = 0L,
                    netProfitCoins = -100L,
                ),
            ),
            totalPayoutCoins = 0L,
            netProfitCoins = -100L,
        )
        service.onBetSettled(lossBet, crownRound.copy(crownTriggered = false)).block()
        assertThat(capturedStatuses.last()).isEqualTo(Ludo30xAutoRollStatus.STOPPED_LOSS_LIMIT)

        // 3. Remaining rounds == 0 triggers COMPLETED
        val finishPlan = lossPlan.copy(stopLossLimitCoins = null, remainingRounds = 0)
        `when`(autoRollRepo.findById("ar_stop")).thenReturn(Mono.just(finishPlan))
        service.onBetSettled(lossBet, crownRound.copy(crownTriggered = false)).block()
        assertThat(capturedStatuses.last()).isEqualTo(Ludo30xAutoRollStatus.COMPLETED)

        // 4. Strict Redis lock failure when requireRedisLock=true MUST return 503 SERVICE_UNAVAILABLE
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Redis down")))
        val strictProps = Ludo30xProperties(enabled = true, requireRedisLock = true)
        val strictLockService = Ludo30xRedisLockService(redis, strictProps)

        StepVerifier.create(strictLockService.withBetLock("rnd_main", "u1") { Mono.just("ok") })
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE)
            }
            .verify()
        assertThat(enabledCfg.enabled).isTrue()
    }

    @Test
    fun `WriteConflict retry recovers cleanly without duplicates and retry exhaustion maps to 409 CONFLICT`() {
        val enabledCfg = defaultConfig.copy(enabled = true)
        val openRound = Ludo30xRoundDocument(
            id = "rnd_wc_test",
            roundNumber = 99L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.BETTING_OPEN,
            bettingStartsAt = fixedClock.instant().minusSeconds(2),
            bettingEndsAt = fixedClock.instant().plusSeconds(12),
        )
        val principal = SessionPrincipal(id = "usr_wc", sessionToken = "tok_wc", displayName = "WC User")
        val configService = mock(Ludo30xConfigService::class.java)
        val persistenceService = mock(Ludo30xPersistenceService::class.java)
        val walletService = mock(Ludo30xWalletService::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val txOperator = mock(TransactionalOperator::class.java)
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java))).thenReturn(Mono.error(RedisConnectionFailureException("local")))

        `when`(roundRepo.findById("rnd_wc_test")).thenReturn(Mono.just(openRound))
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))
        `when`(walletService.assertLocalCoinModeAllowed(principal, enabledCfg)).thenReturn(Mono.empty())
        `when`(walletService.ensureLocalWalletReady("usr_wc")).thenReturn(Mono.just(WalletAccountDocument(userId = "usr_wc", availableBalance = 10_000L, updatedAt = fixedClock.instant())))
        `when`(betRepo.findByRoundIdAndUserIdAndClientRequestId("rnd_wc_test", "usr_wc", "req_wc_ok")).thenReturn(Mono.empty())
        `when`(betRepo.findByRoundIdAndUserIdAndClientRequestId("rnd_wc_test", "usr_wc", "req_wc_exhaust")).thenReturn(Mono.empty())
        `when`(betRepo.findByRoundIdAndUserIdOrderByCreatedAtAsc("rnd_wc_test", "usr_wc")).thenReturn(Flux.empty())
        `when`(persistenceService.upsertParticipant(anyString(), anyString(), anyString(), anyString())).thenReturn(Mono.empty())

        val writeConflict = MongoCommandException(
            BsonDocument("ok", BsonInt32(0))
                .append("code", BsonInt32(112))
                .append("codeName", BsonString("WriteConflict"))
                .append("errorLabels", BsonArray(listOf(BsonString("TransientTransactionError")))),
            ServerAddress("127.0.0.1", 27017),
        )

        val expectedBet = Ludo30xBetDocument(
            id = "bet_wc_ok",
            roundId = "rnd_wc_test",
            roundNumber = 99L,
            tableId = "main",
            userId = "usr_wc",
            displayName = "WC User",
            avatarId = "avatar_1",
            clientRequestId = "req_wc_ok",
            selections = listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 100L)),
            totalStakeCoins = 100L,
            debitTransactionId = "tx_wc_ok",
            status = Ludo30xBetStatus.PLACED,
            createdAt = fixedClock.instant(),
        )
        val attempts = java.util.concurrent.atomic.AtomicInteger(0)
        `when`(txOperator.transactional(any<Mono<Triple<Ludo30xBetDocument, Ludo30xRoundDocument, Long>>>()))
            .thenAnswer {
                Mono.defer {
                    val n = attempts.incrementAndGet()
                    // First 2 attempts fail with WriteConflict, 3rd succeeds (attempts 4+ always fail to test exhaustion)
                    if (n <= 2 || n >= 4) {
                        Mono.error<Triple<Ludo30xBetDocument, Ludo30xRoundDocument, Long>>(writeConflict)
                    } else {
                        Mono.just(Triple(expectedBet, openRound, 9_900L))
                    }
                }
            }

        val publisher = Ludo30xRealtimePublisher(objectMapper, fixedClock)
        val service = Ludo30xBettingService(
            configService = configService,
            configValidator = validator,
            boardEngine = boardEngine,
            redisLockService = Ludo30xRedisLockService(redis, Ludo30xProperties(enabled = true, requireRedisLock = false)),
            persistenceService = persistenceService,
            walletService = walletService,
            roundRepository = roundRepo,
            betRepository = betRepo,
            mongoTemplate = mongo,
            transactionalOperator = txOperator,
            realtimePublisher = publisher,
            clock = fixedClock,
        )

        // 1. Two transient WriteConflicts recover automatically on attempt #3 -> single receipt
        val recovered = service.placeBet(
            "rnd_wc_test",
            principal,
            Ludo30xPlaceBetRequest("req_wc_ok", listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L))),
        ).block(Duration.ofSeconds(10))!!
        assertThat(recovered.betId).isEqualTo("bet_wc_ok")
        assertThat(attempts.get()).isEqualTo(3)

        // 2. 11 consecutive WriteConflicts exhaust retries -> maps cleanly to 409 CONFLICT (never 500)
        StepVerifier.create(
            service.placeBet(
                "rnd_wc_test",
                principal,
                Ludo30xPlaceBetRequest("req_wc_exhaust", listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L))),
            ),
        )
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.CONFLICT)
            }
            .verify()
        assertThat(attempts.get()).isEqualTo(14) // 3 from case 1 + (1 initial + 10 retries) from case 2
    }
}
