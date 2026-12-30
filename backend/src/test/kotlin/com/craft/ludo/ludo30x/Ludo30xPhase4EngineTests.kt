package com.craft.ludo.ludo30x

import com.craft.ludo.identity.GuestSessionDocument
import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.identity.SessionPrincipalResolver
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.wallet.WalletOverviewResponse
import com.craft.ludo.wallet.WalletService
import com.fasterxml.jackson.databind.ObjectMapper
import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyCollection
import org.mockito.ArgumentMatchers.anyList
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.springframework.dao.DuplicateKeyException
import org.springframework.dao.OptimisticLockingFailureException
import org.springframework.data.redis.RedisConnectionFailureException
import org.springframework.data.redis.core.ReactiveStringRedisTemplate
import org.springframework.data.redis.core.ReactiveValueOperations
import org.springframework.data.redis.core.script.RedisScript
import org.springframework.http.HttpHeaders
import org.springframework.http.HttpStatus
import org.springframework.web.reactive.socket.CloseStatus
import org.springframework.web.reactive.socket.HandshakeInfo
import org.springframework.web.reactive.socket.WebSocketSession
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import reactor.test.StepVerifier
import java.net.URI
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.concurrent.atomic.AtomicReference

private class MutableTestClock(initial: Instant) : Clock() {
    var current: Instant = initial
    override fun getZone(): ZoneId = ZoneOffset.UTC
    override fun withZone(zone: ZoneId): Clock = this
    override fun instant(): Instant = current
    fun advanceSeconds(seconds: Long) { current = current.plusSeconds(seconds) }
    fun advanceMillis(millis: Long) { current = current.plusMillis(millis) }
}

class Ludo30xPhase4EngineTests {
    private val objectMapper: ObjectMapper = jacksonObjectMapper().findAndRegisterModules()

    @Test
    fun `board engine produces exact 95_3472 percent Model 1 RTP identically across all 4 zone colors`() {
        val engine = Ludo30xBoardEngine()

        for (betColor in Ludo30xZoneColor.entries) {
            var totalPayoutFor100Coins = 0L
            var stateCount = 0
            for (winZone in Ludo30xZoneColor.entries) {
                for (d1 in 1..6) {
                    for (d2 in 1..6) {
                        stateCount++
                        val eval = engine.evaluateColor(betColor, winZone, d1, d2)
                        totalPayoutFor100Coins += Ludo30xUnits.computePayoutCoins(100L, eval.multiplierBps)
                    }
                }
            }
            assertThat(stateCount).isEqualTo(Ludo30xUnits.MODEL_1_STATE_COUNT)
            assertThat(totalPayoutFor100Coins).isEqualTo(13_730L)
        }

        // Exact Crown hit only when betColor == winningZone and dice == (6, 6)
        val crownEval = engine.evaluateColor(Ludo30xZoneColor.RED, Ludo30xZoneColor.RED, 6, 6)
        assertThat(crownEval.outcomeCode).isEqualTo(Ludo30xOutcomeCode.CROWN_30X)
        assertThat(crownEval.multiplierBps).isEqualTo(300_000)
        assertThat(crownEval.highlightedTileId).isEqualTo("CENTER_CROWN")
        assertThat(crownEval.isCrown).isTrue()

        // Vertical neighbor Gold Star refund on sum 6 or 8
        val starEval = engine.evaluateColor(Ludo30xZoneColor.RED, Ludo30xZoneColor.GREEN, 3, 5)
        assertThat(starEval.outcomeCode).isEqualTo(Ludo30xOutcomeCode.VERT_STAR_REFUND)
        assertThat(starEval.multiplierBps).isEqualTo(10_000)
        assertThat(starEval.highlightedTileId).isEqualTo("TOP_ARM_GOLD_STAR")

        // Worst-case table liability for equal 100-coin spread = 30*100 + 2*100 + 2*100 = 3400 coins
        val maxExposure = engine.calculateMaxTableLiabilityCoins(
            Ludo30xZoneColor.entries.associateWith { 100L },
        )
        assertThat(maxExposure).isEqualTo(3_400L)
    }

