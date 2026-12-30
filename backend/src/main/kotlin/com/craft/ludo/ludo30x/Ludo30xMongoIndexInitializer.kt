package com.craft.ludo.ludo30x

import org.slf4j.LoggerFactory
import org.springframework.boot.ApplicationArguments
import org.springframework.boot.ApplicationRunner
import org.springframework.data.domain.Sort
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.index.Index
import org.springframework.data.mongodb.core.index.PartialIndexFilter
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.stereotype.Component
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Duration

data class Ludo30xIndexSpec(
    val collection: String,
    val name: String,
    val unique: Boolean = false,
    val ttlSeconds: Long? = null,
    val partialStatusFilter: String? = null,
    val index: Index,
)

/**
 * Single authoritative catalog of MongoDB indexes for LUDO 30X collections and `admin_audit_logs`.
 * Defined declaratively so both runtime startup and unit tests verify identical keys, uniqueness, and TTL rules.
 */
object Ludo30xIndexCatalog {
    fun definitions(participantTtlSeconds: Long = 300L): List<Ludo30xIndexSpec> {
        require(participantTtlSeconds > 0L) { "participantTtlSeconds must be > 0." }
        return listOf(
            // ludo30x_configs
            Ludo30xIndexSpec(
                collection = "ludo30x_configs",
                name = "ux_ludo30x_configs_version",
                unique = true,
                index = Index().on("version", Sort.Direction.DESC).unique().named("ux_ludo30x_configs_version"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_configs",
                name = "idx_ludo30x_configs_table_active_version",
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("active", Sort.Direction.ASC)
                    .on("version", Sort.Direction.DESC)
                    .named("idx_ludo30x_configs_table_active_version"),
            ),
            // ludo30x_rounds
            Ludo30xIndexSpec(
                collection = "ludo30x_rounds",
                name = "ux_ludo30x_rounds_table_roundNumber",
                unique = true,
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("roundNumber", Sort.Direction.DESC)
                    .unique()
                    .named("ux_ludo30x_rounds_table_roundNumber"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_rounds",
                name = "idx_ludo30x_rounds_table_status_bettingEndsAt",
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("status", Sort.Direction.ASC)
                    .on("bettingEndsAt", Sort.Direction.ASC)
                    .named("idx_ludo30x_rounds_table_status_bettingEndsAt"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_rounds",
                name = "idx_ludo30x_rounds_table_settledAt",
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("settledAt", Sort.Direction.DESC)
                    .named("idx_ludo30x_rounds_table_settledAt"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_rounds",
                name = "idx_ludo30x_rounds_status_updatedAt",
                index = Index()
                    .on("status", Sort.Direction.ASC)
                    .on("updatedAt", Sort.Direction.DESC)
                    .named("idx_ludo30x_rounds_status_updatedAt"),
            ),
            // ludo30x_bets
            Ludo30xIndexSpec(
                collection = "ludo30x_bets",
                name = "ux_ludo30x_bets_round_user_clientReq",
                unique = true,
                index = Index()
                    .on("roundId", Sort.Direction.ASC)
                    .on("userId", Sort.Direction.ASC)
                    .on("clientRequestId", Sort.Direction.ASC)
                    .unique()
                    .named("ux_ludo30x_bets_round_user_clientReq"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_bets",
                name = "idx_ludo30x_bets_round_status",
                index = Index()
                    .on("roundId", Sort.Direction.ASC)
                    .on("status", Sort.Direction.ASC)
                    .named("idx_ludo30x_bets_round_status"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_bets",
                name = "idx_ludo30x_bets_user_createdAt",
                index = Index()
                    .on("userId", Sort.Direction.ASC)
                    .on("createdAt", Sort.Direction.DESC)
                    .named("idx_ludo30x_bets_user_createdAt"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_bets",
                name = "idx_ludo30x_bets_operator_settledAt",
                index = Index()
                    .on("operatorId", Sort.Direction.ASC)
                    .on("settledAt", Sort.Direction.DESC)
                    .named("idx_ludo30x_bets_operator_settledAt"),
            ),
            // ludo30x_auto_rolls (partial unique keeps historical finished plans while capping active plans at 1 per user+table)
            Ludo30xIndexSpec(
                collection = "ludo30x_auto_rolls",
                name = "ux_ludo30x_autoroll_active_user_table",
                unique = true,
                partialStatusFilter = Ludo30xAutoRollStatus.ACTIVE.name,
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("userId", Sort.Direction.ASC)
                    .unique()
                    .partial(PartialIndexFilter.of(Criteria.where("status").`is`(Ludo30xAutoRollStatus.ACTIVE.name)))
                    .named("ux_ludo30x_autoroll_active_user_table"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_auto_rolls",
                name = "idx_ludo30x_autoroll_table_status",
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("status", Sort.Direction.ASC)
                    .named("idx_ludo30x_autoroll_table_status"),
            ),
            // ludo30x_table_participants
            Ludo30xIndexSpec(
                collection = "ludo30x_table_participants",
                name = "idx_ludo30x_participants_table_lastSeenAt",
                index = Index()
                    .on("tableId", Sort.Direction.ASC)
                    .on("lastSeenAt", Sort.Direction.DESC)
                    .named("idx_ludo30x_participants_table_lastSeenAt"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_table_participants",
                name = "ttl_ludo30x_participants_lastSeenAt",
                ttlSeconds = participantTtlSeconds,
                index = Index()
                    .on("lastSeenAt", Sort.Direction.ASC)
                    .expire(Duration.ofSeconds(participantTtlSeconds))
                    .named("ttl_ludo30x_participants_lastSeenAt"),
            ),
            // ludo30x_credit_outbox
            Ludo30xIndexSpec(
                collection = "ludo30x_credit_outbox",
                name = "ux_ludo30x_outbox_tranId",
                unique = true,
                index = Index().on("tranId", Sort.Direction.ASC).unique().named("ux_ludo30x_outbox_tranId"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_credit_outbox",
                name = "ux_ludo30x_outbox_betId",
                unique = true,
                index = Index().on("betId", Sort.Direction.ASC).unique().named("ux_ludo30x_outbox_betId"),
            ),
            Ludo30xIndexSpec(
                collection = "ludo30x_credit_outbox",
                name = "idx_ludo30x_outbox_status_nextRetryAt",
                index = Index()
                    .on("status", Sort.Direction.ASC)
                    .on("nextRetryAt", Sort.Direction.ASC)
                    .named("idx_ludo30x_outbox_status_nextRetryAt"),
            ),
            // admin_audit_logs
            Ludo30xIndexSpec(
                collection = "admin_audit_logs",
                name = "idx_admin_audit_createdAt",
                index = Index().on("createdAt", Sort.Direction.DESC).named("idx_admin_audit_createdAt"),
            ),
            Ludo30xIndexSpec(
                collection = "admin_audit_logs",
                name = "idx_admin_audit_target_createdAt",
                index = Index()
                    .on("targetType", Sort.Direction.ASC)
                    .on("targetId", Sort.Direction.ASC)
                    .on("createdAt", Sort.Direction.DESC)
                    .named("idx_admin_audit_target_createdAt"),
            ),
            Ludo30xIndexSpec(
                collection = "admin_audit_logs",
                name = "idx_admin_audit_admin_createdAt",
                index = Index()
                    .on("adminId", Sort.Direction.ASC)
                    .on("createdAt", Sort.Direction.DESC)
                    .named("idx_admin_audit_admin_createdAt"),
            ),
        )
    }
}

/**
 * Safely ensures all LUDO 30X indexes and seeds initial disabled staging config without modifying Rush Ludo data.
 */
@Component
class Ludo30xMongoIndexInitializer(
    private val mongo: ReactiveMongoTemplate,
    private val properties: Ludo30xProperties,
    private val persistenceService: Ludo30xPersistenceService,
) : ApplicationRunner {
    private val log = LoggerFactory.getLogger(Ludo30xMongoIndexInitializer::class.java)

    override fun run(args: ApplicationArguments) {
        if (!properties.autoInitIndexes) {
            return
        }
        ensureIndexesAndSeedConfig()
            .onErrorResume { error ->
                log.warn("Could not complete LUDO 30X MongoDB index/config bootstrap on startup: {}", error.message)
                Mono.empty()
            }
            .block(Duration.ofSeconds(20))
    }

    fun ensureIndexes(): Mono<List<String>> {
        val specs = Ludo30xIndexCatalog.definitions(properties.participantTtlSeconds)
        return Flux.fromIterable(specs)
            .concatMap { spec -> mongo.indexOps(spec.collection).ensureIndex(spec.index) }
            .collectList()
    }

    fun ensureIndexesAndSeedConfig(): Mono<Ludo30xConfigDocument> =
        ensureIndexes().then(persistenceService.ensureDefaultConfigSeeded())
}
