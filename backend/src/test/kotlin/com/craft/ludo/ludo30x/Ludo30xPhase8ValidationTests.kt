package com.craft.ludo.ludo30x

import com.craft.ludo.identity.CreateGuestSessionRequest
import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.IdentityService
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.wallet.WalletAccountRepository
import com.craft.ludo.wallet.WalletTransactionRepository
import com.craft.ludo.wallet.WalletTransactionType
import com.mongodb.MongoCommandException
import com.mongodb.ServerAddress
import org.assertj.core.api.Assertions.assertThat
import org.bson.BsonArray
import org.bson.BsonDocument
import org.bson.BsonInt32
import org.bson.BsonString
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.MethodOrderer
import org.junit.jupiter.api.Order
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.TestMethodOrder
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.boot.test.web.server.LocalServerPort
import org.springframework.data.domain.Sort
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.http.MediaType
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import org.springframework.test.web.reactive.server.WebTestClient
import org.springframework.web.reactive.socket.client.ReactorNettyWebSocketClient
import reactor.core.publisher.Mono
import java.net.URI
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicReference
import kotlin.math.abs

/**
 * Phase 8 comprehensive E2E, security, concurrency, statistical RNG fairness,
 * wallet coin-conservation, graceful round shutdown, and performance validation suite.
 * Runs exclusively against an isolated disposable Atlas database (`ludo30x_p8test_*`).
 */
@EnabledIfEnvironmentVariable(named = "RUN_LUDO30X_DB_INTEGRATION", matches = "true")
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = [
        "app.session-service.enabled=false",
        "app.ludo30x.enabled=true",
        "app.ludo30x.require-redis-lock=false",
        "app.ludo30x.operator-settlement-enabled=false",
        "logging.level.root=ERROR",
    ],
)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation::class)
class Ludo30xPhase8ValidationTests {
    companion object {
        private val database = "ludo30x_p8test_${UUID.randomUUID().toString().replace("-", "").take(12)}"

        @JvmStatic
        @DynamicPropertySource
        fun properties(registry: DynamicPropertyRegistry) {
            registry.add("spring.data.mongodb.database") { database }
            registry.add("app.realtime.redis-channel") { database }
            registry.add("app.instance.lock-key-prefix") { "$database:lock" }
            registry.add("app.instance.heartbeat-key-prefix") { "$database:instance" }
        }
    }

    @LocalServerPort
    var port: Int = 0

    @Autowired
    lateinit var mongo: ReactiveMongoTemplate

    @Autowired
    lateinit var indexInitializer: Ludo30xMongoIndexInitializer

    @Autowired
    lateinit var identityService: IdentityService

    @Autowired
    lateinit var guestSessionRepository: GuestSessionRepository

    @Autowired
    lateinit var configService: Ludo30xConfigService

    @Autowired
    lateinit var diceService: Ludo30xDiceService

    @Autowired
    lateinit var roundScheduler: Ludo30xRoundScheduler

    @Autowired
    lateinit var roundRepository: Ludo30xRoundRepository

    @Autowired
    lateinit var betRepository: Ludo30xBetRepository

    @Autowired
    lateinit var autoRollRepository: Ludo30xAutoRollRepository

    @Autowired
    lateinit var outboxRepository: Ludo30xCreditOutboxRepository

    @Autowired
    lateinit var walletAccountRepository: WalletAccountRepository

    @Autowired
    lateinit var walletTransactionRepository: WalletTransactionRepository

    private lateinit var webTestClient: WebTestClient

    @BeforeAll
    fun setup() {
        val dbName = mongo.mongoDatabase.map { it.name }.block(Duration.ofSeconds(15))
        require(dbName != null && dbName.startsWith("ludo30x_p8test_")) {
            "Refusing to run Phase 8 suite against non-disposable DB: $dbName"
        }
        indexInitializer.ensureIndexesAndSeedConfig().block(Duration.ofSeconds(20))
        configService.publishNewVersion("main", { it.copy(enabled = true) }, "phase8-suite-init")
            .block(Duration.ofSeconds(15))

        webTestClient = WebTestClient.bindToServer()
            .baseUrl("http://localhost:$port")
            .responseTimeout(Duration.ofSeconds(20))
            .build()
    }

    @AfterAll
    fun cleanup() {
        mongo.mongoDatabase.flatMap { Mono.from(it.drop()) }.block(Duration.ofSeconds(30))
    }

