package com.craft.ludo.ludo30x

import com.craft.ludo.identity.CreateGuestSessionRequest
import com.craft.ludo.identity.IdentityService
import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.wallet.WalletAccountDocument
import com.craft.ludo.wallet.WalletAccountRepository
import com.craft.ludo.wallet.WalletTransactionRepository
import com.craft.ludo.wallet.WalletTransactionType
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.AfterAll
import org.junit.jupiter.api.BeforeAll
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.TestInstance
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.boot.test.context.SpringBootTest
import org.springframework.data.domain.Sort
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.http.HttpStatus
import org.springframework.test.context.DynamicPropertyRegistry
import org.springframework.test.context.DynamicPropertySource
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.Callable
import java.util.concurrent.Executors

/**
 * Opt-in disposable MongoDB Atlas replica-set integration suite covering Phase 5 Guest/Local-Coin
 * transactions, Q1 capped settlement, Q5 next-round Auto Roll, Q6 multi-worker settlement & crash recovery.
 */
@EnabledIfEnvironmentVariable(named = "RUN_LUDO30X_DB_INTEGRATION", matches = "true")
@SpringBootTest(
    webEnvironment = SpringBootTest.WebEnvironment.NONE,
    properties = [
        "app.session-service.enabled=false",
        "app.ludo30x.enabled=true",
        "app.ludo30x.require-redis-lock=false",
        "app.ludo30x.operator-settlement-enabled=false",
        "logging.level.root=ERROR",
    ],
)
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class Ludo30xPhase5IntegrationTests {
    companion object {
        private val database = "ludo30x_p5test_${UUID.randomUUID().toString().replace("-", "").take(12)}"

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
    lateinit var identityService: IdentityService

    @Autowired
    lateinit var configService: Ludo30xConfigService

    @Autowired
    lateinit var bettingService: Ludo30xBettingService

    @Autowired
    lateinit var settlementService: Ludo30xSettlementService

    @Autowired
    lateinit var walletService: Ludo30xWalletService

    @Autowired
    lateinit var autoRollService: Ludo30xAutoRollService

    @Autowired
    lateinit var roundRepository: Ludo30xRoundRepository

    @Autowired
    lateinit var betRepository: Ludo30xBetRepository

    @Autowired
    lateinit var autoRollRepository: Ludo30xAutoRollRepository

    @Autowired
    lateinit var walletAccountRepository: WalletAccountRepository

    @Autowired
    lateinit var walletTransactionRepository: WalletTransactionRepository

    @BeforeAll
    fun setup() {
        val dbName = mongo.mongoDatabase.map { it.name }.block(Duration.ofSeconds(15))
        require(dbName != null && dbName.startsWith("ludo30x_p5test_")) {
            "Refusing to run Phase 5 integration tests against non-disposable DB: $dbName"
        }
        indexInitializer.ensureIndexesAndSeedConfig().block(Duration.ofSeconds(20))
    }

    @AfterAll
    fun cleanup() {
        mongo.mongoDatabase.flatMap { Mono.from(it.drop()) }.block(Duration.ofSeconds(30))
    }

    private fun newGuestPlayer(name: String): SessionPrincipal {
        val sess = identityService.createGuestSession(CreateGuestSessionRequest(name)).block(Duration.ofSeconds(15))!!
        return SessionPrincipal(id = sess.userId, sessionToken = sess.sessionToken, displayName = sess.displayName)
    }

    private fun openTestRound(roundNumber: Long, secondsOpen: Long = 30L): Ludo30xRoundDocument {
        val now = Instant.now()
        return roundRepository.save(
            Ludo30xRoundDocument(
                roundNumber = roundNumber,
                tableId = "main",
                configVersion = 1,
                status = Ludo30xRoundStatus.BETTING_OPEN,
                bettingStartsAt = now,
                bettingEndsAt = now.plusSeconds(secondsOpen),
                createdAt = now,
                updatedAt = now,
            ),
        ).block(Duration.ofSeconds(15))!!
    }

    @Test
    fun `20 concurrent duplicate bet requests debit wallet exactly once and enforce limits atomically`() {
        val p1 = newGuestPlayer("Concurrent Bet")
        val round = openTestRound(101L)
        val reqId = "dup-req-${UUID.randomUUID()}"
        val request = Ludo30xPlaceBetRequest(
            clientRequestId = reqId,
            selections = listOf(
                Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 1_000L),
                Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 500L),
            ),
        )

        val pool = Executors.newFixedThreadPool(10)
        try {
            val futures = (1..20).map {
                pool.submit(
                    Callable {
                        bettingService.placeBet(round.id, p1, request)
                            .onErrorResume { Mono.empty() }
                            .block(Duration.ofSeconds(20))
                    },
                )
            }
            val receipts = futures.mapNotNull { it.get() }
            assertThat(receipts).isNotEmpty()
        } finally {
            pool.shutdown()
        }

        val bets = betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(round.id, p1.id)
            .collectList()
            .block(Duration.ofSeconds(15))!!
        assertThat(bets).hasSize(1)
        assertThat(bets.single().totalStakeCoins).isEqualTo(1_500L)

        val account = walletAccountRepository.findByUserId(p1.id).block(Duration.ofSeconds(15))!!
        assertThat(account.availableBalance).isEqualTo(98_500L)

        val txnCount = walletTransactionRepository.findByUserId(p1.id, Sort.by(Sort.Direction.DESC, "createdAt"))
            .filter { it.type == WalletTransactionType.LUDO30X_BET }
            .count()
            .block(Duration.ofSeconds(15))!!
        assertThat(txnCount).isEqualTo(1L)

        // Insufficient balance rolls back cleanly without inserting duplicate wallet_accounts (upsert=false)
        val pPoor = newGuestPlayer("Zero Balance")
        val poorWallet = walletService.ensureLocalWalletReady(pPoor.id).block(Duration.ofSeconds(15))!!
        walletAccountRepository.save(poorWallet.copy(availableBalance = 5L)).block(Duration.ofSeconds(15))

        var rejectedInsufficient = false
        try {
            bettingService.placeBet(
                round.id,
                pPoor,
                Ludo30xPlaceBetRequest(
                    clientRequestId = "poor-req-${UUID.randomUUID()}",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 10L)),
                ),
            ).block(Duration.ofSeconds(15))
        } catch (ex: DomainException) {
            rejectedInsufficient = (ex.status == HttpStatus.PAYMENT_REQUIRED)
        }
        assertThat(rejectedInsufficient).isTrue()
        val accountsForPoor = mongo.findAll(WalletAccountDocument::class.java)
            .filter { it.userId == pPoor.id }
            .collectList()
            .block(Duration.ofSeconds(15))!!
        assertThat(accountsForPoor).hasSize(1)
        assertThat(accountsForPoor.single().availableBalance).isEqualTo(5L)
    }

    @Test
    fun `exposure guard rolls back wallet debit inside transaction when maxTableExposureCoins would be exceeded`() {
        val round = openTestRound(102L)
        val pBig = newGuestPlayer("Exposure Test")
        val cfg = configService.getActiveConfig("main").block(Duration.ofSeconds(15))!!
        // Temporarily tighten exposure via a cloned config snapshot? No — place 17x users or set round existing totals near 5M:
        roundRepository.save(
            round.copy(colorTotalsCoins = mapOf(
                Ludo30xZoneColor.RED to 166_600L, // 166_600 * 30 = 4_998_000 coins liability (< 5,000,000)
                Ludo30xZoneColor.GREEN to 0L,
                Ludo30xZoneColor.BLUE to 0L,
                Ludo30xZoneColor.YELLOW to 0L,
            )),
        ).block(Duration.ofSeconds(15))

        // Betting 100 on RED adds 3_000 liability -> 5,001,000 > 5,000,000 -> MUST roll back wallet debit!
        var exposureRejected = false
        try {
            bettingService.placeBet(
                round.id,
                pBig,
                Ludo30xPlaceBetRequest(
                    clientRequestId = "exp-over-${UUID.randomUUID()}",
                    selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                ),
            ).block(Duration.ofSeconds(15))
        } catch (ex: DomainException) {
            exposureRejected = (ex.status == HttpStatus.CONFLICT && ex.message.contains("exposure", ignoreCase = true))
        }
        assertThat(exposureRejected).isTrue()

        val afterAcc = walletAccountRepository.findByUserId(pBig.id).block(Duration.ofSeconds(15))!!
        assertThat(afterAcc.availableBalance).isEqualTo(100_000L) // Rolled back cleanly!
        val savedRound = roundRepository.findById(round.id).block(Duration.ofSeconds(15))!!
        assertThat(savedRound.colorTotalsCoins[Ludo30xZoneColor.RED]).isEqualTo(166_600L)
    }

    @Test
    fun `Q6 multi-worker concurrent settlement credits each bet once and supports mid-round crash recovery and pre-roll void`() {
        val cfg = configService.getActiveConfig("main").block(Duration.ofSeconds(15))!!
        val round = openTestRound(103L)
        val p1 = newGuestPlayer("Settle P1")
        val p2 = newGuestPlayer("Settle P2")

        // P1 bets {10k RED, 10k GREEN, 5k BLUE} (25k total -> capped at 300k when RED+(6,6))
        val bet1 = bettingService.placeBet(
            round.id,
            p1,
            Ludo30xPlaceBetRequest(
                clientRequestId = "s1-${UUID.randomUUID()}",
                selections = listOf(
                    Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 10_000L),
                    Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 10_000L),
                    Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 5_000L),
                ),
            ),
        ).block(Duration.ofSeconds(15))!!

        // P2 bets 100 YELLOW (opposite RED -> 0.0x loss)
        bettingService.placeBet(
            round.id,
            p2,
            Ludo30xPlaceBetRequest(
                clientRequestId = "s2-${UUID.randomUUID()}",
                selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.YELLOW, 100L)),
            ),
        ).block(Duration.ofSeconds(15))!!

        // Move round to SETTLING with RED + (6,6)
        val settlingRound = roundRepository.findById(round.id).block(Duration.ofSeconds(15))!!
            .copy(
                status = Ludo30xRoundStatus.SETTLING,
                winningZone = Ludo30xZoneColor.RED,
                dice1 = 6,
                dice2 = 6,
                diceSum = 12,
                crownTriggered = true,
            )
            .let { roundRepository.save(it).block(Duration.ofSeconds(15))!! }

        // Fire 6 concurrent settlement workers on the same round simultaneously
        val workers = Executors.newFixedThreadPool(6)
        try {
            val calls = (1..6).map {
                workers.submit(
                    Callable {
                        settlementService.settleRoundBets(settlingRound, cfg).block(Duration.ofSeconds(20))
                    },
                )
            }
            calls.forEach { it.get() }
        } finally {
            workers.shutdown()
        }

        assertThat(betRepository.countByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED).block(Duration.ofSeconds(15))).isEqualTo(0L)
        val settledBet1 = betRepository.findById(bet1.betId).block(Duration.ofSeconds(15))!!
        assertThat(settledBet1.status).isEqualTo(Ludo30xBetStatus.SETTLED)
        assertThat(settledBet1.uncappedTotalPayoutCoins).isEqualTo(330_000L)
        assertThat(settledBet1.capApplied).isTrue()
        assertThat(settledBet1.cappedAmountCoins).isEqualTo(30_000L)
        assertThat(settledBet1.totalPayoutCoins).isEqualTo(300_000L)

        // Exact balance for P1 = 100_000 - 25_000 + 300_000 = 375_000 (NO double credit!)
        assertThat(walletAccountRepository.findByUserId(p1.id).block(Duration.ofSeconds(15))!!.availableBalance).isEqualTo(375_000L)
        // Exact balance for P2 = 100_000 - 100 = 99_900
        assertThat(walletAccountRepository.findByUserId(p2.id).block(Duration.ofSeconds(15))!!.availableBalance).isEqualTo(99_900L)

        // Pre-roll Void recovery test on a locked round without dice outcome
        val pVoid = newGuestPlayer("Void Test")
        val voidRound = openTestRound(104L)
        bettingService.placeBet(
            voidRound.id,
            pVoid,
            Ludo30xPlaceBetRequest("v1-${UUID.randomUUID()}", listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.GREEN, 500L))),
        ).block(Duration.ofSeconds(15))!!
        assertThat(walletAccountRepository.findByUserId(pVoid.id).block(Duration.ofSeconds(15))!!.availableBalance).isEqualTo(99_500L)

        val lockedNoDice = roundRepository.findById(voidRound.id).block(Duration.ofSeconds(15))!!
            .copy(status = Ludo30xRoundStatus.BETTING_LOCKED)
            .let { roundRepository.save(it).block(Duration.ofSeconds(15))!! }

        val remainingAfterVoid = settlementService.voidRoundBets(lockedNoDice, "Pre-roll crash test").block(Duration.ofSeconds(15))!!
        // Calling voidRoundBets a second time must remain idempotent
        val remainingSecondVoid = settlementService.voidRoundBets(lockedNoDice, "Pre-roll crash replay").block(Duration.ofSeconds(15))!!
        assertThat(remainingAfterVoid).isEqualTo(0L)
        assertThat(remainingSecondVoid).isEqualTo(0L)
        assertThat(walletAccountRepository.findByUserId(pVoid.id).block(Duration.ofSeconds(15))!!.availableBalance).isEqualTo(100_000L)

        // Post-roll partial settlement crash recovery: bet A already SETTLED, bet B still PLACED
        val pCrashA = newGuestPlayer("Crash A")
        val pCrashB = newGuestPlayer("Crash B")
        val crashRound = openTestRound(105L)
        val betA = bettingService.placeBet(
            crashRound.id,
            pCrashA,
            Ludo30xPlaceBetRequest("ca-${UUID.randomUUID()}", listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 1_000L))),
        ).block(Duration.ofSeconds(15))!!
        val betB = bettingService.placeBet(
            crashRound.id,
            pCrashB,
            Ludo30xPlaceBetRequest("cb-${UUID.randomUUID()}", listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.BLUE, 500L))),
        ).block(Duration.ofSeconds(15))!!

        val rolledCrashRound = roundRepository.findById(crashRound.id).block(Duration.ofSeconds(15))!!
            .copy(
                status = Ludo30xRoundStatus.SETTLING,
                winningZone = Ludo30xZoneColor.BLUE,
                dice1 = 6,
                dice2 = 6,
                diceSum = 12,
                crownTriggered = true,
            )
            .let { roundRepository.save(it).block(Duration.ofSeconds(15))!! }

        // Settle betA first (simulates crash before betB settled)
        settlementService.settleSingleBet(betA.betId, rolledCrashRound, Ludo30xZoneColor.BLUE, 6, 6, cfg).block(Duration.ofSeconds(15))
        assertThat(betRepository.countByRoundIdAndStatus(crashRound.id, Ludo30xBetStatus.PLACED).block(Duration.ofSeconds(15))).isEqualTo(1L)

        // Resume unfinished settlement -> settles betB without double-crediting betA
        val resumed = settlementService.settleRoundBets(rolledCrashRound, cfg).block(Duration.ofSeconds(15))!!
        assertThat(resumed.remainingPlacedCount).isEqualTo(0L)
        assertThat(walletAccountRepository.findByUserId(pCrashA.id).block(Duration.ofSeconds(15))!!.availableBalance)
            .isEqualTo(100_000L - 1_000L + 30_000L) // 129,000 exact (never 159,000)
        assertThat(walletAccountRepository.findByUserId(pCrashB.id).block(Duration.ofSeconds(15))!!.availableBalance)
            .isEqualTo(100_000L - 500L + 15_000L) // 114,500 exact
    }

    @Test
    fun `Q5 Auto Roll executes strictly from next round, decrements, and completes cleanly`() {
        val cfg = configService.getActiveConfig("main").block(Duration.ofSeconds(15))!!
        val pAuto = newGuestPlayer("Auto Roll DB")
        val rOpen = openTestRound(201L)

        val plan = autoRollService.startAutoRoll(
            tableId = "main",
            principal = pAuto,
            request = Ludo30xStartAutoRollRequest(
                selections = listOf(Ludo30xBetSelectionRequest(Ludo30xZoneColor.RED, 100L)),
                rounds = 5,
            ),
        ).block(Duration.ofSeconds(15))!!
        assertThat(plan.startFromRoundNumber).isEqualTo(202L)

        // Round 201 MUST NOT receive an auto-bet
        autoRollService.executeForOpenedRound(rOpen, cfg).block(Duration.ofSeconds(15))
        assertThat(betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(rOpen.id, pAuto.id).collectList().block(Duration.ofSeconds(15))).isEmpty()

        // Round 202 receives exactly 1 auto-bet even if executeForOpenedRound fires twice
        val rNext = openTestRound(202L)
        autoRollService.executeForOpenedRound(rNext, cfg).block(Duration.ofSeconds(15))
        autoRollService.executeForOpenedRound(rNext, cfg).block(Duration.ofSeconds(15))

        val rNextBets = betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(rNext.id, pAuto.id).collectList().block(Duration.ofSeconds(15))!!
        assertThat(rNextBets).hasSize(1)
        assertThat(rNextBets.single().isAutoRoll).isTrue()
        assertThat(walletAccountRepository.findByUserId(pAuto.id).block(Duration.ofSeconds(15))!!.availableBalance).isEqualTo(99_900L)

        val updatedPlan = autoRollRepository.findById(plan.id).block(Duration.ofSeconds(15))!!
        assertThat(updatedPlan.executedRounds).isEqualTo(1)
        assertThat(updatedPlan.remainingRounds).isEqualTo(4)
    }
}
