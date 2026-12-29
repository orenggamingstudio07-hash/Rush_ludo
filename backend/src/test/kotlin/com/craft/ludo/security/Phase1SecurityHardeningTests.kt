package com.craft.ludo.security

import com.craft.ludo.identity.GuestSessionRepository
import com.craft.ludo.identity.IdentityService
import com.craft.ludo.identity.ValidateSessionRequest
import com.craft.ludo.operator.OperationsWalletClient
import com.craft.ludo.operator.OperatorGatewayClient
import com.craft.ludo.session.SessionBindingService
import com.craft.ludo.shared.api.DomainException
import com.craft.ludo.shared.config.AppProperties
import com.craft.ludo.shared.config.SessionProperties
import com.craft.ludo.tournament.TournamentAdminAuth
import com.craft.ludo.wallet.AdminCreditRequest
import com.craft.ludo.wallet.AdminWalletController
import com.craft.ludo.wallet.WalletOverviewResponse
import com.craft.ludo.wallet.WalletService
import org.assertj.core.api.Assertions.assertThat
import org.junit.jupiter.api.Test
import org.mockito.Mockito.mock
import org.mockito.Mockito.never
import org.mockito.Mockito.verify
import org.mockito.Mockito.`when`
import org.springframework.http.HttpStatus
import reactor.core.publisher.Mono
import reactor.test.StepVerifier
import java.math.BigDecimal
import java.time.Clock
import java.time.Instant
import java.time.ZoneOffset

class Phase1SecurityHardeningTests {
    @Test
    fun `admin wallet credit endpoint rejects unauthenticated callers via TournamentAdminAuth`() {
        val walletService = mock(WalletService::class.java)
        val adminAuth = mock(TournamentAdminAuth::class.java)
        `when`(adminAuth.requireAdmin("")).thenReturn(
            Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "Admin login required.")),
        )

        val controller = AdminWalletController(walletService, adminAuth)
        val request = AdminCreditRequest(userId = "user-1", amount = 500, reason = "test")

        StepVerifier.create(controller.creditWallet(null, request))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.UNAUTHORIZED)
            }
            .verify()

        verify(walletService, never()).adminCredit(request)
    }

    @Test
    fun `admin wallet credit endpoint delegates when admin auth succeeds`() {
        val walletService = mock(WalletService::class.java)
        val adminAuth = mock(TournamentAdminAuth::class.java)
        val request = AdminCreditRequest(userId = "user-1", amount = 500, reason = "test")
        val expected = WalletOverviewResponse(
            userId = "user-1",
            currency = "INR",
            availableBalance = 500,
            reservedBalance = 0,
            transactions = emptyList(),
        )
        `when`(adminAuth.requireAdmin("Bearer admin-tok")).thenReturn(Mono.just("admin-1"))
        `when`(walletService.adminCredit(request)).thenReturn(Mono.just(expected))

        val controller = AdminWalletController(walletService, adminAuth)

        StepVerifier.create(controller.creditWallet("Bearer admin-tok", request))
            .expectNext(expected)
            .verifyComplete()
    }

    @Test
    fun `validateExternalSession rejects unverified operator launch when no verifier is enabled`() {
        val guestRepo = mock(GuestSessionRepository::class.java)
        val walletService = mock(WalletService::class.java)
        val gatewayClient = mock(OperatorGatewayClient::class.java)
        val opsWallet = mock(OperationsWalletClient::class.java)
        val bindingService = mock(SessionBindingService::class.java)
        `when`(opsWallet.isEnabled()).thenReturn(false)
        `when`(bindingService.isEnabled()).thenReturn(false)

        val service = IdentityService(
            guestSessionRepository = guestRepo,
            walletService = walletService,
            operatorGatewayClient = gatewayClient,
            operationsWalletClient = opsWallet,
            sessionBindingService = bindingService,
            clock = Clock.fixed(Instant.parse("2026-12-29T00:00:00Z"), ZoneOffset.UTC),
            appProperties = AppProperties(session = SessionProperties(allowUnverifiedOperatorLaunch = false)),
        )

        val req = ValidateSessionRequest(
            token = "forged-token",
            partnerCode = "OP1",
            gid = "2",
            gameCode = "POTLUDO",
            username = "attacker",
        )

        StepVerifier.create(service.validateExternalSession(req))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.FORBIDDEN)
            }
            .verify()

        verify(bindingService, never()).bindLaunchSession(
            sessionToken = "forged-token",
            userId = "op1:attacker",
            displayName = "attacker",
            partnerCode = "OP1",
            gid = "2",
            gameCode = "POTLUDO",
            operatorUserId = "op1:attacker",
            currency = "INR",
            lang = "en",
            extsess = null,
            closeUrl = null,
        )
    }

    @Test
    fun `validateExternalSession does not persist session when operations wallet balance check fails`() {
        val guestRepo = mock(GuestSessionRepository::class.java)
        val walletService = mock(WalletService::class.java)
        val gatewayClient = mock(OperatorGatewayClient::class.java)
        val opsWallet = mock(OperationsWalletClient::class.java)
        val bindingService = mock(SessionBindingService::class.java)
        `when`(opsWallet.isEnabled()).thenReturn(true)
        `when`(opsWallet.getBalance("bad-tok", "OP1"))
            .thenReturn(Mono.error(DomainException(HttpStatus.UNAUTHORIZED, "ERR-0011")))

        val service = IdentityService(
            guestSessionRepository = guestRepo,
            walletService = walletService,
            operatorGatewayClient = gatewayClient,
            operationsWalletClient = opsWallet,
            sessionBindingService = bindingService,
            clock = Clock.fixed(Instant.parse("2026-12-29T00:00:00Z"), ZoneOffset.UTC),
            appProperties = AppProperties(),
        )

        val req = ValidateSessionRequest(
            token = "bad-tok",
            partnerCode = "OP1",
            gid = "2",
            gameCode = "POTLUDO",
            username = "player1",
        )

        StepVerifier.create(service.validateExternalSession(req))
            .expectErrorSatisfies { err ->
                assertThat(err).isInstanceOf(DomainException::class.java)
                assertThat((err as DomainException).status).isEqualTo(HttpStatus.UNAUTHORIZED)
            }
            .verify()

        verify(bindingService, never()).bindLaunchSession(
            sessionToken = "bad-tok",
            userId = "op1:player1",
            displayName = "player1",
            partnerCode = "OP1",
            gid = "2",
            gameCode = "POTLUDO",
            operatorUserId = "op1:player1",
            currency = "INR",
            lang = "en",
            extsess = null,
            closeUrl = null,
        )
    }
}
