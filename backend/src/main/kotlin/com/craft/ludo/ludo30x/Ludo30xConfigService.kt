package com.craft.ludo.ludo30x

import com.craft.ludo.shared.api.DomainException
import org.springframework.http.HttpStatus
import org.springframework.stereotype.Service
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Instant

/**
 * Loads, validates, and updates versioned `ludo30x_configs` snapshots without mutating historical versions.
 */
@Service
class Ludo30xConfigService(
    private val configRepository: Ludo30xConfigRepository,
    private val persistenceService: Ludo30xPersistenceService,
    private val validator: Ludo30xConfigValidator,
    private val properties: Ludo30xProperties,
    private val clock: Clock,
) {
    fun getActiveConfig(tableId: String = properties.tableId): Mono<Ludo30xConfigDocument> {
        val normalizedTableId = tableId.trim().ifEmpty { properties.tableId }
        return configRepository.findFirstByTableIdAndActiveTrueOrderByVersionDesc(normalizedTableId)
            .switchIfEmpty(
                Mono.defer {
                    if (normalizedTableId == properties.tableId) {
                        persistenceService.ensureDefaultConfigSeeded()
                    } else {
                        Mono.error(DomainException(HttpStatus.NOT_FOUND, "LUDO 30X table '$normalizedTableId' is not configured."))
                    }
                },
            )
    }

    fun getConfigForVersion(tableId: String, version: Int): Mono<Ludo30xConfigDocument> =
        configRepository.findAllByTableIdOrderByVersionDesc(tableId)
            .filter { it.version == version }
            .next()
            .switchIfEmpty(Mono.error(DomainException(HttpStatus.NOT_FOUND, "Config v$version not found for table '$tableId'.")))

    fun publishNewVersion(
        tableId: String,
        mutator: (Ludo30xConfigDocument) -> Ludo30xConfigDocument,
        updatedBy: String,
    ): Mono<Ludo30xConfigDocument> {
        return getActiveConfig(tableId)
            .flatMap { current ->
                val nextVersion = current.version + 1
                val candidate = mutator(current).copy(
                    id = "cfg30x_${tableId}_v$nextVersion",
                    version = nextVersion,
                    active = true,
                    tableId = tableId,
                    updatedBy = updatedBy,
                    updatedAt = Instant.now(clock),
                )
                val validated = try {
                    validator.requireValidConfig(candidate)
                } catch (ex: IllegalArgumentException) {
                    return@flatMap Mono.error(DomainException(HttpStatus.BAD_REQUEST, ex.message ?: "Invalid LUDO 30X config."))
                }
                // Persist the new active version before deactivating the previous one so queries never see zero active configs.
                persistenceService.saveValidatedConfig(validated)
                    .flatMap { saved ->
                        configRepository.save(current.copy(active = false))
                            .thenReturn(saved)
                    }
            }
    }
}
