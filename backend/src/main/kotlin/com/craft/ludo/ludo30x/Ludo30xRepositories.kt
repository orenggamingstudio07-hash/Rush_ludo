package com.craft.ludo.ludo30x

import org.springframework.dao.DuplicateKeyException
import org.springframework.data.domain.Pageable
import org.springframework.data.mongodb.repository.ReactiveMongoRepository
import org.springframework.stereotype.Service
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Instant

interface Ludo30xConfigRepository : ReactiveMongoRepository<Ludo30xConfigDocument, String> {
    fun findFirstByTableIdAndActiveTrueOrderByVersionDesc(tableId: String): Mono<Ludo30xConfigDocument>
    fun findFirstByTableIdOrderByVersionDesc(tableId: String): Mono<Ludo30xConfigDocument>
    fun findAllByTableIdOrderByVersionDesc(tableId: String): Flux<Ludo30xConfigDocument>
}

interface Ludo30xRoundRepository : ReactiveMongoRepository<Ludo30xRoundDocument, String> {
    fun findFirstByTableIdOrderByRoundNumberDesc(tableId: String): Mono<Ludo30xRoundDocument>
    fun findFirstByTableIdAndStatusInOrderByRoundNumberDesc(
        tableId: String,
        statuses: Collection<Ludo30xRoundStatus>,
    ): Mono<Ludo30xRoundDocument>

    fun findByTableIdAndStatusOrderBySettledAtDesc(
        tableId: String,
        status: Ludo30xRoundStatus,
        pageable: Pageable,
    ): Flux<Ludo30xRoundDocument>

    fun findByStatusOrderByUpdatedAtDesc(status: Ludo30xRoundStatus, pageable: Pageable): Flux<Ludo30xRoundDocument>
}

interface Ludo30xBetRepository : ReactiveMongoRepository<Ludo30xBetDocument, String> {
    fun findByRoundIdAndUserIdAndClientRequestId(
        roundId: String,
        userId: String,
        clientRequestId: String,
    ): Mono<Ludo30xBetDocument>

    fun findByRoundId(roundId: String): Flux<Ludo30xBetDocument>
    fun findByRoundIdAndStatus(roundId: String, status: Ludo30xBetStatus): Flux<Ludo30xBetDocument>
    fun countByRoundIdAndStatus(roundId: String, status: Ludo30xBetStatus): Mono<Long>
    fun findByRoundIdAndUserIdOrderByCreatedAtAsc(roundId: String, userId: String): Flux<Ludo30xBetDocument>
    fun findByUserIdOrderByCreatedAtDesc(userId: String, pageable: Pageable): Flux<Ludo30xBetDocument>
    fun findByOperatorIdAndSettledAtBetweenOrderBySettledAtDesc(
        operatorId: String,
        from: Instant,
        to: Instant,
        pageable: Pageable,
    ): Flux<Ludo30xBetDocument>
}

interface Ludo30xAutoRollRepository : ReactiveMongoRepository<Ludo30xAutoRollDocument, String> {
    fun findFirstByTableIdAndUserIdAndStatus(
        tableId: String,
        userId: String,
        status: Ludo30xAutoRollStatus,
    ): Mono<Ludo30xAutoRollDocument>

    fun findByTableIdAndStatus(tableId: String, status: Ludo30xAutoRollStatus): Flux<Ludo30xAutoRollDocument>
    fun findByTableIdAndStatusOrderByCreatedAtAsc(tableId: String, status: Ludo30xAutoRollStatus): Flux<Ludo30xAutoRollDocument>
}

interface Ludo30xParticipantRepository : ReactiveMongoRepository<Ludo30xParticipantDocument, String> {
    fun findByTableIdOrderByLastSeenAtDesc(tableId: String): Flux<Ludo30xParticipantDocument>
    fun countByTableId(tableId: String): Mono<Long>
}

interface Ludo30xCreditOutboxRepository : ReactiveMongoRepository<Ludo30xCreditOutboxDocument, String> {
    fun findByTranId(tranId: String): Mono<Ludo30xCreditOutboxDocument>
    fun findByBetId(betId: String): Mono<Ludo30xCreditOutboxDocument>
    fun findByStatusAndNextRetryAtLessThanEqualOrderByNextRetryAtAsc(
        status: Ludo30xOutboxStatus,
        cutoff: Instant,
        pageable: Pageable,
    ): Flux<Ludo30xCreditOutboxDocument>
}