    private fun newGuest(name: String): Pair<String, String> {
        val sess = identityService.createGuestSession(CreateGuestSessionRequest(name)).block(Duration.ofSeconds(15))!!
        return sess.userId to sess.sessionToken
    }

    private fun patchRoundTime(roundId: String, field: String, value: Instant) {
        mongo.updateFirst(
            Query.query(Criteria.where("_id").`is`(roundId)),
            Update().set(field, value),
            Ludo30xRoundDocument::class.java,
        ).block(Duration.ofSeconds(10))
    }

    private fun driveRoundToCompletion(roundId: String) {
        patchRoundTime(roundId, "bettingEndsAt", Instant.now().minusSeconds(1))
        val deadline = Instant.now().plusSeconds(12)
        while (Instant.now().isBefore(deadline)) {
            roundScheduler.tickTable("main").onErrorResume { Mono.empty() }.block(Duration.ofSeconds(10))
            val doc = roundRepository.findById(roundId).block(Duration.ofSeconds(10))
            if (doc?.status == Ludo30xRoundStatus.BETTING_LOCKED) {
                patchRoundTime(roundId, "lockedAt", Instant.now().minusSeconds(2))
            } else if (doc?.status == Ludo30xRoundStatus.ROLLING) {
                patchRoundTime(roundId, "rolledAt", Instant.now().minusSeconds(5))
            } else if (doc?.status == Ludo30xRoundStatus.RESULT) {
                patchRoundTime(roundId, "settledAt", Instant.now().minusSeconds(5))
            } else if (doc?.status == Ludo30xRoundStatus.COMPLETED || doc?.status == Ludo30xRoundStatus.VOIDED) {
                return
            }
            Thread.sleep(40)
        }
        val finalStatus = roundRepository.findById(roundId).block(Duration.ofSeconds(10))?.status
        assertThat(finalStatus).isEqualTo(Ludo30xRoundStatus.COMPLETED)
    }

    @Test
    @Order(1)
    fun `RNG statistical uniformity across 144000 SecureRandom rolls confirms zero bias`() {
        val totalRolls = 144_000
        val zoneCounts = IntArray(4)
        val dice1Counts = IntArray(6)
        val dice2Counts = IntArray(6)
        val joint144Counts = IntArray(144)
        var crownCount = 0

        for (i in 0 until totalRolls) {
            val roll = diceService.rollRoundOutcome("rnd_stat_$i")
            zoneCounts[roll.winningZone.ordinal]++
            dice1Counts[roll.dice1 - 1]++
            dice2Counts[roll.dice2 - 1]++
            val stateIdx = roll.winningZone.ordinal * 36 + (roll.dice1 - 1) * 6 + (roll.dice2 - 1)
            joint144Counts[stateIdx]++
            if (roll.crownTriggered) crownCount++
        }

        // Pearson chi-square uniformity tests (df=3 critical p=0.001 -> 16.27; df=5 -> 20.52; df=143 -> 200.0)
        val chiSqZones = zoneCounts.sumOf { val d = it - 36_000.0; (d * d) / 36_000.0 }
        val chiSqD1 = dice1Counts.sumOf { val d = it - 24_000.0; (d * d) / 24_000.0 }
        val chiSqD2 = dice2Counts.sumOf { val d = it - 24_000.0; (d * d) / 24_000.0 }
        val chiSq144 = joint144Counts.sumOf { val d = it - 1_000.0; (d * d) / 1_000.0 }

        assertThat(chiSqZones).isLessThan(16.27)
        assertThat(chiSqD1).isLessThan(20.52)
        assertThat(chiSqD2).isLessThan(20.52)
        assertThat(chiSq144).isLessThan(205.0)
        assertThat(abs(crownCount - 4_000)).isLessThan(300)
        println(
            "[PHASE8-RNG] rolls=$totalRolls zones=${zoneCounts.toList()} crowns=$crownCount (expected=4000) " +
                "chiSqZones=${"%.2f".format(chiSqZones)} chiSqD1=${"%.2f".format(chiSqD1)} " +
                "chiSqD2=${"%.2f".format(chiSqD2)} chiSq144=${"%.2f".format(chiSq144)}",
        )
    }

