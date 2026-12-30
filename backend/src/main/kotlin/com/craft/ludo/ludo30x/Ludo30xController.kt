package com.craft.ludo.ludo30x

import com.craft.ludo.identity.SessionPrincipal
import com.craft.ludo.identity.SessionPrincipalResolver
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.wallet.WalletService
import com.fasterxml.jackson.databind.ObjectMapper
import org.springframework.beans.factory.annotation.Autowired
import org.springframework.context.annotation.Bean
import org.springframework.context.annotation.Configuration
import org.springframework.http.HttpStatus
import org.springframework.http.MediaType
import org.springframework.http.ResponseEntity
import org.springframework.stereotype.Component
import org.springframework.stereotype.Service
import org.springframework.web.bind.annotation.GetMapping
import org.springframework.web.bind.annotation.PathVariable
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestHeader
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RequestParam
import org.springframework.web.bind.annotation.RestController
import org.springframework.web.reactive.handler.SimpleUrlHandlerMapping
import org.springframework.web.reactive.socket.WebSocketHandler
import org.springframework.web.reactive.socket.WebSocketSession
import org.springframework.web.util.UriComponentsBuilder
import reactor.core.publisher.Flux
import reactor.core.publisher.Mono
import java.time.Clock
import java.time.Instant
import java.util.Optional

data class Ludo30xConfigView(
    val version: Int,
    val tableId: String,
    val enabled: Boolean,
    val operatorSettlementEnabled: Boolean,
    val gameCode: String,
    val minBet: Long,
    val maxBetPerColor: Long,
    val maxTotalBetPerRound: Long,
    val maxPayoutPerBet: Long,
    val maxTableExposure: Long,
    val chipValues: List<Long>,
    val bettingSeconds: Int,
    val rollingMillis: Long,
    val resultPauseMillis: Long,
    val autoRollPresets: List<Int>,
    val multipliersBps: Map<String, Int>,
)

data class Ludo30xRoundView(
    val roundId: String,
    val roundNumber: Long,
    val status: Ludo30xRoundStatus,
    val bettingStartsAt: Instant,
    val bettingEndsAt: Instant,
    val winningZone: Ludo30xZoneColor? = null,
    val dice1: Int? = null,
    val dice2: Int? = null,
    val diceSum: Int? = null,
    val crownTriggered: Boolean = false,
    val colorTotals: Map<Ludo30xZoneColor, Long>,
    val totalStake: Long,
    val boardEvaluations: Map<Ludo30xZoneColor, Ludo30xZoneEvaluation>? = null,
)

data class Ludo30xTablePlayerView(
    val userId: String,
    val displayName: String,
    val avatarId: String,
    val roundStake: Long,
)

data class Ludo30xRecentRoundSummary(
    val roundId: String,
    val roundNumber: Long,
    val winningZone: Ludo30xZoneColor,
    val dice1: Int,
    val dice2: Int,
    val diceSum: Int,
    val crownTriggered: Boolean,
    val settledAt: Instant,
)

data class Ludo30xTableStateResponse(
    val tableId: String,
    val serverTime: Instant,
    val config: Ludo30xConfigView,
    val round: Ludo30xRoundView?,
    val activePlayersCount: Int,
    val players: List<Ludo30xTablePlayerView>,
    val yourBets: List<Ludo30xBetDocument>,
    val autoRoll: Ludo30xAutoRollDocument? = null,
    val recentResults: List<Ludo30xRecentRoundSummary>,
    val walletBalance: Long,
)

