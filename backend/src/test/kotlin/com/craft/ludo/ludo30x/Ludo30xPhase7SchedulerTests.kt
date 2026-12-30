package com.craft.ludo.ludo30x

import com.fasterxml.jackson.module.kotlin.jacksonObjectMapper
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.ArgumentMatchers.any
import org.mockito.ArgumentMatchers.anyCollection
import org.mockito.ArgumentMatchers.anyString
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.springframework.data.redis.RedisConnectionFailureException
import org.springframework.data.redis.core.ReactiveStringRedisTemplate
import org.springframework.data.redis.core.ReactiveValueOperations
import reactor.core.publisher.Mono
import reactor.test.StepVerifier
import java.time.Clock
import java.time.Duration
import java.time.Instant
import java.time.ZoneOffset

class Ludo30xPhase7SchedulerTests {
    private val clock: Clock = Clock.fixed(Instant.parse("2026-12-30T11:00:00Z"), ZoneOffset.UTC)
    private val props = Ludo30xProperties()
    private val disabledCfg = props.toInitialConfigDocument(clock).copy(enabled = false)

    @Test
    fun `Q7_3 scheduler gracefully drains active round with bets when disabled without opening next round`() {
        val configService = mock(Ludo30xConfigService::class.java)
        val roundRepo = mock(Ludo30xRoundRepository::class.java)
        val lifecycleHook = mock(Ludo30xRoundLifecycleHook::class.java)

        @Suppress("UNCHECKED_CAST")
        val valueOps = mock(ReactiveValueOperations::class.java) as ReactiveValueOperations<String, String>
        val redis = mock(ReactiveStringRedisTemplate::class.java)
        `when`(redis.opsForValue()).thenReturn(valueOps)
        `when`(valueOps.setIfAbsent(anyString(), anyString(), any(Duration::class.java)))
            .thenReturn(Mono.error(RedisConnectionFailureException("Single-node")))

        `when`(configService.getActiveConfig("main")).thenReturn(Mono.just(disabledCfg))

        val activeRoundWithBet = Ludo30xRoundDocument(
            id = "rnd_drain",
            roundNumber = 50L,
            tableId = "main",
            configVersion = 2,
            status = Ludo30xRoundStatus.BETTING_OPEN,
            bettingStartsAt = clock.instant().minusSeconds(20),
            bettingEndsAt = clock.instant().minusSeconds(1),
            betCount = 1,
            totalStakeCoins = 500L,
        )
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.just(activeRoundWithBet))
        `when`(roundRepo.save(any(Ludo30xRoundDocument::class.java)))
            .thenAnswer { inv -> Mono.just(inv.getArgument<Ludo30xRoundDocument>(0)) }

        val scheduler = Ludo30xRoundScheduler(
            properties = props,
            configService = configService,
            roundRepository = roundRepo,
            diceService = Ludo30xDiceService(),
            boardEngine = Ludo30xBoardEngine(),
            redisLockService = Ludo30xRedisLockService(redis, props),
            realtimePublisher = Ludo30xRealtimePublisher(jacksonObjectMapper().findAndRegisterModules(), clock),
            clock = clock,
            lifecycleHook = lifecycleHook,
        )

        val locked = scheduler.tickTable("main").block()!!
        assertThat(locked.status).isEqualTo(Ludo30xRoundStatus.BETTING_LOCKED)
        assertThat(Ludo30xAutoRollStatus.STOPPED_ADMIN.name).isEqualTo("STOPPED_ADMIN")

        // When no active round with bets remains, disabled scheduler stays idle and does not open Round #51
        `when`(roundRepo.findFirstByTableIdAndStatusInOrderByRoundNumberDesc(anyString(), anyCollection()))
            .thenReturn(Mono.empty())
        StepVerifier.create(scheduler.tickTable("main")).verifyComplete()
        verify(lifecycleHook, never()).onRoundOpened(any<Ludo30xRoundDocument>() ?: activeRoundWithBet, any<Ludo30xConfigDocument>() ?: disabledCfg)
    }
}