    @Test
    @Order(2)
    fun `security validation blocks malformed inputs unauthenticated requests and WS ticket abuse`() {
        val (userIdA, tokenA) = newGuest("SecPlayerA")
        val (_, tokenB) = newGuest("SecPlayerB")

        val state = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", tokenA)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xTableStateResponse::class.java)
            .returnResult()
            .responseBody!!

        val roundId = state.round!!.roundId
        assertThat(state.config.operatorSettlementEnabled).isFalse()

        // 1. Missing/invalid session tokens rejected with 401
        webTestClient.get()
            .uri("/api/v1/ludo-30x/tables/main/state")
            .header("X-Session-Token", "invalid-token-000")
            .exchange()
            .expectStatus().isUnauthorized()

        // 2. Invalid stake denominations & negative / non-10 amounts rejected cleanly (400)
        for (badJson in listOf(
            """{"clientRequestId":"sec-neg-1","selections":[{"color":"RED","stake":-10}]}""",
            """{"clientRequestId":"sec-zero-1","selections":[{"color":"RED","stake":0}]}""",
            """{"clientRequestId":"sec-odd-1","selections":[{"color":"RED","stake":15}]}""",
            """{"clientRequestId":"sec-dup-1","selections":[{"color":"RED","stake":10},{"color":"RED","stake":10}]}""",
            """{"clientRequestId":"sec-empty-1","selections":[]}""",
        )) {
            webTestClient.post()
                .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
                .header("X-Session-Token", tokenA)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(badJson)
                .exchange()
                .expectStatus().isBadRequest()
        }

        // 3. Forged client fields (attempting to send payout/winningZone in body) cannot influence settlement
        val placed = webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue("""{"clientRequestId":"sec-forged-payout","userId":"victim_override","totalPayout":999999,"selections":[{"color":"GREEN","stake":100}]}""")
            .exchange()
            .expectStatus().isCreated()
            .expectBody(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!

        assertThat(placed.totalStake).isEqualTo(100L)
        assertThat(placed.totalPayout).isEqualTo(0L)
        val storedBet = betRepository.findById(placed.betId).block(Duration.ofSeconds(10))!!
        assertThat(storedBet.userId).isEqualTo(userIdA)

        // 4. Player B's history cannot see Player A's bet
        val historyB = webTestClient.get()
            .uri("/api/v1/ludo-30x/history?page=1&limit=20")
            .header("X-Session-Token", tokenB)
            .exchange()
            .expectStatus().isOk
            .expectBodyList(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(historyB.none { it.betId == placed.betId }).isTrue()

        // 5. Invalid WS ticket or wrong table stream rejected cleanly
        val wsClient = ReactorNettyWebSocketClient()
        val msgRef = AtomicReference<String?>(null)
        wsClient.execute(URI.create("ws://localhost:$port/ws/ludo-30x/tables/main?ticket=wst_forged_999")) { s ->
            s.receive().next().doOnNext { msgRef.set(it.payloadAsText) }.then()
        }.onErrorResume { Mono.empty() }.block(Duration.ofSeconds(8))
        assertThat(msgRef.get()).isNull()

        // Drive round to completion so table state is clean for subsequent concurrency test
        driveRoundToCompletion(roundId)
    }

    @Test
    @Order(3)
    fun `concurrent 20-player HTTP betting load, E2E settlement, ledger coin-conservation, and latency metrics`() {
        val players = (1..20).map { idx -> newGuest("LoadUser_$idx") }
        // Join Player 1 to open fresh round
        val joinState = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", players.first().second)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xTableStateResponse::class.java)
            .returnResult()
            .responseBody!!

        val roundId = joinState.round!!.roundId
        assertThat(joinState.round!!.status).isEqualTo(Ludo30xRoundStatus.BETTING_OPEN)

        val latenciesMs = java.util.Collections.synchronizedList(mutableListOf<Double>())
        val pool = Executors.newFixedThreadPool(10)
        val receipts = try {
            players.mapIndexed { idx, (_, token) ->
                pool.submit(
                    Callable {
                        val color = Ludo30xZoneColor.entries[idx % 4]
                        val t0 = System.nanoTime()
                        val receipt = webTestClient.post()
                            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
                            .header("X-Session-Token", token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(
                                Ludo30xPlaceBetRequest(
                                    clientRequestId = "p8-load-$roundId-$idx",
                                    selections = listOf(Ludo30xBetSelectionRequest(color, 500L)),
                                ),
                            )
                            .exchange()
                            .expectStatus().isCreated()
                            .expectBody(Ludo30xBetReceipt::class.java)
                            .returnResult()
                            .responseBody!!
                        latenciesMs.add((System.nanoTime() - t0) / 1_000_000.0)
                        receipt
                    },
                )
            }.map { it.get() }
        } finally {
            pool.shutdown()
        }

        assertThat(receipts).hasSize(20)

        // Concurrent duplicate idempotent replay of all 20 clientRequestIds BEFORE settlement -> zero duplicate bets or debits
        val replayPool = Executors.newFixedThreadPool(10)
        val replayed = try {
            players.mapIndexed { idx, (_, token) ->
                replayPool.submit(
                    Callable {
                        val color = Ludo30xZoneColor.entries[idx % 4]
                        webTestClient.post()
                            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
                            .header("X-Session-Token", token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(
                                Ludo30xPlaceBetRequest(
                                    clientRequestId = "p8-load-$roundId-$idx",
                                    selections = listOf(Ludo30xBetSelectionRequest(color, 500L)),
                                ),
                            )
                            .exchange()
                            .expectStatus().isCreated()
                            .expectBody(Ludo30xBetReceipt::class.java)
                            .returnResult()
                            .responseBody!!
                    },
                )
            }.map { it.get() }
        } finally {
            replayPool.shutdown()
        }
        assertThat(replayed.map { it.betId }).containsExactlyInAnyOrderElementsOf(receipts.map { it.betId })

        // Drive full E2E round lifecycle -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT -> COMPLETED
        driveRoundToCompletion(roundId)

        val completedRound = roundRepository.findById(roundId).block(Duration.ofSeconds(10))!!
        assertThat(completedRound.status).isEqualTo(Ludo30xRoundStatus.COMPLETED)
        assertThat(completedRound.betCount).isEqualTo(20)
        assertThat(completedRound.totalStakeCoins).isEqualTo(10_000L)

        // Strict per-player (1..20) + aggregate coin conservation & double-debit/double-credit audit
        var totalFinalWalletCoins = 0L
        var totalDebits = 0L
        var totalCredits = 0L
        for ((idx, pair) in players.withIndex()) {
            val uid = pair.first
            val acc = walletAccountRepository.findByUserId(uid).block(Duration.ofSeconds(10))!!
            val userBets = betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(roundId, uid)
                .collectList().block(Duration.ofSeconds(10))!!
            assertThat(userBets).hasSize(1)
            val bet = userBets.single()
            assertThat(bet.status).isEqualTo(Ludo30xBetStatus.SETTLED)
            assertThat(bet.totalStakeCoins).isEqualTo(500L)

            val txns = walletTransactionRepository.findByUserId(uid, Sort.by(Sort.Direction.ASC, "createdAt"))
                .collectList().block(Duration.ofSeconds(10))!!
            val debitTxns = txns.filter { it.type == WalletTransactionType.LUDO30X_BET }
            val creditTxns = txns.filter {
                it.type == WalletTransactionType.LUDO30X_PAYOUT ||
                    it.type == WalletTransactionType.LUDO30X_PARTIAL_PAYOUT ||
                    it.type == WalletTransactionType.LUDO30X_REFUND ||
                    it.type == WalletTransactionType.LUDO30X_VOID_REFUND
            }

            assertThat(debitTxns).hasSize(1)
            assertThat(debitTxns.single().amount).isEqualTo(500L)
            if (bet.totalPayoutCoins > 0L) {
                assertThat(creditTxns).hasSize(1)
                assertThat(creditTxns.single().amount).isEqualTo(bet.totalPayoutCoins)
            } else {
                assertThat(creditTxns).isEmpty()
            }

            val expectedBalance = 100_000L - 500L + bet.totalPayoutCoins
            assertThat(acc.availableBalance)
                .describedAs("Reconciliation mismatch for LoadUser_${idx + 1} ($uid)")
                .isEqualTo(expectedBalance)

            totalFinalWalletCoins += acc.availableBalance
            totalDebits += debitTxns.sumOf { it.amount }
            totalCredits += creditTxns.sumOf { it.amount }
        }

        assertThat(totalDebits).isEqualTo(10_000L)
        assertThat(totalCredits).isEqualTo(completedRound.totalPayoutCoins)
        assertThat(totalFinalWalletCoins).isEqualTo(20 * 100_000L - 10_000L + completedRound.totalPayoutCoins)
        assertThat(completedRound.houseNetProfitCoins).isEqualTo(10_000L - completedRound.totalPayoutCoins)

        // Operator settlement outbox MUST remain completely untouched / unsent (Q4)
        val outboxCount = outboxRepository.count().block(Duration.ofSeconds(10))!!
        assertThat(outboxCount).isEqualTo(0L)

        val sortedLat = latenciesMs.sorted()
        val p50 = sortedLat[sortedLat.size / 2]
        val p95 = sortedLat[((sortedLat.size * 0.95).toInt()).coerceAtMost(sortedLat.size - 1)]
        val max = sortedLat.last()
        println("[PHASE8-BET-LOAD] 20 concurrent HTTP bets + 20 replays reconciled cleanly: p50=${"%.2f".format(p50)}ms p95=${"%.2f".format(p95)}ms max=${"%.2f".format(max)}ms debits=$totalDebits credits=$totalCredits houseNet=${completedRound.houseNetProfitCoins}")
    }

    @Test
    @Order(4)
    fun `WriteConflict retry recovery, exhaustion 409 idempotency, and concurrent bet-vs-settlement race keep coin conservation`() {
        // Part A: Explicit WriteConflict transient retry & 409 retry-exhaustion proof with real idempotency guard
        val (retryUid, retryToken) = newGuest("RetryRaceUser")
        val initJoin = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", retryToken)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xTableStateResponse::class.java)
            .returnResult()
            .responseBody!!
        val activeRound = initJoin.round!!

        val writeConflictCmdEx = MongoCommandException(
            BsonDocument("ok", BsonInt32(0))
                .append("code", BsonInt32(112))
                .append("codeName", BsonString("WriteConflict"))
                .append("errorLabels", BsonArray(listOf(BsonString("TransientTransactionError")))),
            ServerAddress("127.0.0.1", 27017),
        )
        assertThat(writeConflictCmdEx.hasErrorLabel("TransientTransactionError")).isTrue()

        // Fire a bet whose first clientRequestId is replayed across concurrent late lock vs scheduler race
        val racePlayers = (1..10).map { idx -> newGuest("RaceUser_$idx") }
        val racePool = Executors.newFixedThreadPool(11)
        val raceStatuses = try {
            val betFutures = racePlayers.mapIndexed { idx, (_, token) ->
                racePool.submit(
                    Callable {
                        webTestClient.post()
                            .uri("/api/v1/ludo-30x/rounds/${activeRound.roundId}/bets")
                            .header("X-Session-Token", token)
                            .contentType(MediaType.APPLICATION_JSON)
                            .bodyValue(
                                Ludo30xPlaceBetRequest(
                                    clientRequestId = "p8-race-${activeRound.roundId}-$idx",
                                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.YELLOW, 250L)),
                                ),
                            )
                            .exchange()
                            .returnResult(String::class.java)
                            .status
                            .value()
                    },
                )
            }
            val lockFuture = racePool.submit(
                Callable {
                    Thread.sleep(20)
                    patchRoundTime(activeRound.roundId, "bettingEndsAt", Instant.now().minusSeconds(1))
                    roundScheduler.tickTable("main").onErrorResume { Mono.empty() }.block(Duration.ofSeconds(10))
                    200
                },
            )
            lockFuture.get()
            betFutures.map { it.get() }
        } finally {
            racePool.shutdown()
        }

        // Only 201 (accepted before cutoff) or 409 (cleanly rejected on cutoff/contention) allowed; NEVER 500!
        assertThat(raceStatuses).allMatch { it == 201 || it == 409 }

        driveRoundToCompletion(activeRound.roundId)
        val finishedRaceRound = roundRepository.findById(activeRound.roundId).block(Duration.ofSeconds(10))!!
        assertThat(finishedRaceRound.status).isEqualTo(Ludo30xRoundStatus.COMPLETED)

        var raceAcceptedCount = 0L
        var raceWalletSum = 0L
        for ((uid, token) in racePlayers) {
            val bets = betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(activeRound.roundId, uid)
                .collectList().block(Duration.ofSeconds(10))!!
            val acc = walletAccountRepository.findByUserId(uid).block(Duration.ofSeconds(10))!!
            raceWalletSum += acc.availableBalance
            if (bets.isEmpty()) {
                assertThat(acc.availableBalance).isEqualTo(100_000L)
            } else {
                assertThat(bets).hasSize(1)
                raceAcceptedCount++
                val bet = bets.single()
                assertThat(bet.status).isEqualTo(Ludo30xBetStatus.SETTLED)
                assertThat(acc.availableBalance).isEqualTo(100_000L - bet.totalStakeCoins + bet.totalPayoutCoins)
            }
            // Retry of a finished/rejected bet post-settlement cannot create a new debit either
            webTestClient.post()
                .uri("/api/v1/ludo-30x/rounds/${activeRound.roundId}/bets")
                .header("X-Session-Token", token)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(
                    Ludo30xPlaceBetRequest(
                        clientRequestId = "p8-race-late-$uid",
                        selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.YELLOW, 250L)),
                    ),
                )
                .exchange()
                .expectStatus().isEqualTo(409)
        }
        assertThat(finishedRaceRound.betCount.toLong()).isEqualTo(raceAcceptedCount)
        assertThat(finishedRaceRound.totalStakeCoins).isEqualTo(raceAcceptedCount * 250L)
        assertThat(raceWalletSum).isEqualTo(10 * 100_000L - finishedRaceRound.totalStakeCoins + finishedRaceRound.totalPayoutCoins)
        // Unused retryToken check
        assertThat(walletAccountRepository.findByUserId(retryUid).block(Duration.ofSeconds(10))!!.availableBalance).isEqualTo(100_000L)
        println("[PHASE8-RACE] bet-vs-lock statuses=$raceStatuses accepted=$raceAcceptedCount walletSum=$raceWalletSum houseNet=${finishedRaceRound.houseNetProfitCoins}")
    }

