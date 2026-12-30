package com.craft.ludo.ludo30x

import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.session.SessionBindingService
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.shared.config.AppProperties
import com.craft.ludo.shared.support.newId
import com.craft.ludo.wallet.IdempotencyKeyDocument
import com.craft.ludo.wallet.WalletAccountDocument
import com.craft.ludo.wallet.WalletAccountRepository
import com.craft.ludo.wallet.WalletEntryDocument
import com.craft.ludo.wallet.WalletEntryRepository
import com.craft.ludo.wallet.WalletService
import com.craft.ludo.wallet.WalletTransactionDocument
import com.craft.ludo.wallet.WalletTransactionRepository
import com.craft.ludo.wallet.WalletTransactionType
import org.springframework.dao.DuplicateKeyException
import org.springframework.data.mongodb.core.FindAndModifyOptions
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.data.mongodb.core.query.Update
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Instant

/**
 * Guest / Local-Coin wallet & ledger service for LUDO 30X.
 *
 * Intentionally holds NO references to `OperationsWalletClient`, `OperatorGatewayClient`,
 * or `ProviderGameSdkClient` while external operator settlement is disabled / blocked (`Q4`).
 */
@Service
class Ludo30xWalletService(
    private val mongoTemplate: ReactiveMongoTemplate,
    private val walletAccountRepository: WalletAccountRepository,
    private val walletTransactionRepository: WalletTransactionRepository,
    private val walletEntryRepository: WalletEntryRepository,
    private val guestSessionRepository: GuestSessionRepository,
    private val sessionBindingService: SessionBindingService,
    private val walletService: WalletService,
    appProperties: AppProperties,
    private val clock: Clock,
) {
    private val walletCurrency: String = appProperties.wallet.currency

    /**
     * Enforces guest/local-coin isolation: operator-bound accounts are rejected cleanly
     * while `operatorSettlementEnabled == false` or `operatorGameId == null` (`Q4`).
     */
    fun assertLocalCoinModeAllowed(principal: SessionPrincipal, config: Ludo30xConfigDocument): Mono<Void> {
        return isOperatorBoundPrincipal(principal)
            .flatMap { operatorBound ->
                if (!operatorBound) {
                    return@flatMap Mono.empty<Void>()
                }
                if (!config.operatorSettlementEnabled) {
                    return@flatMap Mono.error(
                        DomainException(
                            HttpStatus.LOCKED,
                            "External real-money operator settlement is disabled for LUDO 30X.",
                        ),
                    )
                }
                if (config.operatorGameId == null) {
                    return@flatMap Mono.error(
                        DomainException(
                            HttpStatus.SERVICE_UNAVAILABLE,
                            "LUDO 30X operatorGameId is not configured and external ttype mapping is blocked pending provider confirmation.",
                        ),
                    )
                }
                Mono.error(
                    DomainException(
                        HttpStatus.LOCKED,
                        "External operator settlement is blocked pending provider ttype contract verification (Q4).",
                    ),
                )
            }
    }

    fun ensureLocalWalletReady(userId: String): Mono<WalletAccountDocument> =
        walletAccountRepository.findByUserId(userId)
            .switchIfEmpty(
                walletService.getOverview(userId)
                    .then(walletAccountRepository.findByUserId(userId))
                    .switchIfEmpty(
                        Mono.error(DomainException(HttpStatus.INTERNAL_SERVER_ERROR, "Could not initialize local wallet.")),
                    ),
            )

    fun getAvailableBalance(userId: String): Mono<Long> =
        ensureLocalWalletReady(userId).map { it.availableBalance }

    fun claimIdempotencyInTx(scope: String, key: String): Mono<Void> {
        val now = Instant.now(clock)
        return mongoTemplate.insert(
            IdempotencyKeyDocument(
                id = "$scope:$key",
                scope = scope,
                key = key,
                createdAt = now,
            ),
        )
            .then()
            .onErrorMap(DuplicateKeyException::class.java) {
                DomainException(HttpStatus.CONFLICT, "Duplicate idempotency key for scope $scope:$key")
            }
    }

    /**
     * Atomic conditional decrement using `upsert(false)` so insufficient balance
     * can never insert duplicate unindexed `wallet_accounts` documents.
     */
    fun debitAvailableBalanceInTx(userId: String, amountCoins: Long): Mono<WalletAccountDocument> {
        require(amountCoins > 0L) { "Debit amount must be positive." }
        val query = Query.query(
            Criteria.where("userId").`is`(userId)
                .and("availableBalance").gte(amountCoins),
        )
        val update = Update()
            .inc("availableBalance", -amountCoins)
            .set("updatedAt", Instant.now(clock))

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            WalletAccountDocument::class.java,
        )
            .switchIfEmpty(
                Mono.error(
                    DomainException(
                        HttpStatus.PAYMENT_REQUIRED,
                        "Insufficient wallet balance for $amountCoins coins bet.",
                    ),
                ),
            )
    }

    fun creditAvailableBalanceInTx(userId: String, amountCoins: Long): Mono<WalletAccountDocument> {
        require(amountCoins > 0L) { "Credit amount must be positive." }
        val query = Query.query(Criteria.where("userId").`is`(userId))
        val update = Update()
            .inc("availableBalance", amountCoins)
            .set("updatedAt", Instant.now(clock))

        return mongoTemplate.findAndModify(
            query,
            update,
            FindAndModifyOptions.options().upsert(false).returnNew(true),
            WalletAccountDocument::class.java,
        )
            .switchIfEmpty(
                Mono.error(
                    DomainException(
                        HttpStatus.CONFLICT,
                        "Wallet account missing for user $userId during settlement credit.",
                    ),
                ),
            )
    }

    fun recordLedgerInTx(
        transactionId: String,
        userId: String,
        amountCoins: Long,
        type: WalletTransactionType,
        tableId: String,
        roundId: String,
        description: String,
        idempotencyKey: String,
    ): Mono<Void> {
        require(amountCoins > 0L) { "Ledger transaction amount must be positive." }
        val now = Instant.now(clock)
        val accountSide = when (type) {
            WalletTransactionType.LUDO30X_PAYOUT,
            WalletTransactionType.LUDO30X_PARTIAL_PAYOUT,
            WalletTransactionType.LUDO30X_REFUND,
            WalletTransactionType.LUDO30X_VOID_REFUND,
            WalletTransactionType.MATCH_PAYOUT,
            WalletTransactionType.ADMIN_CREDIT,
            WalletTransactionType.HOUSE_RAKE,
            WalletTransactionType.HOUSE_WIN,
            -> "AVAILABLE_CREDIT"
            else -> "ENTRY"
        }

        val txn = WalletTransactionDocument(
            id = transactionId,
            userId = userId,
            type = type,
            amount = amountCoins,
            currency = walletCurrency,
            referenceId = tableId,
            roundId = roundId,
            description = description,
            idempotencyKey = idempotencyKey,
            createdAt = now,
        )
        val entry = WalletEntryDocument(
            id = newId("l30x_ent"),
            transactionId = txn.id,
            userId = userId,
            accountSide = accountSide,
            amount = amountCoins,
            createdAt = now,
        )

        return walletTransactionRepository.save(txn)
            .then(walletEntryRepository.save(entry))
            .then()
    }

    private fun isOperatorBoundPrincipal(principal: SessionPrincipal): Mono<Boolean> {
        if (!principal.operatorId.isNullOrBlank() || !principal.operatorUserId.isNullOrBlank()) {
            return Mono.just(true)
        }
        return guestSessionRepository.findFirstByUserIdOrderByUpdatedAtDesc(principal.id)
            .map { s ->
                !s.operatorId.isNullOrBlank() ||
                    !s.partnerCode.isNullOrBlank() ||
                    !s.operatorToken.isNullOrBlank()
            }
            .defaultIfEmpty(false)
            .flatMap { hasGuestOp ->
                if (hasGuestOp) {
                    Mono.just(true)
                } else {
                    sessionBindingService.findBindingByUserId(principal.id)
                        .map { binding -> !binding.operatorId.isNullOrBlank() || !binding.partnerCode.isNullOrBlank() }
                        .defaultIfEmpty(false)
                }
            }
    }
}
