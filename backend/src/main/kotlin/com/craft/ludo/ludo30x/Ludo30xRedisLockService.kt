package com.craft.ludo.ludo30x

import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.shared.support.newId
import org.slf4j.LoggerFactory
import org.springframework.data.redis.core.ReactiveStringRedisTemplate
import org.springframework.data.redis.core.script.RedisScript
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap

/**
 * Distributed lock utility for LUDO 30X.
 *
 * Unlike Rush Ludo's fail-open coordinator, when [Ludo30xProperties.requireRedisLock] is `true`,
 * any Redis connectivity failure aborts execution (fail-closed) so concurrent instances cannot
 * double-tick a round or double-accept a bet.
 */
@Service
class Ludo30xRedisLockService(
    private val redisTemplate: ReactiveStringRedisTemplate,
    private val properties: Ludo30xProperties,
) {
    private val log = LoggerFactory.getLogger(Ludo30xRedisLockService::class.java)
    private val instanceId: String = System.getenv("APP_INSTANCE_ID")
        ?.trim()
        ?.takeIf { it.isNotBlank() }
        ?: System.getenv("HOSTNAME")?.trim()?.takeIf { it.isNotBlank() }
        ?: System.getenv("COMPUTERNAME")?.trim()?.takeIf { it.isNotBlank() }
        ?: newId("l30x_node")

    private val lockTtl: Duration = Duration.ofSeconds(5)
    private val localLocks = ConcurrentHashMap<String, Instant>()

    private val releaseScript: RedisScript<Long> = RedisScript.of(
        """
        if redis.call('get', KEYS[1]) == ARGV[1] then
            return redis.call('del', KEYS[1])
        else
            return 0
        end
        """.trimIndent(),
        Long::class.java,
    )

    fun <T : Any> withTableLock(tableId: String, action: () -> Mono<T>): Mono<T> =
        withLock("ludo30x:lock:table:$tableId", failWithServiceUnavailable = false, action = action)

    fun <T : Any> withBetLock(roundId: String, userId: String, action: () -> Mono<T>): Mono<T> =
        withLock("ludo30x:lock:bet:$roundId:$userId", failWithServiceUnavailable = true, action = action)

    fun <T : Any> withLock(
        lockKey: String,
        failWithServiceUnavailable: Boolean = true,
        action: () -> Mono<T>,
    ): Mono<T> {
        return Mono.defer {
            val lockToken = "$instanceId:${UUID.randomUUID()}"
            redisTemplate.opsForValue()
                .setIfAbsent(lockKey, lockToken, lockTtl)
                .flatMap { acquired ->
                    if (acquired == true) {
                        executeAndRelease(lockKey, lockToken, action)
                    } else if (failWithServiceUnavailable) {
                        Mono.error(DomainException(HttpStatus.CONFLICT, "Concurrent LUDO 30X operation in progress. Please retry."))
                    } else {
                        Mono.empty()
                    }
                }
                .onErrorResume { error ->
                    if (error is DomainException) {
                        return@onErrorResume Mono.error(error)
                    }
                    if (properties.requireRedisLock) {
                        log.error("Fail-closed Redis lock '{}' aborted due to Redis error: {}", lockKey, error.message)
                        if (failWithServiceUnavailable) {
                            Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "LUDO 30X lock service temporarily unavailable."))
                        } else {
                            Mono.empty()
                        }
                    } else {
                        // Explicit single-node local dev fallback only when requireRedisLock=false.
                        withLocalInMemoryLock(lockKey, lockToken, failWithServiceUnavailable, action)
                    }
                }
        }
    }

    private fun <T : Any> withLocalInMemoryLock(
        lockKey: String,
        lockToken: String,
        failWithServiceUnavailable: Boolean,
        action: () -> Mono<T>,
    ): Mono<T> {
        return Mono.defer {
            val now = Instant.now()
            val expiresAt = now.plus(lockTtl)
            var acquired = false
            localLocks.compute(lockKey) { _, existingExpiry ->
                if (existingExpiry == null || !existingExpiry.isAfter(now)) {
                    acquired = true
                    expiresAt
                } else {
                    existingExpiry
                }
            }
            if (!acquired) {
                return@defer if (failWithServiceUnavailable) {
                    Mono.error(DomainException(HttpStatus.CONFLICT, "Concurrent LUDO 30X operation in progress. Please retry."))
                } else {
                    Mono.empty()
                }
            }
            Mono.defer(action)
                .doFinally { localLocks.remove(lockKey, expiresAt) }
        }
    }

    private fun <T : Any> executeAndRelease(lockKey: String, lockToken: String, action: () -> Mono<T>): Mono<T> {
        return Mono.defer(action)
            .flatMap { result -> releaseIfOwned(lockKey, lockToken).thenReturn(result) }
            .switchIfEmpty(Mono.defer { releaseIfOwned(lockKey, lockToken).then(Mono.empty<T>()) })
            .onErrorResume { error -> releaseIfOwned(lockKey, lockToken).then(Mono.error(error)) }
    }

    private fun releaseIfOwned(lockKey: String, lockToken: String): Mono<Long> {
        return redisTemplate.execute(releaseScript, listOf(lockKey), listOf(lockToken))
            .next()
            .defaultIfEmpty(0L)
            .onErrorResume { error ->
                log.warn("Failed to release LUDO 30X Redis lock '{}' (token={}): {}", lockKey, lockToken, error.message)
                Mono.just(0L)
            }
    }
}