@Service
class Ludo30xTableService(
    private val configService: Ludo30xConfigService,
    private val roundScheduler: Ludo30xRoundScheduler,
    private val persistenceService: Ludo30xPersistenceService,
    private val participantRepository: Ludo30xParticipantRepository,
    private val betRepository: Ludo30xBetRepository,
    private val autoRollRepository: Ludo30xAutoRollRepository,
    private val boardEngine: Ludo30xBoardEngine,
    private val walletService: WalletService,
    private val clock: Clock,
    @Autowired(required = false) private val autoRollService: Ludo30xAutoRollService? = null,
) {
    fun getConfigView(tableId: String): Mono<Ludo30xConfigView> =
        configService.getActiveConfig(tableId).map(::toConfigView)

    fun joinTable(tableId: String, principal: SessionPrincipal): Mono<Ludo30xTableStateResponse> {
        return configService.getActiveConfig(tableId)
            .flatMap { config ->
                if (!config.enabled) {
                    return@flatMap Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "LUDO 30X is currently disabled."))
                }
                persistenceService.upsertParticipant(
                    tableId = config.tableId,
                    userId = principal.id,
                    displayName = principal.displayName,
                    avatarId = resolveDefaultAvatarId(principal.id),
                )
                    .then(roundScheduler.tickTable(config.tableId))
                    .then(getTableState(config.tableId, principal))
            }
    }

    fun leaveTable(tableId: String, principal: SessionPrincipal): Mono<Void> {
        val normalizedTableId = tableId.trim()
        val docId = Ludo30xParticipantDocument.compositeId(normalizedTableId, principal.id)
        val stopAutoRollMono = autoRollService?.stopAutoRoll(normalizedTableId, principal.id)?.then() ?: Mono.empty()
        return stopAutoRollMono.then(participantRepository.deleteById(docId))
    }

    fun getTableState(tableId: String, principal: SessionPrincipal): Mono<Ludo30xTableStateResponse> {
        val normalizedTableId = tableId.trim()
        return configService.getActiveConfig(normalizedTableId)
            .flatMap { config ->
                val roundMono = roundScheduler.getCurrentOrRecentRound(normalizedTableId)
                    .map { Optional.of(it) }
                    .defaultIfEmpty(Optional.empty())
                val participantsMono = participantRepository.findByTableIdOrderByLastSeenAtDesc(normalizedTableId).collectList()
                val recentMono = roundScheduler.getRecentCompletedRounds(normalizedTableId, 20)
                    .filter { it.winningZone != null && it.dice1 != null && it.dice2 != null && it.settledAt != null }
                    .map { r ->
                        Ludo30xRecentRoundSummary(
                            roundId = r.id,
                            roundNumber = r.roundNumber,
                            winningZone = r.winningZone!!,
                            dice1 = r.dice1!!,
                            dice2 = r.dice2!!,
                            diceSum = r.diceSum ?: (r.dice1 + r.dice2),
                            crownTriggered = r.crownTriggered,
                            settledAt = r.settledAt!!,
                        )
                    }
                    .collectList()
                val autoRollMono = autoRollRepository.findFirstByTableIdAndUserIdAndStatus(
                    normalizedTableId,
                    principal.id,
                    Ludo30xAutoRollStatus.ACTIVE,
                ).map { Optional.of(it) }.defaultIfEmpty(Optional.empty())
                val balanceMono = walletService.getOverview(principal.id, principal.sessionToken)
                    .map { it.availableBalance }

                Mono.zip(roundMono, participantsMono, recentMono, autoRollMono, balanceMono)
                    .flatMap { tuple ->
                        val activeRound = tuple.t1.orElse(null)
                        val participants = tuple.t2
                        val recentResults = tuple.t3
                        val autoRoll = tuple.t4.orElse(null)
                        val balance = tuple.t5

                        val roundBetsMono = if (activeRound != null) {
                            betRepository.findByRoundIdAndStatus(activeRound.id, Ludo30xBetStatus.PLACED).collectList()
                                .zipWith(betRepository.findByRoundIdAndUserIdOrderByCreatedAtAsc(activeRound.id, principal.id).collectList())
                                .map { pair -> pair.t1 to pair.t2 }
                        } else {
                            Mono.just(emptyList<Ludo30xBetDocument>() to emptyList<Ludo30xBetDocument>())
                        }

                        roundBetsMono.map { (allRoundBets, userBets) ->
                            val stakeByUser = allRoundBets.groupBy { it.userId }
                                .mapValues { (_, list) -> list.sumOf { it.totalStakeCoins } }

                            val playerViews = participants.map { p ->
                                Ludo30xTablePlayerView(
                                    userId = p.userId,
                                    displayName = p.displayName,
                                    avatarId = p.avatarId,
                                    roundStake = stakeByUser[p.userId] ?: 0L,
                                )
                            }

                            Ludo30xTableStateResponse(
                                tableId = config.tableId,
                                serverTime = Instant.now(clock),
                                config = toConfigView(config),
                                round = activeRound?.let { toRoundView(it, config) },
                                activePlayersCount = playerViews.size,
                                players = playerViews,
                                yourBets = userBets,
                                autoRoll = autoRoll,
                                recentResults = recentResults,
                                walletBalance = balance,
                            )
                        }
                    }
            }
    }

    private fun toConfigView(config: Ludo30xConfigDocument): Ludo30xConfigView =
        Ludo30xConfigView(
            version = config.version,
            tableId = config.tableId,
            enabled = config.enabled,
            operatorSettlementEnabled = config.operatorSettlementEnabled,
            gameCode = config.gameCode,
            minBet = config.minBetCoins,
            maxBetPerColor = config.maxBetPerColorCoins,
            maxTotalBetPerRound = config.maxTotalBetPerRoundCoins,
            maxPayoutPerBet = config.maxPayoutPerBetCoins,
            maxTableExposure = config.maxTableExposureCoins,
            chipValues = config.chipValuesCoins,
            bettingSeconds = config.bettingSeconds,
            rollingMillis = config.rollingMillis,
            resultPauseMillis = config.resultPauseMillis,
            autoRollPresets = config.autoRollPresets,
            multipliersBps = config.multipliersBps,
        )

    private fun toRoundView(round: Ludo30xRoundDocument, config: Ludo30xConfigDocument): Ludo30xRoundView {
        val evaluations = if (round.winningZone != null && round.dice1 != null && round.dice2 != null) {
            boardEngine.evaluateAllZones(
                winningZone = round.winningZone,
                dice1 = round.dice1,
                dice2 = round.dice2,
                multipliersBps = config.multipliersBps,
            )
        } else {
            null
        }
        return Ludo30xRoundView(
            roundId = round.id,
            roundNumber = round.roundNumber,
            status = round.status,
            bettingStartsAt = round.bettingStartsAt,
            bettingEndsAt = round.bettingEndsAt,
            winningZone = round.winningZone,
            dice1 = round.dice1,
            dice2 = round.dice2,
            diceSum = round.diceSum,
            crownTriggered = round.crownTriggered,
            colorTotals = round.colorTotalsCoins,
            totalStake = round.totalStakeCoins,
            boardEvaluations = evaluations,
        )
    }

    private fun resolveDefaultAvatarId(userId: String): String {
        val index = ((userId.hashCode() and 0x7FFFFFFF) % 6) + 1
        return "avatar_$index"
    }
}

