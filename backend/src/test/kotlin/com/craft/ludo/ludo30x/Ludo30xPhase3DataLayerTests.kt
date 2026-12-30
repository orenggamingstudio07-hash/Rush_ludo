package com.craft.ludo.ludo30x

import org.assertj.core.api.Assertions.assertThat
import org.assertj.core.api.Assertions.assertThatThrownBy
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.times
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.springframework.dao.DuplicateKeyException
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.index.IndexDefinition
import org.springframework.data.mongodb.core.index.ReactiveIndexOperations
import reactor.core.publisher.Mono
import reactor.test.StepVerifier
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class Ludo30xPhase3DataLayerTests {
    private val fixedClock: Clock = Clock.fixed(Instant.parse("2026-12-30T07:00:00Z"), ZoneOffset.UTC)
    private val properties = Ludo30xProperties()
    private val validator = Ludo30xConfigValidator()

    @Test
    fun `default properties match approved Phase 3 Model 1 configuration and do not invent operatorGameId`() {
        val cfg = properties.toInitialConfigDocument(fixedClock)

        assertThat(cfg.enabled).isFalse()
        assertThat(cfg.operatorSettlementEnabled).isFalse()
        assertThat(cfg.gameCode).isEqualTo("LUDO30X")
        assertThat(cfg.operatorGameId).isNull()
        assertThat(cfg.bettingSeconds).isEqualTo(15)
        assertThat(cfg.chipValuesCoins).containsExactly(10L, 50L, 100L, 500L, 1_000L, 5_000L)
        assertThat(cfg.minBetCoins).isEqualTo(10L)
        assertThat(cfg.maxBetPerColorCoins).isEqualTo(10_000L)
        assertThat(cfg.maxTotalBetPerRoundCoins).isEqualTo(25_000L)
        assertThat(cfg.maxPayoutPerBetCoins).isEqualTo(300_000L)
        assertThat(cfg.maxTableExposureCoins).isEqualTo(5_000_000L)
        assertThat(cfg.multipliersBps[Ludo30xOutcomeCode.CROWN_30X.name]).isEqualTo(300_000)

        assertThat(validator.validateConfig(cfg)).isEmpty()
    }

    @Test
    fun `units strictly separate coin payout amounts from multiplier basis points`() {
        // 300_000 bps == 30.0000x multiplier, NOT 300_000 coins
        val crownOnMinBet = Ludo30xUnits.computePayoutCoins(stakeCoins = 10L, multiplierBps = Ludo30xOutcomeCode.CROWN_30X.defaultMultiplierBps)
        assertThat(crownOnMinBet).isEqualTo(300L)

        // 10_000 coins * 30.0x == 300_000 coins payout cap
        val crownOnMaxColorBet = Ludo30xUnits.computePayoutCoins(
            stakeCoins = 10_000L,
            multiplierBps = Ludo30xOutcomeCode.CROWN_30X.defaultMultiplierBps,
            maxPayoutCoins = 300_000L,
        )
        assertThat(crownOnMaxColorBet).isEqualTo(300_000L)

        // Half-up rounding and cap enforcement
        assertThat(Ludo30xUnits.computePayoutCoins(stakeCoins = 10L, multiplierBps = 5_000)).isEqualTo(5L)
        assertThat(Ludo30xUnits.computePayoutCoins(stakeCoins = 10L, multiplierBps = 9_000)).isEqualTo(9L)
        assertThat(Ludo30xUnits.computePayoutCoins(stakeCoins = 15L, multiplierBps = 11_000)).isEqualTo(17L) // 16.5 -> 17
        assertThat(Ludo30xUnits.computePayoutCoins(stakeCoins = 20_000L, multiplierBps = 300_000, maxPayoutCoins = 300_000L)).isEqualTo(300_000L)
    }

    @Test
    fun `zone color geometry preserves 4-way board symmetry`() {
        assertThat(Ludo30xZoneColor.RED.verticalNeighbor()).isEqualTo(Ludo30xZoneColor.GREEN)
        assertThat(Ludo30xZoneColor.RED.horizontalNeighbor()).isEqualTo(Ludo30xZoneColor.BLUE)
        assertThat(Ludo30xZoneColor.RED.opposite()).isEqualTo(Ludo30xZoneColor.YELLOW)

        assertThat(Ludo30xZoneColor.BLUE.verticalNeighbor()).isEqualTo(Ludo30xZoneColor.YELLOW)
        assertThat(Ludo30xZoneColor.GREEN.horizontalNeighbor()).isEqualTo(Ludo30xZoneColor.YELLOW)
    }

    @Test
    fun `config validator catches invalid coin caps, chips, timers, operatorGameId, and bps mismatches`() {
        val valid = properties.toInitialConfigDocument(fixedClock)

        val invalid = valid.copy(
            operatorGameId = -1,
            minBetCoins = 0L,
            maxPayoutPerBetCoins = 200_000L, // below 10_000 * 30x (300_000) and even 25x (250_000)
            chipValuesCoins = listOf(100L, 50L, 50L),
            bettingSeconds = 3,
            multipliersBps = valid.multipliersBps + (Ludo30xOutcomeCode.CROWN_30X.name to 250_000),
        )

        val errors = validator.validateConfig(invalid)
        assertThat(errors).anyMatch { it.contains("operatorGameId") }
        assertThat(errors).anyMatch { it.contains("minBetCoins") }
        assertThat(errors).anyMatch { it.contains("maxPayoutPerBetCoins") }
        assertThat(errors).anyMatch { it.contains("chipValuesCoins") }
        assertThat(errors).anyMatch { it.contains("bettingSeconds") }
        assertThat(errors).anyMatch { it.contains("CROWN_30X") }

        assertThatThrownBy { validator.requireValidConfig(invalid) }
            .isInstanceOf(IllegalArgumentException::class.java)
    }

    @Test
    fun `bet and auto-roll validation enforces per-color, per-round, uniqueness, and preset invariants`() {
        val cfg = properties.toInitialConfigDocument(fixedClock)

        validator.validateBetSelections(
            listOf(
                Ludo30xBetSelection(color = Ludo30xZoneColor.RED, stakeCoins = 10_000L),
                Ludo30xBetSelection(color = Ludo30xZoneColor.BLUE, stakeCoins = 10_000L),
                Ludo30xBetSelection(color = Ludo30xZoneColor.GREEN, stakeCoins = 5_000L),
            ),
            cfg,
        )

        assertThatThrownBy {
            validator.validateBetSelections(
                listOf(
                    Ludo30xBetSelection(color = Ludo30xZoneColor.RED, stakeCoins = 100L),
                    Ludo30xBetSelection(color = Ludo30xZoneColor.RED, stakeCoins = 100L),
                ),
                cfg,
            )
        }.hasMessageContaining("Duplicate colors")

        assertThatThrownBy {
            validator.validateBetSelections(
                listOf(
                    Ludo30xBetSelection(color = Ludo30xZoneColor.RED, stakeCoins = 10_000L),
                    Ludo30xBetSelection(color = Ludo30xZoneColor.GREEN, stakeCoins = 10_000L),
                    Ludo30xBetSelection(color = Ludo30xZoneColor.BLUE, stakeCoins = 6_000L),
                ),
                cfg,
            )
        }.hasMessageContaining("maxTotalBetPerRoundCoins")

        val validAutoRoll = Ludo30xAutoRollDocument(
            userId = "usr_1",
            tableId = "main",
            selections = listOf(Ludo30xAutoRollSelection(Ludo30xZoneColor.YELLOW, 100L)),
            requestedRounds = 20,
            remainingRounds = 20,
        )
        validator.validateAutoRollPlan(validAutoRoll, cfg)

        assertThatThrownBy {
            validator.validateAutoRollPlan(validAutoRoll.copy(requestedRounds = 7, remainingRounds = 7), cfg)
        }.hasMessageContaining("requestedRounds")
    }

    @Test
    fun `index catalog covers all 7 isolated LUDO 30X collections without touching Rush Ludo collections`() {
        val specs = Ludo30xIndexCatalog.definitions(participantTtlSeconds = 300L)
        val collections = specs.map { it.collection }.toSet()

        assertThat(collections).containsExactlyInAnyOrder(
            "ludo30x_configs",
            "ludo30x_rounds",
            "ludo30x_bets",
            "ludo30x_auto_rolls",
            "ludo30x_table_participants",
            "ludo30x_credit_outbox",
            "admin_audit_logs",
        )
        assertThat(collections).doesNotContain("rooms", "matches", "wallet_accounts")

        assertThat(specs.filter { it.unique }.map { it.name }).containsExactlyInAnyOrder(
            "ux_ludo30x_configs_version",
            "ux_ludo30x_rounds_table_roundNumber",
            "ux_ludo30x_bets_round_user_clientReq",
            "ux_ludo30x_autoroll_active_user_table",
            "ux_ludo30x_outbox_tranId",
            "ux_ludo30x_outbox_betId",
        )

        val ttlSpec = specs.single { it.name == "ttl_ludo30x_participants_lastSeenAt" }
        assertThat(ttlSpec.ttlSeconds).isEqualTo(300L)
        assertThat(ttlSpec.index.indexOptions["expireAfterSeconds"]).isEqualTo(300L)

        val partialSpec = specs.single { it.name == "ux_ludo30x_autoroll_active_user_table" }
        assertThat(partialSpec.partialStatusFilter).isEqualTo(Ludo30xAutoRollStatus.ACTIVE.name)
        assertThat(partialSpec.index.indexOptions["partialFilterExpression"]).isNotNull()
    }

    @Test
    fun `mongo index initializer runs idempotently across all catalog specs and seeds config once`() {
        val mongo = mock(ReactiveMongoTemplate::class.java)
        val indexOps = mock(ReactiveIndexOperations::class.java)
        val persistence = mock(Ludo30xPersistenceService::class.java)
        val seededConfig = properties.toInitialConfigDocument(fixedClock)

        `when`(mongo.indexOps(anyString())).thenReturn(indexOps)
        `when`(indexOps.ensureIndex(any(IndexDefinition::class.java))).thenReturn(Mono.just("ok"))
        `when`(persistence.ensureDefaultConfigSeeded()).thenReturn(Mono.just(seededConfig))

        val initializer = Ludo30xMongoIndexInitializer(mongo, properties, persistence)

        StepVerifier.create(initializer.ensureIndexesAndSeedConfig())
            .expectNext(seededConfig)
            .verifyComplete()

        // Second run must also be safe and idempotent
        StepVerifier.create(initializer.ensureIndexesAndSeedConfig())
            .expectNext(seededConfig)
            .verifyComplete()

        verify(indexOps, times(Ludo30xIndexCatalog.definitions().size * 2))
            .ensureIndex(any(IndexDefinition::class.java))
        verify(persistence, times(2)).ensureDefaultConfigSeeded()
    }

    @Test
    fun `persistence service seeds config non-destructively and handles concurrent bet or outbox duplicates idempotently`() {
        val configRepo = mock(Ludo30xConfigRepository::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val betRepo = mock(Ludo30xBetRepository::class.java)
        val autoRollRepo = mock(Ludo30xAutoRollRepository::class.java)
        val participantRepo = mock(Ludo30xParticipantRepository::class.java)
        val outboxRepo = mock(Ludo30xCreditOutboxRepository::class.java)
        val auditRepo = mock(AdminAuditLogRepository::class.java)

        val service = Ludo30xPersistenceService(
            properties = properties,
            validator = validator,
            configRepository = configRepo,
            roundRepository = roundRepo,
            betRepository = betRepo,
            autoRollRepository = autoRollRepo,
            participantRepository = participantRepo,
            outboxRepository = outboxRepo,
            auditLogRepository = auditRepo,
            clock = fixedClock,
        )

        val existingCfg = properties.toInitialConfigDocument(fixedClock).copy(version = 3, enabled = true)
        `when`(configRepo.findFirstByTableIdOrderByVersionDesc("main")).thenReturn(Mono.just(existingCfg))

        StepVerifier.create(service.ensureDefaultConfigSeeded())
            .expectNext(existingCfg)
            .verifyComplete()
        verify(configRepo, never()).save(any())

        val bet = Ludo30xBetDocument(
            roundId = "l30x_rnd_1",
            roundNumber = 1L,
            tableId = "main",
            userId = "usr_1",
            displayName = "Player 1",
            avatarId = "av1",
            clientRequestId = "req-uuid-1",
            selections = listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 100L)),
            totalStakeCoins = 100L,
            debitTransactionId = "txn_1",
        )
        `when`(betRepo.findByRoundIdAndUserIdAndClientRequestId("l30x_rnd_1", "usr_1", "req-uuid-1"))
            .thenReturn(Mono.empty(), Mono.just(bet))
        `when`(betRepo.save(bet)).thenReturn(Mono.error(DuplicateKeyException("duplicate clientRequestId")))

        StepVerifier.create(service.saveBetIdempotent(bet))
            .expectNext(bet)
            .verifyComplete()

        val outbox = Ludo30xCreditOutboxDocument(
            betId = "l30x_bet_1",
            roundId = "l30x_rnd_1",
            userId = "usr_1",
            txType = Ludo30xOutboxTxType.LUDO30X_PAYOUT,
            amountCoins = 200L,
            tranId = "obx_tran_1",
        )
        `when`(outboxRepo.findByTranId("obx_tran_1")).thenReturn(Mono.empty(), Mono.just(outbox))
        `when`(outboxRepo.save(outbox)).thenReturn(Mono.error(DuplicateKeyException("duplicate tranId")))

        StepVerifier.create(service.enqueueOutboxIdempotent(outbox))
            .expectNext(outbox)
            .verifyComplete()
    }
}