data class Ludo30xWsTicket(
    val userId: String,
    val expiresAt: Instant,
)

data class IssueWsTicketResponse(
    val ticket: String,
    val expiresAt: Instant,
)

/**
 * Issues and atomically consumes short-lived (`30s`) single-use WebSocket connection tickets
 * so browser clients do not transmit long-lived `X-Session-Token` values in WS URL query strings.
 */
@Service
class Ludo30xWsTicketService(
    private val redisTemplate: ReactiveStringRedisTemplate,
    private val properties: Ludo30xProperties,
    private val clock: Clock,
) {
    private val ticketTtl: Duration = Duration.ofSeconds(30)
    private val localTickets = ConcurrentHashMap<String, Ludo30xWsTicket>()

    fun issueTicket(userId: String): Mono<IssueWsTicketResponse> {
        require(userId.isNotBlank()) { "userId must not be blank." }
        val ticket = "wst_${UUID.randomUUID().toString().replace("-", "")}"
        val expiresAt = Instant.now(clock).plus(ticketTtl)
        val redisKey = redisKey(ticket)

        return redisTemplate.opsForValue()
            .set(redisKey, userId, ticketTtl)
            .map { IssueWsTicketResponse(ticket = ticket, expiresAt = expiresAt) }
            .onErrorResume { error ->
                if (properties.requireRedisLock) {
                    Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "WebSocket ticket service unavailable: ${error.message}"))
                } else {
                    pruneExpiredLocal()
                    localTickets[ticket] = Ludo30xWsTicket(userId = userId, expiresAt = expiresAt)
                    Mono.just(IssueWsTicketResponse(ticket = ticket, expiresAt = expiresAt))
                }
            }
    }

    fun consumeTicket(ticket: String): Mono<String> {
        val trimmed = ticket.trim()
        if (trimmed.isEmpty()) {
            return Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "WebSocket ticket is required."))
        }
        val redisKey = redisKey(trimmed)
        return redisTemplate.opsForValue()
            .getAndDelete(redisKey)
            .switchIfEmpty(Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Invalid or expired WebSocket ticket.")))
            .onErrorResume { error ->
                if (error is DomainException) {
                    return@onErrorResume Mono.error(error)
                }
                if (properties.requireRedisLock) {
                    Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "WebSocket ticket verification unavailable."))
                } else {
                    val now = Instant.now(clock)
                    val entry = localTickets.remove(trimmed)
                    if (entry != null && entry.expiresAt.isAfter(now)) {
                        Mono.just(entry.userId)
                    } else {
                        Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Invalid or expired WebSocket ticket."))
                    }
                }
            }
    }

    private fun pruneExpiredLocal() {
        val now = Instant.now(clock)
        localTickets.entries.removeIf { !it.value.expiresAt.isAfter(now) }
    }

    private fun redisKey(ticket: String): String = "ludo30x:ws-ticket:$ticket"
}