@RestController
@RequestMapping("/api/v1/identity", produces = [MediaType.APPLICATION_JSON_VALUE])
class Ludo30xWsTicketController(
    private val sessionPrincipalResolver: SessionPrincipalResolver,
    private val wsTicketService: Ludo30xWsTicketService,
) {
    @PostMapping("/ws-ticket")
    fun issueWsTicket(
        @RequestHeader("X-Session-Token") sessionToken: String,
    ): Mono<IssueWsTicketResponse> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> wsTicketService.issueTicket(principal.id) }
}

data class Ludo30xStopAutoRollResponse(
    val stopped: Boolean,
    val planId: String? = null,
    val status: Ludo30xAutoRollStatus? = null,
)

@RestController
@RequestMapping("/api/v1/ludo-30x", produces = [MediaType.APPLICATION_JSON_VALUE])
class Ludo30xController(
    private val sessionPrincipalResolver: SessionPrincipalResolver,
    private val tableService: Ludo30xTableService,
    private val bettingService: Ludo30xBettingService,
    private val autoRollService: Ludo30xAutoRollService,
    private val properties: Ludo30xProperties,
) {
    @GetMapping("/config")
    fun getConfig(
        @RequestHeader("X-Session-Token") sessionToken: String,
        @RequestParam(required = false) tableId: String?,
    ): Mono<Ludo30xConfigView> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { tableService.getConfigView(tableId ?: properties.tableId) }

    @PostMapping("/tables/{tableId}/join")
    fun joinTable(
        @PathVariable tableId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
    ): Mono<Ludo30xTableStateResponse> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> tableService.joinTable(tableId, principal) }

    @PostMapping("/tables/{tableId}/leave")
    fun leaveTable(
        @PathVariable tableId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
    ): Mono<ResponseEntity<Void>> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> tableService.leaveTable(tableId, principal) }
            .thenReturn(ResponseEntity.noContent().build())

    @GetMapping("/tables/{tableId}/state")
    fun getTableState(
        @PathVariable tableId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
    ): Mono<Ludo30xTableStateResponse> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> tableService.getTableState(tableId, principal) }

    @PostMapping("/rounds/{roundId}/bets")
    fun placeBet(
        @PathVariable roundId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
        @RequestBody request: Ludo30xPlaceBetRequest,
    ): Mono<ResponseEntity<Ludo30xBetReceipt>> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> bettingService.placeBet(roundId, principal, request) }
            .map { receipt -> ResponseEntity.status(HttpStatus.CREATED).body(receipt) }

    @PostMapping("/tables/{tableId}/auto-roll/start")
    fun startAutoRoll(
        @PathVariable tableId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
        @RequestBody request: Ludo30xStartAutoRollRequest,
    ): Mono<ResponseEntity<Ludo30xAutoRollDocument>> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> autoRollService.startAutoRoll(tableId, principal, request) }
            .map { plan -> ResponseEntity.status(HttpStatus.CREATED).body(plan) }

    @PostMapping("/tables/{tableId}/auto-roll/stop")
    fun stopAutoRoll(
        @PathVariable tableId: String,
        @RequestHeader("X-Session-Token") sessionToken: String,
    ): Mono<ResponseEntity<Ludo30xStopAutoRollResponse>> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> autoRollService.stopAutoRoll(tableId, principal.id) }
            .map { stopped ->
                ResponseEntity.ok(
                    Ludo30xStopAutoRollResponse(
                        stopped = true,
                        planId = stopped.id,
                        status = stopped.status,
                    ),
                )
            }
            .defaultIfEmpty(
                ResponseEntity.ok(Ludo30xStopAutoRollResponse(stopped = false)),
            )

    @GetMapping("/history")
    fun getHistory(
        @RequestHeader("X-Session-Token") sessionToken: String,
        @RequestParam(defaultValue = "1") page: Int,
        @RequestParam(defaultValue = "20") limit: Int,
    ): Mono<List<Ludo30xBetReceipt>> =
        sessionPrincipalResolver.requireUser(sessionToken)
            .flatMap { principal -> bettingService.getPlayerHistory(principal.id, page, limit).collectList() }
}

