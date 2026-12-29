package com.craft.ludo.shared.config

import org.slf4j.LoggerFactory
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.ApplicationRunner
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.data.domain.Sort
import org.springframework.data.mongodb.ReactiveMongoDatabaseFactory
import org.springframework.data.mongodb.ReactiveMongoTransactionManager
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.index.Index
import org.springframework.stereotype.Component
import org.springframework.transaction.ReactiveTransactionManager
import org.springframework.transaction.reactive.TransactionalOperator
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Duration

@Configuration
class PersistenceConfig {
    @Bean
    fun reactiveTransactionManager(
        databaseFactory: ReactiveMongoDatabaseFactory,
    ): ReactiveTransactionManager = ReactiveMongoTransactionManager(databaseFactory)

    @Bean
    fun transactionalOperator(
        transactionManager: ReactiveTransactionManager,
    ): TransactionalOperator = TransactionalOperator.create(transactionManager)

    @Bean
    fun appClock(): Clock = Clock.systemUTC()
}

/**
 * Ensures query-critical non-unique indexes on core Rush Ludo collections
 * (`matches`, `wallet_transactions`) so admin P&L, round history, and wallet
 * ledger lookups do not degrade into full collection scans.
 */
@Component
class CoreMongoIndexInitializer(
    private val mongo: ReactiveMongoTemplate,
) : ApplicationRunner {
    private val log = LoggerFactory.getLogger(CoreMongoIndexInitializer::class.java)

    override fun run(args: ApplicationArguments) {
        val definitions = listOf(
            "matches" to Index().on("status", Sort.Direction.ASC).on("updatedAt", Sort.Direction.DESC).named("idx_matches_status_updatedAt"),
            "matches" to Index().on("roomId", Sort.Direction.ASC).named("idx_matches_roomId"),
            "wallet_transactions" to Index().on("userId", Sort.Direction.ASC).on("createdAt", Sort.Direction.DESC).named("idx_wallet_tx_userId_createdAt"),
        )

        Flux.fromIterable(definitions)
            .concatMap { (collection, index) ->
                mongo.indexOps(collection).ensureIndex(index)
            }
            .then()
            .onErrorResume { error ->
                log.warn("Could not ensure core MongoDB indexes on startup: {}", error.message)
                Mono.empty()
            }
            .block(Duration.ofSeconds(15))
    }
}
