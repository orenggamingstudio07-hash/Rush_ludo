package com.craft.ludo.shared.api

import org.bson.Document
import org.bson.types.ObjectId
import org.slf4j.LoggerFactory
import org.springframework.data.mongodb.core.ReactiveMongoTemplate
import org.springframework.data.mongodb.core.query.Criteria
import org.springframework.data.mongodb.core.query.Query
import org.springframework.http.HttpStatus
import org.springframework.http.ResponseEntity
import org.springframework.stereotype.Component
import org.springframework.web.bind.annotation.ExceptionHandler
import org.springframework.web.bind.annotation.RestControllerAdvice
import reactor.core.publisher.Mono
import java.time.Instant

data class ApiErrorResponse(
    val timestamp: Instant,
    val status: Int,
    val error: String,
    val message: String,
)

class DomainException(
    val status: HttpStatus,
    override val message: String,
) : RuntimeException(message)

@RestControllerAdvice
class ApiSupport {
    @ExceptionHandler(DomainException::class)
    fun handleDomainException(exception: DomainException): ResponseEntity<ApiErrorResponse> {
        return ResponseEntity.status(exception.status)
            .body(
                ApiErrorResponse(
                    timestamp = Instant.now(),
                    status = exception.status.value(),
                    error = exception.status.reasonPhrase,
                    message = exception.message,
                ),
            )
    }

    @ExceptionHandler(IllegalArgumentException::class)
    fun handleIllegalArgument(exception: IllegalArgumentException): ResponseEntity<ApiErrorResponse> {
        return ResponseEntity.badRequest()
            .body(
                ApiErrorResponse(
                    timestamp = Instant.now(),
                    status = HttpStatus.BAD_REQUEST.value(),
                    error = HttpStatus.BAD_REQUEST.reasonPhrase,
                    message = exception.message ?: "Bad request",
                ),
            )
    }
}

@Component
class AdminSessionAuth(private val mongo: ReactiveMongoTemplate) {
    private val log = LoggerFactory.getLogger(AdminSessionAuth::class.java)

    fun requireAdmin(authorization: String): Mono<String> {
        val trimmedHeader = authorization.trim()
        if (!trimmedHeader.startsWith("Bearer ", ignoreCase = true)) {
            return Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Admin login required."))
        }
        val token = trimmedHeader.substring(7).trim()
        if (token.isEmpty() || token.equals("null", ignoreCase = true) || token.equals("undefined", ignoreCase = true)) {
            return Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Admin login required."))
        }
        val now = java.util.Date.from(Instant.now())
        return mongo.findOne(
            Query(Criteria.where("token").`is`(token).and("expiresAt").gt(now)),
            Document::class.java,
            "admin_sessions",
        )
            .flatMap { session ->
                val adminId = session["adminId"] ?: return@flatMap Mono.empty<String>()
                findAdminAccount(adminId, session["email"] as? String)
                    .filter { account ->
                        account["disabled"] != true &&
                            (account["role"] == null || account["role"] in listOf("ADMIN", "SUPER_ADMIN", "admin"))
                    }
                    .map { adminId.toString() }
                    .switchIfEmpty(
                        Mono.defer {
                            log.warn("Admin session {} rejected: matching active admin_accounts doc missing", token.take(6))
                            Mono.empty()
                        },
                    )
            }
            .switchIfEmpty(
                Mono.defer {
                    log.warn("Admin session auth failed for tokenPrefix={}", token.take(6))
                    Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Valid administrator session required."))
                },
            )
    }

    private fun findAdminAccount(adminId: Any, email: String?): Mono<Document> {
        val idCandidates = buildList {
            add(adminId)
            when (adminId) {
                is String -> if (ObjectId.isValid(adminId)) add(ObjectId(adminId))
                is ObjectId -> add(adminId.toHexString())
            }
        }.distinct()

        val idCriteria = Criteria.where("_id").`in`(idCandidates)
        val normalizedEmail = email?.trim()?.lowercase()?.takeIf { it.isNotEmpty() }
        val criteria = if (normalizedEmail != null) {
            Criteria().orOperator(idCriteria, Criteria.where("email").`is`(normalizedEmail))
        } else {
            idCriteria
        }
        return mongo.findOne(Query(criteria), Document::class.java, "admin_accounts")
    }
}
