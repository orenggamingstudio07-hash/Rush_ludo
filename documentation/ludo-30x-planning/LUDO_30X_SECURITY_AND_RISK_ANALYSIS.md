# LUDO 30X — Security, Financial Integrity & Compliance Analysis

## 1. Existing Rush Ludo Vulnerabilities That Must Be Fixed Before LUDO 30X

| Severity | Finding in Existing Codebase | Exact Location | Required Remediation |
| :--- | :--- | :--- | :--- |
| **CRITICAL** | Unauthenticated wallet credit endpoint allows anyone to credit arbitrary coins | `backend/.../wallet/WalletModule.kt` (`AdminWalletController.creditWallet` at `POST /api/v1/admin/credit`) | Remove endpoint or gate behind `TournamentAdminAuth` + RBAC + audit log + `X-Internal-Key`. |
| **CRITICAL** | Hardcoded weak admin credentials auto-seeded on startup (`admin@gmail.com` / `123456`) | `admin-backend/src/services/adminAuthService.js:8-12` (`DEFAULT_ADMIN`) | Require bootstrap admin password via env var/CLI only when DB is empty; force rotation & add change-password flow. |
| **HIGH** | Unverified operator session binding when `OperationsWalletClient` is disabled | `backend/.../identity/IdentityModule.kt` (`POST /api/v1/identity/session/validate`) | Require HMAC/JWT signature or mandatory `ProviderGameSdkClient.validateSession` in non-guest environments. |
| **HIGH** | Non-cryptographic PRNG (`Random.Default`) + biased dice (`BotDiceBias`) in cash matches | `backend/.../gameplay/GameplayModule.kt:1207-1213`, `BotDiceBias.kt:408, 444` | LUDO 30X must strictly use `java.security.SecureRandom` with zero outcome bias. |
| **HIGH** | Unauthenticated public round history exposes player IDs, room codes, bet/win amounts | `admin-backend/src/app.js:37`, `routes/roundsRoutes.js:6-7` | Protect `/api/v1/rounds/*` with signed operator HMAC token or API key. |
| **HIGH** | No rate limiting on admin login | `admin-backend/src/routes/adminAuthRoutes.js:6` | Add IP + account rate limiting and temporary lockout. |
| **HIGH** | Paid tournament contradiction (`PAID_ENTRY_ENABLED = true` despite `/tournament-payments/*` returning `423`) | `backend/.../tournament/TournamentModels.kt:10-12`, `TournamentController.kt:54-56` | Explicitly enforce tournament payment lock consistently across service and controller. |
| **MEDIUM** | Redis lock fail-open executes protected sections without lock if Redis throws | `backend/.../gameplay/GameplayModule.kt:1299-1307` (`AppInstanceCoordinator.withLock`) | Make LUDO 30X locks fail-closed so concurrent nodes never double-process a round. |
| **MEDIUM** | Unauthenticated debug & TURN credential endpoints | `BuildDebugController.kt` (`/api/v1/debug/build`), `GameplayModule.kt` (`/api/v1/realtime/webrtc/config`), `/api/v1/lobby/rooms` | Restrict `/debug/build` to dev profile; require `X-Session-Token` on WebRTC config & rooms. |
| **MEDIUM** | Missing admin RBAC & audit log for settings/P&L deletions | `admin-backend/` & `admin/` | Add role claims (`SUPER_ADMIN`, `OPS`, `FINANCE`, `VIEWER`) and immutable `admin_audit_logs`. |

---

## 2. LUDO 30X Security & Financial Integrity Architecture

1. **100% Server-Side Game Outcomes:**
   - Client never selects dice faces, multipliers, or winning zones. All round timers, RNG rolls, multiplier applications, and payouts run exclusively in `backend/`.
2. **Cryptographically Secure Randomness (CSPRNG):**
   - Use `java.security.SecureRandom` (non-blocking OS entropy) for dice outcomes and any random multiplier selection. Log round RNG metadata securely (never expose pre-roll seeds before round lock).
3. **Client-Side Manipulation Prevention:**
   - Validate all bet amounts as strict positive integers (`BigDecimal` / minor units `Long`, never floating-point `Double` for money) bounded by `[minBet, maxBet]` and max round exposure.
   - Enforce server-side phase check (`round.status == BETTING_OPEN && now < round.bettingEndsAt`) before accepting bets.
4. **Duplicate Bet Prevention & Concurrent Requests:**
   - Require client-generated UUID `clientRequestId` per bet submission.
   - Enforce unique MongoDB compound index `{ roundId: 1, userId: 1, clientRequestId: 1 }` plus per-user distributed lock `ludo30x:lock:bet:<roundId>:<userId>` so parallel taps cannot exceed max exposure or double-debit.
5. **Idempotent Wallet Transactions & Atomic Settlement:**
   - Debit stake atomically before confirming the bet (`ROOM_RESERVATION` / `LUDO30X_BET` with unique `idempotency_keys`).
   - Execute settlement inside `ReactiveMongoTransactionManager` (`TransactionalOperator`) guarded by `@Version` optimistic locking on `ludo30x_rounds` (`SETTLING -> SETTLED`).
   - Use a persistent **Transactional Outbox (`ludo30x_credit_outbox`)** for external operator credits (`OperationsWalletClient` / `ProviderGameSdkClient`) so transient 5xx/timeouts retry automatically with the exact same `tranId` without losing payouts or corrupting local ledger state.
6. **Reconnection & Session Security:**
   - Replace long-lived `?sessionToken=...` query parameters in WebSocket/SSE URLs with short-lived single-use WS tickets (`30s` TTL) to prevent token leakage in reverse proxy logs.
   - On reconnect, `GET /api/v1/ludo-30x/tables/{tableId}/state` restores full round state, server countdown, active user bets, and settled wallet balance.
7. **Audit Logs & Admin Authorization:**
   - Enforce RBAC in both `admin-backend/` and `backend/` (`VIEWER` cannot change multiplier config or trigger outbox retries; `OPS` cannot alter financial payouts without `FINANCE`/`SUPER_ADMIN`).
   - Record before/after diffs, actor ID, timestamp, IP, and reason in `admin_audit_logs` for every config change, player suspension, or manual adjustment.

---

## 3. Regulatory & Compliance Questions (Must Resolve Before Real-Money Deployment)

1. **Skill vs. Chance Classification:** Traditional Ludo is often argued as a game of skill in certain Indian jurisdictions, whereas a fixed-odds / multiplier-tile casino game (LUDO 30X) is typically classified as a **game of chance / wagering**. Legal counsel must confirm permissible jurisdictions and licensing requirements.
2. **RNG Certification:** Does target licensing or operator onboarding require third-party lab certification (e.g., GLI / iTech Labs / BMM) of the `SecureRandom` dice and multiplier distribution?
3. **GST / TDS / Platform Rake Accounting:** Under applicable tax rules (e.g., India 28% GST on entry/deposit or 30% TDS on net winnings), what exact fields must `wallet_transactions`, `ludo30x_bets`, and operator credit-transfer APIs record?
4. **Geofencing & Responsible Gaming Controls:** Are IP/GPS state blocklists, daily bet/loss limits, self-exclusion, and session timeout reminders required for players?
5. **KYC & AML Thresholds:** Does the external operator (`OperationsWalletClient` / `ProviderGameSdkClient`) own 100% of KYC/AML/withdrawal compliance, or must LUDO 30X enforce player verification flags?
6. **Round-Cancel / Server-Crash Refund Policy:** If the server crashes mid-roll after `BETTING_LOCKED`, must incomplete rounds automatically void and refund all active bets after `N` seconds?