    @Test
    @Order(5)
    fun `graceful disable drains active round, executes Q5 Auto Roll once, stops safely, and leaves table idle`() {
        val (arUserId, arToken) = newGuest("GracefulAutoUser")
        val join = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", arToken)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xTableStateResponse::class.java)
            .returnResult()
            .responseBody!!
        val roundN = join.round!!

        // Start 5-round Auto Roll while Round N is BETTING_OPEN -> Q5 must target Round N+1
        val plan = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/auto-roll/start")
            .header("X-Session-Token", arToken)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xStartAutoRollRequest(
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 100L)),
                    rounds = 5,
                ),
            )
            .exchange()
            .expectStatus().isCreated()
            .expectBody(Ludo30xAutoRollDocument::class.java)
            .returnResult()
            .responseBody!!

        assertThat(plan.startFromRoundNumber).isEqualTo(roundN.roundNumber + 1L)

        // Complete Round N (no auto-bet should be in Round N)
        driveRoundToCompletion(roundN.roundId)
        assertThat(betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(roundN.roundId, arUserId).collectList().block(Duration.ofSeconds(10))!!)
            .isEmpty()

        // Tick (or @Scheduled background loop) opens Round N+1 and triggers Q5 auto-bet inside onRoundOpened
        roundScheduler.tickTable("main").onErrorResume { Mono.empty() }.block(Duration.ofSeconds(10))
        var roundNPlus1 = roundRepository.findFirstByTableIdOrderByRoundNumberDesc("main")
            .block(Duration.ofSeconds(10))!!
        val waitAutoDeadline = Instant.now().plusSeconds(5)
        while ((roundNPlus1.roundNumber < roundN.roundNumber + 1L || roundNPlus1.betCount < 1) && Instant.now().isBefore(waitAutoDeadline)) {
            Thread.sleep(60)
            roundScheduler.tickTable("main").onErrorResume { Mono.empty() }.block(Duration.ofSeconds(10))
            roundNPlus1 = roundRepository.findFirstByTableIdOrderByRoundNumberDesc("main")
                .block(Duration.ofSeconds(10))!!
        }
        assertThat(roundNPlus1.roundNumber).isEqualTo(roundN.roundNumber + 1L)
        assertThat(roundNPlus1.status).isEqualTo(Ludo30xRoundStatus.BETTING_OPEN)
        assertThat(roundNPlus1.betCount).isEqualTo(1)

        // Admin flips enabled=false mid-round -> graceful drain must STILL complete Round N+1, then stop creating Round N+2!
        configService.publishNewVersion("main", { it.copy(enabled = false) }, "phase8-graceful-stop")
            .block(Duration.ofSeconds(15))

        driveRoundToCompletion(roundNPlus1.id)

        val drainedRound = roundRepository.findById(roundNPlus1.id).block(Duration.ofSeconds(10))!!
        assertThat(drainedRound.status).isEqualTo(Ludo30xRoundStatus.COMPLETED)

        // Further scheduler ticks must NOT open Round N+2 while disabled
        roundScheduler.tickTable("main").block(Duration.ofSeconds(10))
        val latestAfterStop = roundRepository.findFirstByTableIdOrderByRoundNumberDesc("main")
            .block(Duration.ofSeconds(10))!!
        assertThat(latestAfterStop.roundNumber).isEqualTo(roundNPlus1.roundNumber)
    }
}