@Component
class Ludo30xWebSocketHandler(
    private val wsTicketService: Ludo30xWsTicketService,
    private val sessionPrincipalResolver: SessionPrincipalResolver,
    private val guestSessionRepository: com.craft.ludo.identity.GuestSessionRepository,
    private val configService: Ludo30xConfigService,
    private val tableService: Ludo30xTableService,
    private val realtimePublisher: Ludo30xRealtimePublisher,
    private val objectMapper: ObjectMapper,
    private val clock: Clock,
) : WebSocketHandler {
    private val tablePathRegex = Regex("^/ws/ludo-30x/tables/([A-Za-z0-9_-]+)$")

    override fun handle(session: WebSocketSession): Mono<Void> {
        val uri = session.handshakeInfo.uri
        val match = tablePathRegex.matchEntire(uri.path ?: "")
            ?: return session.close(org.springframework.web.reactive.socket.CloseStatus.POLICY_VIOLATION)
        val tableId = match.groupValues[1]

        val queryParams = UriComponentsBuilder.fromUri(uri).build().queryParams
        val ticket = queryParams.getFirst("ticket")
        val headerSessionToken = session.handshakeInfo.headers.getFirst("X-Session-Token")

        val principalMono: Mono<SessionPrincipal> = when {
            !ticket.isNullOrBlank() -> wsTicketService.consumeTicket(ticket)
                .flatMap { userId ->
                    val now = Instant.now(clock)
                    guestSessionRepository.findFirstByUserIdOrderByUpdatedAtDesc(userId)
                        .filter { it.expiresAt.isAfter(now) }
                        .switchIfEmpty(Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Session expired or not found.")))
                        .map { s ->
                            SessionPrincipal(
                                id = s.userId,
                                sessionToken = s.sessionToken,
                                displayName = s.displayName,
                                operatorUserId = s.operatorUserId,
                                operatorId = s.operatorId,
                            )
                        }
                }
            !headerSessionToken.isNullOrBlank() -> sessionPrincipalResolver.requireUser(headerSessionToken)
            else -> return session.close(org.springframework.web.reactive.socket.CloseStatus.POLICY_VIOLATION)
        }

        return configService.getActiveConfig(tableId)
            .filter { it.enabled }
            .switchIfEmpty(Mono.error(DomainException(HttpStatus.SERVICE_UNAVAILABLE, "LUDO 30X table is disabled.")))
            .then(principalMono)
            .flatMap { principal ->
            val initialSnapshot = tableService.getTableState(tableId, principal)
                .map { state ->
                    session.textMessage(
                        objectMapper.writeValueAsString(
                            Ludo30xRealtimeEnvelope(
                                type = "round_state",
                                seq = 0L,
                                tableId = tableId,
                                serverTime = Instant.now(clock),
                                payload = state,
                            ),
                        ),
                    )
                }

            val inboundResponses = session.receive().concatMap { msg ->
                val text = msg.payloadAsText
                when {
                    text.contains("\"ping\"") -> Mono.just(
                        session.textMessage(
                            objectMapper.writeValueAsString(
                                Ludo30xRealtimeEnvelope(
                                    type = "pong",
                                    seq = 0L,
                                    tableId = tableId,
                                    serverTime = Instant.now(clock),
                                    payload = mapOf("serverTime" to Instant.now(clock)),
                                ),
                            ),
                        ),
                    )
                    text.contains("\"resync\"") -> tableService.getTableState(tableId, principal)
                        .map { state ->
                            session.textMessage(
                                objectMapper.writeValueAsString(
                                    Ludo30xRealtimeEnvelope(
                                        type = "round_state",
                                        seq = 0L,
                                        tableId = tableId,
                                        serverTime = Instant.now(clock),
                                        payload = state,
                                    ),
                                ),
                            )
                        }
                    else -> Mono.empty()
                }
            }

            val outbound = Flux.merge(
                Flux.concat(initialSnapshot, realtimePublisher.streamForUser(tableId, principal.id).map(session::textMessage)),
                inboundResponses,
            )
            session.send(outbound)
        }.onErrorResume { session.close() }
    }
}

@Configuration
class Ludo30xWebSocketConfiguration {
    @Bean
    fun ludo30xSocketMapping(handler: Ludo30xWebSocketHandler): SimpleUrlHandlerMapping =
        SimpleUrlHandlerMapping(mapOf("/ws/ludo-30x/**" to handler), -3)
}