interface AdminAuditLogRepository : ReactiveMongoRepository<AdminAuditLogDocument, String> {
    fun findAllByOrderByCreatedAtDesc(pageable: Pageable): Flux<AdminAuditLogDocument>
    fun findByTargetTypeAndTargetIdOrderByCreatedAtDesc(
        targetType: String,
        targetId: String,
        pageable: Pageable,
    ): Flux<AdminAuditLogDocument>

    fun findByAdminIdOrderByCreatedAtDesc(adminId: String, pageable: Pageable): Flux<AdminAuditLogDocument>
}

/**
 * Isolated data-layer persistence & validation service for LUDO 30X collections and `admin_audit_logs`.
 * Guarantees non-destructive config seeding and idempotent bet/outbox inserts.
 */
@Service
class Ludo30xPersistenceService(
    private val properties: Ludo30xProperties,
    private val validator: Ludo30xConfigValidator,
    private val configRepository: Ludo30xConfigRepository,
    private val roundRepository: Ludo30xRoundRepository,
    private val betRepository: Ludo30xBetRepository,
    private val autoRollRepository: Ludo30xAutoRollRepository,
    private val participantRepository: Ludo30xParticipantRepository,
    private val outboxRepository: Ludo30xCreditOutboxRepository,
    private val auditLogRepository: AdminAuditLogRepository,
    private val clock: Clock,
) {
    fun ensureDefaultConfigSeeded(): Mono<Ludo30xConfigDocument> =
        configRepository.findFirstByTableIdOrderByVersionDesc(properties.tableId)
            .switchIfEmpty(
                Mono.defer {
                    val seed = validator.requireValidConfig(properties.toInitialConfigDocument(clock))
                    configRepository.save(seed)
                        .onErrorResume(DuplicateKeyException::class.java) {
                            configRepository.findFirstByTableIdOrderByVersionDesc(properties.tableId)
                        }
                },
            )

    fun saveValidatedConfig(config: Ludo30xConfigDocument): Mono<Ludo30xConfigDocument> {
        val validated = validator.requireValidConfig(config)
        return configRepository.save(validated)
    }

    fun saveRound(round: Ludo30xRoundDocument): Mono<Ludo30xRoundDocument> =
        roundRepository.save(round)

    fun saveBetIdempotent(bet: Ludo30xBetDocument): Mono<Ludo30xBetDocument> =
        betRepository.findByRoundIdAndUserIdAndClientRequestId(bet.roundId, bet.userId, bet.clientRequestId)
            .switchIfEmpty(
                betRepository.save(bet)
                    .onErrorResume(DuplicateKeyException::class.java) {
                        betRepository.findByRoundIdAndUserIdAndClientRequestId(
                            bet.roundId,
                            bet.userId,
                            bet.clientRequestId,
                        )
                    },
            )

    fun saveAutoRoll(plan: Ludo30xAutoRollDocument, config: Ludo30xConfigDocument): Mono<Ludo30xAutoRollDocument> {
        if (plan.status == Ludo30xAutoRollStatus.ACTIVE && plan.executedRounds == 0) {
            validator.validateAutoRollPlan(plan, config)
        }
        return autoRollRepository.save(plan)
    }

    fun upsertParticipant(
        tableId: String,
        userId: String,
        displayName: String,
        avatarId: String,
    ): Mono<Ludo30xParticipantDocument> {
        val now = Instant.now(clock)
        val docId = Ludo30xParticipantDocument.compositeId(tableId, userId)
        return participantRepository.findById(docId)
            .map { existing ->
                existing.copy(
                    displayName = displayName,
                    avatarId = avatarId,
                    lastSeenAt = now,
                )
            }
            .defaultIfEmpty(
                Ludo30xParticipantDocument(
                    id = docId,
                    tableId = tableId,
                    userId = userId,
                    displayName = displayName,
                    avatarId = avatarId,
                    joinedAt = now,
                    lastSeenAt = now,
                ),
            )
            .flatMap(participantRepository::save)
    }

    fun enqueueOutboxIdempotent(entry: Ludo30xCreditOutboxDocument): Mono<Ludo30xCreditOutboxDocument> =
        outboxRepository.findByTranId(entry.tranId)
            .switchIfEmpty(
                outboxRepository.save(entry)
                    .onErrorResume(DuplicateKeyException::class.java) {
                        outboxRepository.findByTranId(entry.tranId)
                    },
            )

    fun recordAdminAuditLog(entry: AdminAuditLogDocument): Mono<AdminAuditLogDocument> {
        require(entry.adminId.isNotBlank()) { "adminId must not be blank." }
        require(entry.action.isNotBlank()) { "action must not be blank." }
        require(entry.reason.isNotBlank()) { "reason must not be blank." }
        return auditLogRepository.save(entry)
    }
}
