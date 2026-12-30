package com.craft.ludo.ludo30x

import com.craft.ludo.identity.CreateGuestSessionRequest
import com.craft.ludo.identity.GuestSessionDocument
import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.IdentityService
import com.craft.ludo.shared.support.newId
import com.craft.ludo.wallet.WalletAccountRepository
import com.craft.ludo.wallet.WalletTransactionRepository
import com.craft.ludo.wallet.WalletTransactionType
import org.assertj.core.api.Assertions.assertThat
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
import java.util.concurrent.atomic.AtomicReference

/**
 * End-to-end real HTTP (`WebTestClient`), WebSocket ticket (`ReactorNettyWebSocketClient`),
 * and disposable MongoDB replica-set final audit verification for Phase 5 Guest/Local-Coin backend.
 */
@EnabledIfEnvironmentVariable(named = "RUN_LUDO30X_DB_INTEGRATION", matches = "true")
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
    properties = [
        "app.session-service.enabled=false",
        "app.ludo30x.enabled=false",
        "app.ludo30x.require-redis-lock=false",
        "app.ludo30x.operator-settlement-enabled=false",
        "logging.level.root=ERROR",
    ],
)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
@TestMethodOrder(MethodOrderer.OrderAnnotation::class)
class Ludo30xPhase5FinalAuditHttpTests {
    companion object {
        private val database = "ludo30x_p5audit_${UUID.randomUUID().toString().replace("-", "").take(12)}"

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
    lateinit var roundRepository: Ludo30xRoundRepository

    @Autowired
    lateinit var betRepository: Ludo30xBetRepository

    @Autowired
    lateinit var autoRollRepository: Ludo30xAutoRollRepository

    @Autowired
    lateinit var roundScheduler: Ludo30xRoundScheduler

    @Autowired
    lateinit var walletAccountRepository: WalletAccountRepository

    @Autowired
    lateinit var walletTransactionRepository: WalletTransactionRepository

    private lateinit var webTestClient: WebTestClient

    @BeforeAll
    fun setup() {
        val dbName = mongo.mongoDatabase.map { it.name }.block(Duration.ofSeconds(15))
        require(dbName != null && dbName.startsWith("ludo30x_p5audit_")) {
            "Refusing to run audit tests against non-disposable DB: $dbName"
        }
        indexInitializer.ensureIndexesAndSeedConfig().block(Duration.ofSeconds(20))
        webTestClient = WebTestClient.bindToServer()
            .baseUrl("http://localhost:$port")
            .responseTimeout(Duration.ofSeconds(15))
            .build()
    }

    @AfterAll
    fun cleanup() {
        mongo.mongoDatabase.flatMap { Mono.from(it.drop()) }.block(Duration.ofSeconds(30))
    }

    private fun createGuestHttpUser(name: String): Pair<String, String> {
        val sess = identityService.createGuestSession(CreateGuestSessionRequest(name)).block(Duration.ofSeconds(15))!!
        return sess.userId to sess.sessionToken
    }

    private fun insertRound(roundNumber: Long, endsInSeconds: Long = 30L): Ludo30xRoundDocument {
        val now = Instant.now()
        return roundRepository.save(
            Ludo30xRoundDocument(
                roundNumber = roundNumber,
                tableId = "main",
                configVersion = configService.getActiveConfig("main").block(Duration.ofSeconds(10))!!.version,
                status = Ludo30xRoundStatus.BETTING_OPEN,
                bettingStartsAt = now.minusSeconds(1),
                bettingEndsAt = now.plusSeconds(endsInSeconds),
                createdAt = now,
                updatedAt = now,
            ),
        ).block(Duration.ofSeconds(15))!!
    }

    @Test
    @Order(1)
    fun `disabled game returns 503 for join bets and auto-roll while config reports safe disabled flags`() {
        val (_, token) = createGuestHttpUser("Disabled Guard User")
        val disabledRound = insertRound(199L)

        try {
            val cfg = webTestClient.get()
                .uri("/api/v1/ludo-30x/config")
                .header("X-Session-Token", token)
                .exchange()
                .expectStatus().isOk
                .expectBody(Ludo30xConfigView::class.java)
                .returnResult()
                .responseBody!!

            assertThat(cfg.enabled).isFalse()
            assertThat(cfg.operatorSettlementEnabled).isFalse()

            webTestClient.post()
                .uri("/api/v1/ludo-30x/tables/main/join")
                .header("X-Session-Token", token)
                .exchange()
                .expectStatus().isEqualTo(503)

            webTestClient.post()
                .uri("/api/v1/ludo-30x/rounds/${disabledRound.id}/bets")
                .header("X-Session-Token", token)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(
                    Ludo30xPlaceBetRequest(
                        clientRequestId = "disabled-bet-01",
                        selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                    ),
                )
                .exchange()
                .expectStatus().isEqualTo(503)

            webTestClient.post()
                .uri("/api/v1/ludo-30x/tables/main/auto-roll/start")
                .header("X-Session-Token", token)
                .contentType(MediaType.APPLICATION_JSON)
                .bodyValue(
                    Ludo30xStartAutoRollRequest(
                        selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                        rounds = 5,
                    ),
                )
                .exchange()
                .expectStatus().isEqualTo(503)
        } finally {
            // Enable LUDO 30X in disposable DB while keeping operatorSettlementEnabled=false and operatorGameId=null
            configService.publishNewVersion(
                tableId = "main",
                mutator = { it.copy(enabled = true, operatorSettlementEnabled = false, operatorGameId = null) },
                updatedBy = "audit-test",
            ).block(Duration.ofSeconds(15))
        }
    }

    @Test
    @Order(2)
    fun `authentication matrix rejects missing invalid expired tokens and operator sessions in local-coin mode`() {
        // Missing X-Session-Token header -> 400
        webTestClient.get()
            .uri("/api/v1/ludo-30x/config")
            .exchange()
            .expectStatus().isBadRequest

        // Invalid token -> 401
        webTestClient.get()
            .uri("/api/v1/ludo-30x/config")
            .header("X-Session-Token", "non_existent_token_123")
            .exchange()
            .expectStatus().isUnauthorized

        // Expired session -> 401
        val expiredToken = newId("tok_exp")
        val now = Instant.now()
        guestSessionRepository.save(
            GuestSessionDocument(
                sessionToken = expiredToken,
                userId = newId("guest_exp"),
                displayName = "Expired Guest",
                createdAt = now.minusSeconds(3600),
                updatedAt = now.minusSeconds(3600),
                expiresAt = now.minusSeconds(60),
            ),
        ).block(Duration.ofSeconds(15))

        webTestClient.get()
            .uri("/api/v1/ludo-30x/config")
            .header("X-Session-Token", expiredToken)
            .exchange()
            .expectStatus().isUnauthorized

        // Operator-bound session attempting local bet/auto-roll while operatorSettlementEnabled=false -> 423 LOCKED
        val opToken = newId("tok_op")
        val opRound = insertRound(201L)
        guestSessionRepository.save(
            GuestSessionDocument(
                sessionToken = opToken,
                userId = newId("op_usr"),
                displayName = "Operator Player",
                operatorId = "OP_STAGE",
                operatorUserId = "ext_1001",
                operatorToken = "ext_tok_1001",
                createdAt = now,
                updatedAt = now,
                expiresAt = now.plusSeconds(3600),
            ),
        ).block(Duration.ofSeconds(15))

        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/${opRound.id}/bets")
            .header("X-Session-Token", opToken)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "op-blocked-001",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                ),
            )
            .exchange()
            .expectStatus().isEqualTo(423)

        webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/auto-roll/start")
            .header("X-Session-Token", opToken)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xStartAutoRollRequest(
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 100L)),
                    rounds = 5,
                ),
            )
            .exchange()
            .expectStatus().isEqualTo(423)
    }

    @Test
    @Order(3)
    fun `http endpoints enforce exact balance cumulative limits idempotency ownership security and leave auto-roll stop`() {
        val (userA, tokenA) = createGuestHttpUser("Player A")
        val (userB, tokenB) = createGuestHttpUser("Player B")

        // Join + State
        val joinState = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", tokenA)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xTableStateResponse::class.java)
            .returnResult()
            .responseBody!!
        assertThat(joinState.config.enabled).isTrue()
        assertThat(joinState.walletBalance).isEqualTo(100_000L)
        val roundId = joinState.round!!.roundId

        // Multiple bets on same round + cumulative 10k/color and 25k/round limits
        val reqId1 = "http-bet-1-${UUID.randomUUID().toString().take(8)}"
        val receipt1 = webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = reqId1,
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 6_000L)),
                ),
            )
            .exchange()
            .expectStatus().isCreated
            .expectBody(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(receipt1.walletBalance).isEqualTo(94_000L)

        // Repeated HTTP request (timeout retry) with same clientRequestId -> 201 identical betId, NO second debit
        val retryReceipt = webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = reqId1,
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 6_000L)),
                ),
            )
            .exchange()
            .expectStatus().isCreated
            .expectBody(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(retryReceipt.betId).isEqualTo(receipt1.betId)
        assertThat(walletAccountRepository.findByUserId(userA).block(Duration.ofSeconds(10))!!.availableBalance)
            .isEqualTo(94_000L)

        // Second bet exceeding 10k/color cumulative cap (6k + 5k = 11k > 10k) -> 400 BAD_REQUEST
        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "http-bet-2-${UUID.randomUUID().toString().take(8)}",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 5_000L)),
                ),
            )
            .exchange()
            .expectStatus().isBadRequest

        // Valid second bet bringing RED=10k, GREEN=6k, BLUE=5k (round total=21k <= 25k)
        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "http-bet-3-${UUID.randomUUID().toString().take(8)}",
                    selections = listOf(
                        Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 4_000L),
                        Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 6_000L),
                        Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 5_000L),
                    ),
                ),
            )
            .exchange()
            .expectStatus().isCreated

        // Third bet exceeding 25k round cumulative cap (21k + 5k = 26k > 25k) -> 400 BAD_REQUEST
        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "http-bet-4-${UUID.randomUUID().toString().take(8)}",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.YELLOW, 5_000L)),
                ),
            )
            .exchange()
            .expectStatus().isBadRequest

        // Security: Spoofed extra JSON fields (userId, winningZone, dice, totalPayout) cannot hijack identity or payout
        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                mapOf(
                    "userId" to userB,
                    "winningZone" to "YELLOW",
                    "dice1" to 6,
                    "dice2" to 6,
                    "totalPayout" to 999999,
                    "clientRequestId" to "spoof-ignore-001",
                    "selections" to listOf(mapOf("color" to "YELLOW", "stake" to 100L)),
                ),
            )
            .exchange()
            .expectStatus().isCreated
            .expectBody()
            .jsonPath("$.totalStake").isEqualTo(100)
            .jsonPath("$.totalPayout").isEqualTo(0)

        assertThat(walletAccountRepository.findByUserId(userB).block(Duration.ofSeconds(10))?.availableBalance ?: 100_000L)
            .isEqualTo(100_000L)

        // Cross-user isolation: Player B's GET /history must NOT include Player A's bets
        val historyB = webTestClient.get()
            .uri("/api/v1/ludo-30x/history?page=1&limit=20")
            .header("X-Session-Token", tokenB)
            .exchange()
            .expectStatus().isOk
            .expectBodyList(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(historyB).isEmpty()

        val historyA = webTestClient.get()
            .uri("/api/v1/ludo-30x/history?page=1&limit=20")
            .header("X-Session-Token", tokenA)
            .exchange()
            .expectStatus().isOk
            .expectBodyList(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(historyA).hasSize(3)

        // Player A starts Auto Roll; Player B calling /auto-roll/stop MUST NOT stop Player A's plan
        val arPlan = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/auto-roll/start")
            .header("X-Session-Token", tokenA)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xStartAutoRollRequest(
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 100L)),
                    rounds = 5,
                ),
            )
            .exchange()
            .expectStatus().isCreated
            .expectBody(Ludo30xAutoRollDocument::class.java)
            .returnResult()
            .responseBody!!
        assertThat(arPlan.status).isEqualTo(Ludo30xAutoRollStatus.ACTIVE)

        val stopByB = webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/auto-roll/stop")
            .header("X-Session-Token", tokenB)
            .exchange()
            .expectStatus().isOk
            .expectBody(Ludo30xStopAutoRollResponse::class.java)
            .returnResult()
            .responseBody!!
        assertThat(stopByB.stopped).isFalse()
        assertThat(autoRollRepository.findById(arPlan.id).block(Duration.ofSeconds(10))!!.status)
            .isEqualTo(Ludo30xAutoRollStatus.ACTIVE)

        // Player A calling /leave -> 204 and automatically stops active Auto Roll
        webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/leave")
            .header("X-Session-Token", tokenA)
            .exchange()
            .expectStatus().isNoContent
        assertThat(autoRollRepository.findById(arPlan.id).block(Duration.ofSeconds(10))!!.status)
            .isEqualTo(Ludo30xAutoRollStatus.STOPPED_USER)

        // Exact balance debit check on dedicated Player C (balance=500 -> bet=500 -> balance=0)
        val (userC, tokenC) = createGuestHttpUser("Exact Balance User")
        webTestClient.post()
            .uri("/api/v1/ludo-30x/tables/main/join")
            .header("X-Session-Token", tokenC)
            .exchange()
            .expectStatus().isOk
        val acctC = walletAccountRepository.findByUserId(userC).block(Duration.ofSeconds(10))!!
        walletAccountRepository.save(acctC.copy(availableBalance = 500L)).block(Duration.ofSeconds(10))

        val exactReceipt = webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/$roundId/bets")
            .header("X-Session-Token", tokenC)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "exact-bal-001",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 500L)),
                ),
            )
            .exchange()
            .expectStatus().isCreated
            .expectBody(Ludo30xBetReceipt::class.java)
            .returnResult()
            .responseBody!!
        assertThat(exactReceipt.walletBalance).isEqualTo(0L)

        // Betting after deadline expires -> 409 CONFLICT (use lower roundNumber so tickTable still picks active roundId)
        val closedRound = insertRound(198L, endsInSeconds = -5L)
        webTestClient.post()
            .uri("/api/v1/ludo-30x/rounds/${closedRound.id}/bets")
            .header("X-Session-Token", tokenB)
            .contentType(MediaType.APPLICATION_JSON)
            .bodyValue(
                Ludo30xPlaceBetRequest(
                    clientRequestId = "expired-deadline-001",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                ),
            )
            .exchange()
            .expectStatus().isEqualTo(409)
        roundRepository.save(closedRound.copy(status = Ludo30xRoundStatus.COMPLETED)).block(Duration.ofSeconds(10))

        // GET /tables/main/state works cleanly
        webTestClient.get()
            .uri("/api/v1/ludo-30x/tables/main/state")
            .header("X-Session-Token", tokenB)
            .exchange()
            .expectStatus().isOk
            .expectBody()
            .jsonPath("$.tableId").isEqualTo("main")
            .jsonPath("$.walletBalance").isEqualTo(100_000)

        // Also settle bets created in roundId via scheduler lifecycle and verify zero remaining PLACED
        fun patchRoundTime(targetRoundId: String, field: String, value: Instant) {
            mongo.updateFirst(
                org.springframework.data.mongodb.core.query.Query.query(
                    org.springframework.data.mongodb.core.query.Criteria.where("_id").`is`(targetRoundId),
                ),
                org.springframework.data.mongodb.core.query.Update().set(field, value),
                Ludo30xRoundDocument::class.java,
            ).block(Duration.ofSeconds(10))
        }

        fun advanceUntil(targetRoundId: String, vararg expected: Ludo30xRoundStatus) {
            val deadline = Instant.now().plusSeconds(10)
            while (Instant.now().isBefore(deadline)) {
                roundScheduler.tickTable("main").onErrorResume { Mono.empty() }.block(Duration.ofSeconds(10))
                val st = roundRepository.findById(targetRoundId).block(Duration.ofSeconds(10))?.status
                if (st in expected) return
                Thread.sleep(100)
            }
        }

        patchRoundTime(roundId, "bettingEndsAt", Instant.now().minusSeconds(1))
        advanceUntil(roundId, Ludo30xRoundStatus.BETTING_LOCKED, Ludo30xRoundStatus.ROLLING, Ludo30xRoundStatus.SETTLING, Ludo30xRoundStatus.RESULT, Ludo30xRoundStatus.COMPLETED)
        patchRoundTime(roundId, "lockedAt", Instant.now().minusSeconds(2))
        advanceUntil(roundId, Ludo30xRoundStatus.ROLLING, Ludo30xRoundStatus.SETTLING, Ludo30xRoundStatus.RESULT, Ludo30xRoundStatus.COMPLETED)
        patchRoundTime(roundId, "rolledAt", Instant.now().minusSeconds(5))
        advanceUntil(roundId, Ludo30xRoundStatus.RESULT, Ludo30xRoundStatus.COMPLETED)

        val settledCount = betRepository.countByRoundIdAndStatus(roundId, Ludo30xBetStatus.PLACED)
            .block(Duration.ofSeconds(10))!!
        assertThat(settledCount).isEqualTo(0L)
        assertThat(walletTransactionRepository.findByUserId(userA, Sort.by(Sort.Direction.DESC, "createdAt")).collectList().block(Duration.ofSeconds(10))!!)
            .anyMatch { it.type == WalletTransactionType.LUDO30X_BET }
    }

    @Test
    @Order(4)
    fun `ws-ticket endpoint issues single-use ticket and WebSocket rejects replay`() {
        val (_, tokenWs) = createGuestHttpUser("WS Ticket User")
        val ticketResp = webTestClient.post()
            .uri("/api/v1/identity/ws-ticket")
            .header("X-Session-Token", tokenWs)
            .exchange()
            .expectStatus().isOk
            .expectBody(IssueWsTicketResponse::class.java)
            .returnResult()
            .responseBody!!

        assertThat(ticketResp.ticket).startsWith("wst_")
        assertThat(ticketResp.expiresAt).isAfter(Instant.now())

        val wsClient = ReactorNettyWebSocketClient()
        val firstPayload = AtomicReference<String?>(null)
        val wsUri = URI.create("ws://localhost:$port/ws/ludo-30x/tables/main?ticket=${ticketResp.ticket}")

        wsClient.execute(wsUri) { session ->
            session.receive()
                .next()
                .doOnNext { msg -> firstPayload.set(msg.payloadAsText) }
                .then()
        }.block(Duration.ofSeconds(15))

        assertThat(firstPayload.get()).isNotNull()
        assertThat(firstPayload.get()).contains("\"round_state\"")

        // Replay of exact same ticket MUST NOT receive round_state (closes immediately)
        val replayPayload = AtomicReference<String?>(null)
        wsClient.execute(wsUri) { session ->
            session.receive()
                .next()
                .doOnNext { msg -> replayPayload.set(msg.payloadAsText) }
                .then()
        }.onErrorResume { Mono.empty() }
            .block(Duration.ofSeconds(10))

        assertThat(replayPayload.get()).isNull()
    }
}
