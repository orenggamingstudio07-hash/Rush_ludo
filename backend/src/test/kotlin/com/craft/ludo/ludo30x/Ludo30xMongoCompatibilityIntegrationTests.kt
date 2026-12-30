package com.craft.ludo.ludo30x

import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.dao.DuplicateKeyException
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import reactor.core.publisher.Mono
import java.time.Duration
import java.time.Instant
import java.util.UUID

/**
 * Opt-in MongoDB compatibility & index verification test using a disposable randomly named database
 * so Rush Ludo's live `RushLudo` database is never touched.
 */
@EnabledIfEnvironmentVariable(named = "RUN_LUDO30X_DB_INTEGRATION", matches = "true")
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = [
        "app.session-service.enabled=false",
        "logging.level.root=ERROR",
    ],
)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class Ludo30xMongoCompatibilityIntegrationTests {
    companion object {
        private val database = "ludo30x_p3test_${UUID.randomUUID().toString().replace("-", "").take(12)}"

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            registry.add("spring.data.mongodb.database") { database }
            registry.add("app.realtime.redis-channel") { database }
            registry.add("app.instance.lock-key-prefix") { "$database:lock" }
            registry.add("app.instance.heartbeat-key-prefix") { "$database:instance" }
        }
    }

    @Autowired
    lateinit var mongo: ReactiveMongoTemplate

    @Autowired
    lateinit var indexInitializer: Ludo30xMongoIndexInitializer

    @Autowired
    lateinit var persistenceService: Ludo30xPersistenceService

    @Autowired
    lateinit var roundRepository: Ludo30xRoundRepository

    @Autowired
    lateinit var betRepository: Ludo30xBetRepository

    @Autowired
    lateinit var autoRollRepository: Ludo30xAutoRollRepository

    @Autowired
    lateinit var outboxRepository: Ludo30xCreditOutboxRepository

    @BeforeAll
    fun guardDisposableDb() {
        val dbName = mongo.mongoDatabase.map { it.name }.block(Duration.ofSeconds(15))
        require(dbName != null && dbName.startsWith("ludo30x_p3test_")) {
            "Refusing to run integration test against non-disposable database: $dbName"
        }
    }

    @AfterAll
    fun cleanup() {
        mongo.mongoDatabase.flatMap { Mono.from(it.drop()) }.block(Duration.ofSeconds(30))
    }

    @Test
    fun `all LUDO 30X indexes are installed idempotently and enforce uniqueness constraints on MongoDB`() {
        // Run bootstrap twice explicitly (on top of ApplicationRunner startup) to verify real MongoDB idempotency.
        val cfgFirst = indexInitializer.ensureIndexesAndSeedConfig().block(Duration.ofSeconds(20))!!
        val cfg = indexInitializer.ensureIndexesAndSeedConfig().block(Duration.ofSeconds(20))!!
        assertThat(cfg.id).isEqualTo(cfgFirst.id)
        assertThat(cfg.version).isEqualTo(1)
        assertThat(cfg.gameCode).isEqualTo("LUDO30X")
        assertThat(cfg.operatorGameId).isNull()
        assertThat(cfg.operatorSettlementEnabled).isFalse()

        val catalogByCollection = Ludo30xIndexCatalog.definitions().groupBy { it.collection }
        assertThat(catalogByCollection.keys).hasSize(7)
        for ((collection, expectedSpecs) in catalogByCollection) {
            val actualInfos = mongo.indexOps(collection).indexInfo
                .collectList()
                .block(Duration.ofSeconds(15))!!
            val actualNames = actualInfos.map { it.name }
            assertThat(actualNames).containsAll(expectedSpecs.map { it.name })
            assertThat(actualNames).contains("_id_")
        }

        val now = Instant.now()
        val round = Ludo30xRoundDocument(
            roundNumber = 1L,
            tableId = "main",
            configVersion = cfg.version,
            bettingStartsAt = now,
            bettingEndsAt = now.plusSeconds(15),
        )
        persistenceService.saveRound(round).block(Duration.ofSeconds(15))

        // Duplicate (tableId, roundNumber) must fail
        var dupRoundFailed = false
        try {
            roundRepository.save(round.copy(id = "l30x_rnd_dup")).block(Duration.ofSeconds(15))
        } catch (_: DuplicateKeyException) {
            dupRoundFailed = true
        }
        assertThat(dupRoundFailed).isTrue()

        // Duplicate (roundId, userId, clientRequestId) bet must fail directly at repo level
        val bet = Ludo30xBetDocument(
            roundId = round.id,
            roundNumber = 1L,
            tableId = "main",
            userId = "usr_db_1",
            displayName = "DB Tester",
            avatarId = "av1",
            clientRequestId = "req_dup_check",
            selections = listOf(Ludo30xBetSelection(Ludo30xZoneColor.RED, 100L)),
            totalStakeCoins = 100L,
            debitTransactionId = "txn_db_1",
        )
        betRepository.save(bet).block(Duration.ofSeconds(15))

        var dupBetFailed = false
        try {
            betRepository.save(bet.copy(id = "l30x_bet_dup")).block(Duration.ofSeconds(15))
        } catch (_: DuplicateKeyException) {
            dupBetFailed = true
        }
        assertThat(dupBetFailed).isTrue()

        // Partial unique index on AutoRoll allows COMPLETED history while allowing only 1 ACTIVE plan per user+table
        val completedPlan = Ludo30xAutoRollDocument(
            userId = "usr_db_1",
            tableId = "main",
            selections = listOf(Ludo30xAutoRollSelection(Ludo30xZoneColor.BLUE, 50L)),
            requestedRounds = 5,
            remainingRounds = 0,
            executedRounds = 5,
            status = Ludo30xAutoRollStatus.COMPLETED,
        )
        autoRollRepository.save(completedPlan).block(Duration.ofSeconds(15))
        autoRollRepository.save(completedPlan.copy(id = "l30x_ar_hist_2")).block(Duration.ofSeconds(15))

        val activePlan = completedPlan.copy(
            id = "l30x_ar_active_1",
            remainingRounds = 5,
            executedRounds = 0,
            status = Ludo30xAutoRollStatus.ACTIVE,
        )
        autoRollRepository.save(activePlan).block(Duration.ofSeconds(15))

        var dupActiveAutoRollFailed = false
        try {
            autoRollRepository.save(activePlan.copy(id = "l30x_ar_active_2")).block(Duration.ofSeconds(15))
        } catch (_: DuplicateKeyException) {
            dupActiveAutoRollFailed = true
        }
        assertThat(dupActiveAutoRollFailed).isTrue()

        // Duplicate outbox tranId must fail
        val outbox = Ludo30xCreditOutboxDocument(
            betId = bet.id,
            roundId = round.id,
            userId = "usr_db_1",
            txType = Ludo30xOutboxTxType.LUDO30X_PAYOUT,
            amountCoins = 200L,
            tranId = "tran_dup_1",
        )
        outboxRepository.save(outbox).block(Duration.ofSeconds(15))

        var dupOutboxFailed = false
        try {
            outboxRepository.save(outbox.copy(id = "l30x_obx_dup", betId = "other_bet")).block(Duration.ofSeconds(15))
        } catch (_: DuplicateKeyException) {
            dupOutboxFailed = true
        }
        assertThat(dupOutboxFailed).isTrue()
    }
}