    @Test
    fun `dice service uses SecureRandom with unbiased ranges and valid SHA-256 audit digest`() {
        val diceService = Ludo30xDiceService()
        val zoneCounts = mutableMapOf<Ludo30xZoneColor, Int>()

        repeat(4_000) { idx ->
            val outcome = diceService.rollRoundOutcome("rnd_$idx")
            assertThat(outcome.dice1).isBetween(1, 6)
            assertThat(outcome.dice2).isBetween(1, 6)
            assertThat(outcome.diceSum).isEqualTo(outcome.dice1 + outcome.dice2)
            assertThat(outcome.crownTriggered).isEqualTo(outcome.dice1 == 6 && outcome.dice2 == 6)
            assertThat(outcome.rngAuditHash).hasSize(64)
            zoneCounts[outcome.winningZone] = (zoneCounts[outcome.winningZone] ?: 0) + 1
        }

        // Across 4,000 draws each color must appear comfortably within statistical bounds around 1,000
        for (color in Ludo30xZoneColor.entries) {
            assertThat(zoneCounts[color] ?: 0).isBetween(800, 1_200)
        }
    }

    @Test
    fun `redis lock fails closed when requireRedisLock is true and Redis is unavailable`() {
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Redis down")))

        val failClosedService = Ludo30xRedisLockService(redis, Ludo30xProperties(requireRedisLock = true))
        var invoked = false

        StepVerifier.create(
            failClosedService.withBetLock("rnd_1", "usr_1") {
                invoked = true
                Mono.just("should-not-run")
            },
        )
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE)
            }
            .verify()
        assertThat(invoked).isFalse()

        // Explicit single-node fallback only when requireRedisLock = false
        val devFallbackService = Ludo30xRedisLockService(redis, Ludo30xProperties(requireRedisLock = false))
        StepVerifier.create(devFallbackService.withBetLock("rnd_1", "usr_1") { Mono.just("dev-ok") })
            .expectNext("dev-ok")
            .verifyComplete()
    }

    @Test
    fun `ws ticket service issues single-use tickets and rejects replay`() {
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.set(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("No local redis")))
        `when`(valueOps.getAndDelete(anyString()))
            .thenReturn(Mono.error(RedisConnectionFailureException("No local redis")))

        val clock = MutableTestClock(Instant.parse("2026-12-30T08:00:00Z"))
        val ticketService = Ludo30xWsTicketService(redis, Ludo30xProperties(requireRedisLock = false), clock)

        val issued = ticketService.issueTicket("usr_99").block()!!
        assertThat(issued.ticket).startsWith("wst_")

        StepVerifier.create(ticketService.consumeTicket(issued.ticket))
            .expectNext("usr_99")
            .verifyComplete()

        // Second consume attempt must fail (single-use)
        StepVerifier.create(ticketService.consumeTicket(issued.ticket))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.UNAUTHORIZED)
            }
            .verify()
    }

    @Test
    fun `round scheduler stays idle when disabled and drives full lifecycle when enabled`() {
        val clock = MutableTestClock(Instant.parse("2026-12-30T08:00:00Z"))
        val props = Ludo30xProperties(enabled = false, requireRedisLock = false)
        val configService = mock(Ludo30xConfigService::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val lockService = mock(Ludo30xRedisLockService::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        val disabledCfg = props.toInitialConfigDocument(clock).copy(enabled = false)
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(disabledCfg))

        val scheduler = Ludo30xRoundScheduler(
            properties = props,
            configService = configService,
            roundRepository = roundRepo,
            diceService = Ludo30xDiceService(),
            boardEngine = Ludo30xBoardEngine(),
            redisLockService = lockService,
            realtimePublisher = publisher,
            clock = clock,
        )

        StepVerifier.create(scheduler.tickTable("main")).verifyComplete()
        verify(roundRepo, never()).save(any())

        // Now enable and run complete lifecycle in-memory
        val enabledCfg = disabledCfg.copy(enabled = true)
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))

        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Local single-node")))

        val storedRounds = linkedMapOf<String, Ludo30xRoundDocument>()
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenAnswer {
                val active = storedRounds.values
                    .filter {
                        it.status in listOf(
                            Ludo30xRoundStatus.BETTING_OPEN,
                            Ludo30xRoundStatus.BETTING_LOCKED,
                            Ludo30xRoundStatus.ROLLING,
                            Ludo30xRoundStatus.SETTLING,
                            Ludo30xRoundStatus.RESULT,
                        )
                    }
                    .maxByOrNull { it.roundNumber }
                Mono.justOrEmpty(active)
            }
        `when`(roundRepo.findFirstByTableIdOrderByRoundNumberDesc("main"))
            .thenAnswer {
                Mono.justOrEmpty(storedRounds.values.maxByOrNull { it.roundNumber })
            }
        `when`(roundRepo.save(any(Ludo30xRoundDocument::class.java)))
            .thenAnswer { inv ->
                val doc = inv.getArgument<Ludo30xRoundDocument>(0)
                storedRounds[doc.id] = doc
                Mono.just(doc)
            }

        val liveScheduler = Ludo30xRoundScheduler(
            properties = props.copy(enabled = true),
            configService = configService,
            roundRepository = roundRepo,
            diceService = Ludo30xDiceService(),
            boardEngine = Ludo30xBoardEngine(),
            redisLockService = Ludo30xRedisLockService(redis, props),
            realtimePublisher = publisher,
            clock = clock,
        )

        // 1. Open round #1
        val opened = liveScheduler.tickTable("main").block()!!
        assertThat(opened.roundNumber).isEqualTo(1L)
        assertThat(opened.status).isEqualTo(Ludo30xRoundStatus.BETTING_OPEN)

        // 2. Advance 15s -> BETTING_LOCKED
        clock.advanceSeconds(15)
        val locked = liveScheduler.tickTable("main").block()!!
        assertThat(locked.status).isEqualTo(Ludo30xRoundStatus.BETTING_LOCKED)

        // 3. Advance 1s buffer -> ROLLING with CSPRNG dice + audit hash
        clock.advanceMillis(1_000)
        val rolling = liveScheduler.tickTable("main").block()!!
        assertThat(rolling.status).isEqualTo(Ludo30xRoundStatus.ROLLING)
        assertThat(rolling.winningZone).isNotNull()
        assertThat(rolling.dice1).isBetween(1, 6)
        assertThat(rolling.dice2).isBetween(1, 6)
        assertThat(rolling.rngAuditHash).hasSize(64)

        // 4. Advance 3s roll -> SETTLING -> RESULT
        clock.advanceMillis(3_000)
        val result = liveScheduler.tickTable("main").block()!!
        assertThat(result.status).isEqualTo(Ludo30xRoundStatus.RESULT)
        assertThat(result.settledAt).isNotNull()

        // 5. Advance 4s result pause -> round #1 COMPLETED and round #2 BETTING_OPEN
        clock.advanceMillis(4_000)
        val round2 = liveScheduler.tickTable("main").block()!!
        assertThat(storedRounds[opened.id]?.status).isEqualTo(Ludo30xRoundStatus.COMPLETED)
        assertThat(round2.roundNumber).isEqualTo(2L)
        assertThat(round2.status).isEqualTo(Ludo30xRoundStatus.BETTING_OPEN)
    }

    @Test
    fun `table service returns hydrated state safely when round or auto-roll is absent`() {
        val clock = MutableTestClock(Instant.parse("2026-12-30T08:00:00Z"))
        val props = Ludo30xProperties(enabled = false)
        val cfg = props.toInitialConfigDocument(clock)

        val configService = mock(Ludo30xConfigService::class.java)
        val roundScheduler = mock(Ludo30xRoundScheduler::class.java)
        val persistence = mock(Ludo30xPersistenceService::class.java)
        val participantRepo = mock(Ludo30xParticipantRepository::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val autoRollRepo = mock(Ludo30xAutoRollRepository::class.java)
        val walletService = mock(WalletService::class.java)

        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(cfg))
        `when`(roundScheduler.getCurrentOrRecentRound("main")).thenReturn(Mono.empty())
        `when`(roundScheduler.getRecentCompletedRounds("main", 20)).thenReturn(Flux.empty())
        `when`(participantRepo.findByTableIdOrderByLastSeenAtDesc("main")).thenReturn(Flux.empty())
        `when`(autoRollRepo.findFirstByTableIdAndUserIdAndStatus("main", "usr_1", Ludo30xAutoRollStatus.ACTIVE))
            .thenReturn(Mono.empty())
        `when`(walletService.getOverview("usr_1", "tok_1"))
            .thenReturn(Mono.just(WalletOverviewResponse("usr_1", "INR", 100_000L, 0L, emptyList())))

        val tableService = Ludo30xTableService(
            configService = configService,
            roundScheduler = roundScheduler,
            persistenceService = persistence,
            participantRepository = participantRepo,
            betRepository = betRepo,
            autoRollRepository = autoRollRepo,
            boardEngine = Ludo30xBoardEngine(),
            walletService = walletService,
            clock = clock,
        )

        val principal = SessionPrincipal(id = "usr_1", sessionToken = "tok_1", displayName = "Player One")
        StepVerifier.create(tableService.getTableState("main", principal))
            .assertNext { state ->
                assertThat(state.tableId).isEqualTo("main")
                assertThat(state.round).isNull()
                assertThat(state.autoRoll).isNull()
                assertThat(state.walletBalance).isEqualTo(100_000L)
                assertThat(state.config.gameCode).isEqualTo("LUDO30X")
            }
            .verifyComplete()

        // Join must fail with 503 when disabled
        StepVerifier.create(tableService.joinTable("main", principal))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE)
            }
            .verify()
    }

    @Test
    fun `redis lock uses unique per-acquisition tokens, rejects concurrent contention, and releases via Lua`() {
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        val observedTokens = mutableListOf<String>()

        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenAnswer { inv ->
                observedTokens += inv.getArgument<String>(1)
                Mono.just(observedTokens.size == 1)
            }
        val dummyScript = RedisScript.of("return 0", Long::class.java)
        `when`(
            redis.execute(
                any<RedisScript<Long>>() ?: dummyScript,
                anyList<String>(),
                anyList<Any>(),
            ),
        )
            .thenAnswer { inv ->
                val args = inv.getArgument<List<Any>>(2)
                assertThat(args.single().toString()).isEqualTo(observedTokens.first())
                Flux.just(1L)
            }

        val lockService = Ludo30xRedisLockService(redis, Ludo30xProperties(requireRedisLock = true))

        // First call acquires, runs, and releases with exact matching token
        StepVerifier.create(lockService.withBetLock("rnd_x", "usr_x") { Mono.just("acquired") })
            .expectNext("acquired")
            .verifyComplete()

        // Second call returns false from setIfAbsent -> 409 CONFLICT with a distinct token attempted
        StepVerifier.create(lockService.withBetLock("rnd_x", "usr_x") { Mono.just("blocked") })
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.CONFLICT)
            }
            .verify()

        assertThat(observedTokens).hasSize(2)
        assertThat(observedTokens[0]).isNotEqualTo(observedTokens[1])
    }

    @Test
    fun `ws ticket rejects expired tickets and WebSocket handler blocks invalid path, disabled table, and expired session`() {
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.set(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("No redis")))
        `when`(valueOps.getAndDelete(anyString()))
            .thenReturn(Mono.error(RedisConnectionFailureException("No redis")))

        val clock = MutableTestClock(Instant.parse("2026-12-30T09:00:00Z"))
        val ticketService = Ludo30xWsTicketService(redis, Ludo30xProperties(requireRedisLock = false), clock)
        val expiring = ticketService.issueTicket("usr_exp").block()!!
        clock.advanceSeconds(31)

        StepVerifier.create(ticketService.consumeTicket(expiring.ticket))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.UNAUTHORIZED)
            }
            .verify()

        val resolver = mock(SessionPrincipalResolver::class.java)
        val sessionRepo = mock(GuestSessionRepository::class.java)
        val configService = mock(Ludo30xConfigService::class.java)
        val tableService = mock(Ludo30xTableService::class.java)
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)
        val handler = Ludo30xWebSocketHandler(ticketService, resolver, sessionRepo, configService, tableService, publisher, objectMapper, clock)

        // 1. Invalid path rejected before consuming ticket
        val badPathSession = mock(WebSocketSession::class.java)
        val badHandshake = HandshakeInfo(URI("ws://localhost:8080/ws/ludo-30x/other/main?ticket=abc"), HttpHeaders.EMPTY, Mono.empty(), null)
        `when`(badPathSession.handshakeInfo).thenReturn(badHandshake)
        `when`(badPathSession.close(CloseStatus.POLICY_VIOLATION)).thenReturn(Mono.empty())
        StepVerifier.create(handler.handle(badPathSession)).verifyComplete()
        verify(badPathSession).close(CloseStatus.POLICY_VIOLATION)

        // 2. Disabled table closes session without wasting ticket
        val freshTicket = ticketService.issueTicket("usr_live").block()!!
        val disabledCfg = Ludo30xProperties(enabled = false).toInitialConfigDocument(clock)
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(disabledCfg))
        val disabledSession = mock(WebSocketSession::class.java)
        val disabledHandshake = HandshakeInfo(URI("ws://localhost:8080/ws/ludo-30x/tables/main?ticket=${freshTicket.ticket}"), HttpHeaders.EMPTY, Mono.empty(), null)
        `when`(disabledSession.handshakeInfo).thenReturn(disabledHandshake)
        `when`(disabledSession.close()).thenReturn(Mono.empty())
        StepVerifier.create(handler.handle(disabledSession)).verifyComplete()
        verify(disabledSession).close()

        // 3. Expired GuestSession rejected even with a valid unexpired ticket
        val enabledCfg = disabledCfg.copy(enabled = true)
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))
        val expiredGuest = GuestSessionDocument(
            userId = "usr_live",
            sessionToken = "tok_expired",
            displayName = "Expired",
            createdAt = clock.instant().minusSeconds(3600),
            updatedAt = clock.instant().minusSeconds(3600),
            expiresAt = clock.instant().minusSeconds(10),
        )
        `when`(sessionRepo.findFirstByUserIdOrderByUpdatedAtDesc("usr_live")).thenReturn(Mono.just(expiredGuest))
        val expiredWsSession = mock(WebSocketSession::class.java)
        val validHandshake = HandshakeInfo(URI("ws://localhost:8080/ws/ludo-30x/tables/main?ticket=${freshTicket.ticket}"), HttpHeaders.EMPTY, Mono.empty(), null)
        `when`(expiredWsSession.handshakeInfo).thenReturn(validHandshake)
        `when`(expiredWsSession.close()).thenReturn(Mono.empty())
        StepVerifier.create(handler.handle(expiredWsSession)).verifyComplete()
        verify(expiredWsSession).close()
        org.mockito.Mockito.verifyNoInteractions(tableService)
    }

    @Test
    fun `realtime publisher isolates tables and scheduler recovers from duplicate or stalled rounds`() {
        val clock = MutableTestClock(Instant.parse("2026-12-30T09:30:00Z"))
        val publisher = Ludo30xRealtimePublisher(objectMapper, clock)

        val tableB = mutableListOf<String>()
        val disposable = publisher.stream("table_b").subscribe { tableB += it }
        publisher.publish("table_a", "round_locked", mapOf("roundId" to "rnd_a"))
        disposable.dispose()
        assertThat(tableB).isEmpty()

        // Scheduler recovers cleanly when openNextRound races DuplicateKeyException and voids stalled ROLLING round
        val props = Ludo30xProperties(enabled = true, requireRedisLock = false)
        val enabledCfg = props.toInitialConfigDocument(clock).copy(enabled = true)
        val configService = mock(Ludo30xConfigService::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Local")))
        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(enabledCfg))

        val stalledRound = Ludo30xRoundDocument(
            id = "rnd_stalled",
            roundNumber = 9L,
            tableId = "main",
            configVersion = 1,
            status = Ludo30xRoundStatus.BETTING_LOCKED, // pre-roll stall (no outcome rolled) -> voids safely
            bettingStartsAt = clock.instant().minusSeconds(60),
            bettingEndsAt = clock.instant().minusSeconds(45),
            lockedAt = clock.instant().minusSeconds(40), // past 1s lock buffer + 30s recovery SLA
            createdAt = clock.instant().minusSeconds(60),
            updatedAt = clock.instant().minusSeconds(40),
        )
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.just(stalledRound))
        `when`(roundRepo.save(any(Ludo30xRoundDocument::class.java)))
            .thenAnswer { inv -> Mono.just(inv.getArgument<Ludo30xRoundDocument>(0)) }

        val scheduler = Ludo30xRoundScheduler(
            properties = props,
            configService = configService,
            roundRepository = roundRepo,
            diceService = Ludo30xDiceService(),
            boardEngine = Ludo30xBoardEngine(),
            redisLockService = Ludo30xRedisLockService(redis, props),
            realtimePublisher = publisher,
            clock = clock,
        )

        val recovered = scheduler.tickTable("main").block()!!
        assertThat(recovered.status).isEqualTo(Ludo30xRoundStatus.VOIDED)

        // OptimisticLockingFailureException on save returns current DB state safely
        val openRound = stalledRound.copy(
            id = "rnd_race",
            status = Ludo30xRoundStatus.BETTING_OPEN,
            bettingEndsAt = clock.instant().minusSeconds(1),
        )
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.just(openRound))
        `when`(roundRepo.save(any(Ludo30xRoundDocument::class.java)))
            .thenReturn(Mono.error(OptimisticLockingFailureException("Concurrent update")))

        StepVerifier.create(scheduler.tickTable("main"))
            .expectNext(openRound)
            .verifyComplete()
    }

    @Test
    fun `realtime publisher fans out public and user-private events via Redis PubSub without leaking cross-user data or self-echoing`() {
        val clock = MutableTestClock(Instant.parse("2026-12-30T12:30:00Z"))
        val publishedMessages = mutableListOf<String>()

        val redisA = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redisA.convertAndSend(anyString(), anyString())).thenAnswer { inv ->
            publishedMessages += inv.getArgument<String>(1)
            Mono.just(1L)
        }
        val redisB = mock(ReactiveStringRedisTemplate::class.java)

        val publisherA = Ludo30xRealtimePublisher(objectMapper, clock, redisA, null)
        val publisherB = Ludo30xRealtimePublisher(objectMapper, clock, redisB, null)

        val nodeAUser1 = mutableListOf<String>()
        val nodeBPublic = mutableListOf<String>()
        val nodeBUser1 = mutableListOf<String>()
        val nodeBUser2 = mutableListOf<String>()

        val dA = publisherA.streamForUser("main", "usr_1").subscribe { nodeAUser1 += it }
        val dBPub = publisherB.stream("main").subscribe { nodeBPublic += it }
        val dB1 = publisherB.streamForUser("main", "usr_1").subscribe { nodeBUser1 += it }
        val dB2 = publisherB.streamForUser("main", "usr_2").subscribe { nodeBUser2 += it }

        // 1. Public broadcast on Node A publishes over Redis channel and reaches Node B public + all table users
        publisherA.publish("main", "round_locked", mapOf("roundNumber" to 7L))
        // 2. Private user_1 event on Node A must ONLY reach user_1 on Node B, NEVER user_2 or public stream
        publisherA.publishToUser("main", "usr_1", "balance_updated", mapOf("walletBalance" to 99500L))

        assertThat(publishedMessages).hasSize(2)
        // Simulate Node B receiving Redis Pub/Sub payloads AND Node A ignoring its own self-echo
        for (raw in publishedMessages) {
            publisherA.receiveRemoteBroadcastForTest(raw)
            publisherB.receiveRemoteBroadcastForTest(raw)
        }

        dA.dispose()
        dBPub.dispose()
        dB1.dispose()
        dB2.dispose()

        // Node A saw each message exactly once (self-echo filtered out by originId)
        assertThat(nodeAUser1).hasSize(2)
        // Node B public & user_2 saw ONLY round_locked (no private balance leak)
        assertThat(nodeBPublic).hasSize(1)
        assertThat(nodeBPublic.single()).contains("\"round_locked\"")
        assertThat(nodeBUser2).hasSize(1)
        assertThat(nodeBUser2.single()).doesNotContain("99500")
        // Node B user_1 received BOTH round_locked and its private balance_updated from Node A
        assertThat(nodeBUser1).hasSize(2)
        assertThat(nodeBUser1[1]).contains("\"balance_updated\"").contains("99500")
    }
}
