# LUDO 30X – Phase 5 Final Verification Report (Guest / Local-Coin Backend Audit)

**Date:** 2026-12-30  
**Scope:** Independent final verification of Phase 5 Guest / Local-Coin Wallet, Betting API, Auto Roll, Settlement Concurrency/Crash Recovery, Operator Settlement Isolation, and Traditional Rush Ludo Regression.  
**Default Safety Flags Verified:** `app.ludo30x.enabled=false`, `app.ludo30x.operator-settlement-enabled=false`, `app.ludo30x.operator-game-id=` (empty / `null` in seeded config).

---

## Summary Table (16 Required Sections)

| # | Audit Area | Status | Key Evidence |
| --- | --- | --- | --- |
| 1 | Guest / Local-Coin Authentication | **PASS** | `Ludo30xPhase5FinalAuditHttpTests`, `IdentityModule.kt`, `Ludo30xWalletService.kt` |
| 2 | Wallet Debit Verification | **PASS** | `Ludo30xPhase5IntegrationTests`, `Ludo30xPhase5FinalAuditHttpTests`, `Ludo30xPhase5BettingSettlementTests` |
| 3 | Wallet Payout Verification | **PASS** | `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5IntegrationTests` |
| 4 | Refund & Pre-Roll Void Verification | **PASS** | `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5IntegrationTests` |
| 5 | Combined 300,000 Payout Cap | **PASS** | `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5IntegrationTests` |
| 6 | Theoretical RTP Verification | **PASS** | `Ludo30xPhase4EngineTests`, `Ludo30xPhase5BettingSettlementTests` |
| 7 | Betting & Control REST API Endpoints (9 endpoints + WS ticket) | **PASS** | `Ludo30xPhase5FinalAuditHttpTests` (`WebTestClient` + `ReactorNettyWebSocketClient`) |
| 8 | API Security & Ownership Controls | **PASS** | `Ludo30xPhase5FinalAuditHttpTests`, `Ludo30xPhase4EngineTests` |
| 9 | Auto Roll Execution & Stop Rules | **PASS** | `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5IntegrationTests`, `Ludo30xPhase5FinalAuditHttpTests` |
| 10 | Settlement Concurrency & Crash Recovery | **PASS** | `Ludo30xPhase5IntegrationTests`, `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5FinalAuditHttpTests` |
| 11 | Operator Settlement Isolation (`Q4`) | **PASS** (`Q4` external `BLOCKED` by policy) | Static grep across `ludo30x/*.kt`, `application.yml`, `Ludo30xPhase5BettingSettlementTests`, `Ludo30xPhase5FinalAuditHttpTests` |
| 12 | Traditional Rush Ludo Regression | **PASS** (1 pre-existing unrelated failure) | Full Gradle run: `210` total, `203` passed, `1` pre-existing `BotDiceParityTests`, `6` skipped `TournamentIntegrationTests` |
| 13 | Exact Test Counts | **PASS** | Verified from `backend/build/test-results/test/TEST-*.xml` |
| 14 | Audit Defect & Files Modified | **PASS** | 1 bug fixed (`Ludo30xAutoRollService.kt` eager `switchIfEmpty`), 2 test files expanded/added |
| 15 | Remaining Defects & Blockers | Documented | `Q4` operator `ttype` contract remains `BLOCKED` externally; minor non-critical items noted below |
| 16 | Final Readiness Decision | **READY FOR PHASE 6** | All critical Guest / Local-Coin wallet, betting, settlement, idempotency, and API security checks passed (`36 / 36` LUDO 30X tests pass) |

---

## 1. Guest / Local-Coin Authentication Result — **PASS**

- **Supported principal type:** Guest / Local-Coin `GuestSessionDocument` sessions (where `operatorId`, `operatorUserId`, `operatorToken`, and `partnerCode` are `null`) pass `SessionPrincipalResolver.requireUser(sessionToken)` and `Ludo30xWalletService.assertLocalCoinModeAllowed(principal, config)` even when `config.operatorGameId == null` and `config.operatorSettlementEnabled == false`.
- **Rejected principal & session types:**
  - Missing `X-Session-Token` header returns `400 BAD_REQUEST` (Spring WebFlux `@RequestHeader("X-Session-Token")` required header enforcement).
  - Unknown or invalid `X-Session-Token` returns `401 UNAUTHORIZED`.
  - Expired `GuestSessionDocument` (`expiresAt <= now`) returns `401 UNAUTHORIZED`.
  - Operator-bound principals (`operatorId` / `operatorUserId` present on session or `SessionBindingService` external mapping) are rejected with `423 LOCKED` when `operatorSettlementEnabled == false`, or `503 SERVICE_UNAVAILABLE` if `operatorGameId == null`, or `423 LOCKED` pending `Q4` provider `ttype` confirmation.
- **Cross-user ownership:** Verified over HTTP in `Ludo30xPhase5FinalAuditHttpTests`: Player B cannot read Player A's `/api/v1/ludo-30x/history` or stop Player A's Auto Roll plan via `/tables/main/auto-roll/stop`.
- **Executed evidence:** `Ludo30xPhase5FinalAuditHttpTests` (`authentication matrix...`, `http endpoints enforce exact balance...`), `Ludo30xPhase5BettingSettlementTests` (`wallet service blocks operator-bound accounts...`).

---

## 2. Wallet Debit Verification — **PASS**

- **Atomic debit & rollback:** Implemented in `Ludo30xWalletService.debitAvailableBalanceInTx` using conditional `mongoTemplate.findAndModify(..., upsert(false))` with criteria `userId == X` and `availableBalance >= totalStakeCoins`, inside a MongoDB `TransactionalOperator` transaction alongside `claimIdempotencyInTx("l30x:bet", ...)` and `LUDO30X_BET` ledger creation.
- **Checks passed against real MongoDB Atlas replica-set & unit suites:**
  - Valid bet debit & exact integer `Long` arithmetic (`LUDO30X_BET` ledger recorded once).
  - Exact balance debit (`availableBalance == 500L` with stake `500L` -> final balance `0L`, verified via HTTP `POST /bets`).
  - Insufficient balance (`5L` available vs `10L` stake) -> `402 PAYMENT_REQUIRED`, zero duplicate `wallet_accounts` created (`upsert=false`), balance untouched (`5L`).
  - Multiple color selections & multiple bets in the same round enforcing cumulative limits (`10,000` per color and `25,000` total per round -> `400 BAD_REQUEST` when exceeded).
  - 20 parallel concurrent duplicate `clientRequestId` threads (`Ludo30xPhase5IntegrationTests`) and repeated HTTP timeout-retry `POST /bets` (`Ludo30xPhase5FinalAuditHttpTests`) debit the wallet **exactly once** and return the idempotent `Ludo30xBetReceipt`.
  - Transaction rollback when projected table exposure exceeds `maxTableExposureCoins = 5,000,000L` (`409 CONFLICT`) leaves wallet balance and round `colorTotalsCoins` completely unchanged.
  - Redis lock contention and fail-closed `503 SERVICE_UNAVAILABLE` when `requireRedisLock=true` verified in `Ludo30xPhase4EngineTests` and `Ludo30xPhase5BettingSettlementTests`.

---

## 3. Wallet Payout Verification — **PASS**

Verified across all Model 1 multiplier tiers in `Ludo30xMultiplierEngine.evaluateBetSlip` and MongoDB transactional settlement (`Ludo30xSettlementService`):
- **Crown `30.0x` (`CROWN_30X`, `300_000 bps`):** `1,000` stake -> `30,000` gross payout, `+29,000` net profit, `LUDO30X_PAYOUT`.
- **Direct Win `2.0x` (`DIRECT_2_0X`, `20_000 bps`):** `1,000` stake -> `2,000` gross payout, `+1,000` net profit, `LUDO30X_PAYOUT`.
- **Adjacent `1.1x` (`VERT_GREEN_1_1X` / `HORIZ_1_1X`, `11_000 bps`):** `1,000` stake -> `1,100` gross payout, `+100` net profit, `LUDO30X_PAYOUT`.
- **Partial `0.9x` (`HORIZ_0_9X`, `9_000 bps`):** `1,000` stake -> `900` gross payout, `-100` net profit, `LUDO30X_PARTIAL_PAYOUT`.
- **Partial `0.5x` (`HORIZ_0_5X`, `5_000 bps`):** `1,000` stake -> `500` gross payout, `-500` net profit, `LUDO30X_PARTIAL_PAYOUT`.
- **Zero payout `0.0x` (`OPPOSITE_LOSS` / blank / miss, `0 bps`):** `1,000` stake -> `0` gross payout, `-1,000` net profit, `walletTransactionType == null`, **no credit or ledger row emitted**.
- All calculations use `Long` integer coins and `Int` basis points with idempotency key `"l30x:settle:${bet.id}"`.

---

## 4. Refund & Pre-Roll Void Verification — **PASS**

- **Gold Star `1.0x` (`VERT_STAR_REFUND`, `10_000 bps`, `Q3`):** `100` coin stake returns `100` coins gross payout (`netProfitCoins = 0L`, `LUDO30X_REFUND`), not additional profit above the stake.
- **Pre-roll void refund (`LUDO30X_VOID_REFUND`):** Verified on locked round without dice outcome (`Ludo30xPhase5IntegrationTests`); credits exact `totalStakeCoins` back once with idempotency `"l30x:void:${bet.id}"` and `status = VOID_REFUNDED`. Repeat `voidRoundBets` execution performs zero duplicate credits.

---

## 5. Combined Payout Cap Verification — **PASS**

Verified deterministic Hamilton / Largest-Remainder integer cap allocation at `maxPayoutPerBetCoins = 300,000L` (`Ludo30xPhase5BettingSettlementTests` & `Ludo30xPhase5IntegrationTests`):
- Exact boundary (`10,000` stake * `30.0x` = `300,000`): `capApplied = false`, `cappedAmountCoins = 0`, `totalPayoutCoins = 300,000`.
- Multi-color exceeded (`{10,000 RED, 10,000 GREEN, 5,000 BLUE}` on `RED + (6,6)` -> raw `330,000`): capped at `300,000` (`cappedAmountCoins = 30,000`), allocations `{272,727, 18,182, 9,091}` summing to exact `300,000`.
- Four-color slip (`{10k RED, 5k GREEN, 4k BLUE, 3k YELLOW}` on `RED + (6,6)` -> raw `318,000` since `YELLOW` is opposite `0.0x`): `capApplied = true`, `cappedAmountCoins = 18,000`, total allocated `300,000`.
- Equal-remainder tie-breaking (`{10k RED, 7.5k GREEN, 7.5k BLUE}`): deterministic order `(-remainder, -rawPayoutCoins, color.ordinal)` yields identical allocations `{RED=272,727, GREEN=13,637, BLUE=13,636}` regardless of input permutation order.
- All audit fields (`rawPayoutCoins`, `allocatedPayoutCoins`, `uncappedTotalPayoutCoins`, `capApplied`, `cappedAmountCoins`, `totalPayoutCoins`) are persisted on settled `ludo30x_bets` documents.

---

## 6. Theoretical RTP Verification — **PASS**

Exhaustive `4 x 6 x 6 = 144`-state Model 1 checks executed in `Ludo30xPhase4EngineTests` and `Ludo30xPhase5BettingSettlementTests`:
- Single color (`RED 10,000`): **95.3472%** across all 4 zone colors identically.
- Equal 4-color spread (`6,250 x 4`): **95.3472%** (cap never triggered).
- Capped asymmetric multi-color `{10,000 RED, 7,500 GREEN, 7,500 BLUE}`: **94.5139%**.
- Capped multi-color `{10,000 RED, 10,000 GREEN, 5,000 BLUE}`: **93.9583%**.

---

## 7. Betting & Control API Endpoints Verification — **PASS**

Verified end-to-end over real HTTP (`WebTestClient` on random Netty port) and WebSocket (`ReactorNettyWebSocketClient`) in `Ludo30xPhase5FinalAuditHttpTests`:

| Method & Endpoint | Observed HTTP Status | Verified Behavior |
| --- | --- | --- |
| `GET /api/v1/ludo-30x/config` | `200 OK` | Returns `Ludo30xConfigView` (`enabled=false`, `operatorSettlementEnabled=false` by default) |
| `POST /api/v1/ludo-30x/tables/{tableId}/join` | `503` (disabled) / `200 OK` (enabled) | Joins table, upserts participant, ticks round, returns hydrated state + balance |
| `POST /api/v1/ludo-30x/tables/{tableId}/leave` | `204 NO_CONTENT` | Removes participant and stops active Auto Roll (`STOPPED_USER`) |
| `GET /api/v1/ludo-30x/tables/{tableId}/state` | `200 OK` | Returns `tableId`, round view, player list, user bets, Auto Roll, `walletBalance` |
| `POST /api/v1/ludo-30x/rounds/{roundId}/bets` | `503` (disabled existing round) / `404` (unknown round) / `400` / `402` / `409` / `423` / `201 CREATED` | Validates deadline, chips, cumulative limits, idempotency; returns `Ludo30xBetReceipt` |
| `POST /api/v1/ludo-30x/tables/{tableId}/auto-roll/start` | `503` (disabled) / `409` (active exists) / `423` (op session) / `201 CREATED` | Creates persistent `ACTIVE` Auto Roll starting from `latestRound + 1` |
| `POST /api/v1/ludo-30x/tables/{tableId}/auto-roll/stop` | `200 OK` | Stops own `ACTIVE` plan; returns `{stopped: false}` for non-owner |
| `GET /api/v1/ludo-30x/history?page=1&limit=20` | `200 OK` | Returns paginated bets strictly scoped to authenticated principal |
| `POST /api/v1/identity/ws-ticket` | `200 OK` | Issues `wst_*` single-use ticket (`30s` TTL); WS `/ws/ludo-30x/tables/main?ticket=...` delivers `round_state` once and rejects replay |

---

## 8. API Security Verification — **PASS**

- Server session principal (`SessionPrincipalResolver`) is authoritative across all endpoints.
- Submitting spoofed JSON keys (`userId`, `winningZone`, `dice1`, `dice2`, `totalPayout`) in `POST /bets` does not affect target userId or calculated payout (`Ludo30xPhase5FinalAuditHttpTests`).
- Expired `bettingEndsAt` returns `409 CONFLICT` (betting deadline cannot be bypassed).
- WebSocket ticket expiration, disabled-table WS block, expired-session WS block, invalid table path close, and single-use ticket replay rejection verified in `Ludo30xPhase4EngineTests` and `Ludo30xPhase5FinalAuditHttpTests`.

---

## 9. Auto Roll Verification — **PASS**

- Supported presets `5`, `10`, `20`, and `null` (unlimited capped at `maxRoundsCap = 500`) verified (`Ludo30xPhase5BettingSettlementTests`).
- Strictly next-round activation (`startFromRoundNumber = currentRound + 1`) and skipping current round verified in both unit tests and MongoDB integration (`Ludo30xPhase5IntegrationTests`).
- Duplicate `startAutoRoll` conflict (`409 CONFLICT`) verified not to perform eager extra inserts after fixing the `switchIfEmpty(Mono.defer { ... })` defect in `Ludo30xAutoRollService.kt`.
- Re-execution on the same round prevented by deterministic `clientRequestId = "ar_${plan.id}_rnd_${round.roundNumber}"` + atomic `lastExecutedRoundNumber < roundNumber` guard (`Ludo30xPhase5IntegrationTests`).
- `stopOnCrown`, `stopOnWinAmountCoins`, `stopLossLimitCoins`, `remainingRounds == 0 -> COMPLETED`, and `STOPPED_TABLE_DISABLED` verified in unit tests; `/leave -> STOPPED_USER` verified over HTTP in `Ludo30xPhase5FinalAuditHttpTests`.
- Locked-round execution guard (`status != BETTING_OPEN` skips safely) verified in `Ludo30xAutoRollService.executeForOpenedRound`.

---

## 10. Settlement Concurrency & Recovery Verification — **PASS**

- **6 concurrent settlement workers** competing on the same `SETTLING` round credited `P1` (`300,000` capped) and `P2` (`0` loss) **exactly once** with zero `PLACED` bets remaining (`Ludo30xPhase5IntegrationTests`).
- **Mid-round post-roll crash recovery:** Settling `betA` first and then running `settleRoundBets` resumed and settled `betB` only, without double-paying `betA` (`Ludo30xPhase5IntegrationTests`).
- **Pre-roll void recovery & idempotency:** Voiding a stalled `BETTING_LOCKED` round without dice refunded `500` coins once (`LUDO30X_VOID_REFUND`), and re-running `voidRoundBets` remained a safe no-op.
- **Scheduler state-machine protection:** Confirmed `Ludo30xRoundScheduler` refuses `SETTLING -> RESULT` and `RESULT -> COMPLETED` while any `PLACED` bet remains (`Ludo30xPhase5BettingSettlementTests`), and advances a live HTTP round cleanly through `BETTING_OPEN -> BETTING_LOCKED -> ROLLING -> SETTLING -> RESULT` (`Ludo30xPhase5FinalAuditHttpTests`).

---

## 11. Operator Settlement Isolation — **PASS**

- Static code scan across `backend/src/main/kotlin/com/craft/ludo/ludo30x/*.kt`: **zero references/imports/calls** to `OperationsWalletClient`, `OperatorGatewayClient`, or `ProviderGameSdkClient` (only a KDoc comment in `Ludo30xWalletService.kt` lines 33–34 noting intentional absence).
- Default configuration in `backend/src/main/resources/application.yml` verified:
  - `app.ludo30x.enabled: ${APP_LUDO30X_ENABLED:false}`
  - `app.ludo30x.operator-game-id: ${APP_LUDO30X_GAME_ID:}`
  - `app.ludo30x.operator-settlement-enabled: ${APP_LUDO30X_OPERATOR_SETTLEMENT_ENABLED:false}`
- `Ludo30xSettlementService.processOutboxCycle()` verified dormant (`returns 0`, zero outbox queries/dispatches) when `operatorSettlementEnabled=false` or `operatorGameId=null` (`Ludo30xPhase5BettingSettlementTests`).

---

## 12. Traditional Rush Ludo Regression Result — **PASS (1 Pre-Existing Unrelated Failure)**

- All traditional gameplay, matchmaking, wallet, tournament auth/bracket, operator client unit tests, provider failure tests, and security hardening tests ran against the final build:
  - Traditional Ludo & shared modules: **167 passed**, **1 pre-existing failure** (`BotDiceParityTests.kill favor percentages mirror the offline board(): expected <0.0> but was <55.0>` — already present prior to Phase 5), **6 skipped** (`TournamentIntegrationTests`, opt-in gated).
- `git status --short` and `git diff --stat` confirm:
  - Zero edits to `frontend/`, `admin/`, `admin-backend/`, or Rush Ludo gameplay/tournament/identity/operator code.
  - Only shared files touched: `WalletModule.kt` (`+10/-1`: 5 `LUDO30X_*` `WalletTransactionType` values + `AVAILABLE_CREDIT` account side) and `application.yml` (`+17/-1`: `app.ludo30x` safe defaults).
- Disposable integration DBs (`ludo30x_compat_*`, `ludo30x_p5test_*`, `ludo30x_p5audit_*`) were verified at `@BeforeAll` and dropped in `@AfterAll`; live `RushLudo` database was never modified.

---

## 13. Exact Test Counts (Post-Final-Edit Execution)

Command executed in `e:\Ludo\backend` with `RUN_LUDO30X_DB_INTEGRATION=true`:
`.\gradlew.bat compileKotlin compileTestKotlin test --rerun-tasks --no-daemon --info`

- **Total Tests Executed:** `210` (`204` active + `6` opt-in skipped)
- **Total Passed:** `203`
- **Total Failed:** `1` (pre-existing `BotDiceParityTests`; **0 failures across all LUDO 30X tests**)
- **Total Skipped:** `6` (`TournamentIntegrationTests`, opt-in env-gated)

### LUDO 30X Test Breakdown (`36 / 36` Passing, `0` Failed, `0` Skipped)

| Test Suite | Tests | Passed | Failed | Skipped |
| --- | ---: | ---: | ---: | ---: |
| `Ludo30xPhase3DataLayerTests` | 8 | 8 | 0 | 0 |
| `Ludo30xMongoCompatibilityIntegrationTests` | 1 | 1 | 0 | 0 |
| `Ludo30xPhase4EngineTests` | 9 | 9 | 0 | 0 |
| `Ludo30xPhase5BettingSettlementTests` | 10 | 10 | 0 | 0 |
| `Ludo30xPhase5IntegrationTests` | 4 | 4 | 0 | 0 |
| `Ludo30xPhase5FinalAuditHttpTests` | 4 | 4 | 0 | 0 |
| **LUDO 30X Subtotal** | **36** | **36** | **0** | **0** |

### Other Regression Suites (`174` total: `167` passed, `1` pre-existing failure, `6` skipped)

- `BotDiceBiasTests` (`34/34`), `BotScoreDumpTest` (`1/1`), `SuperiorBotEngineTests` (`20/20`), `BotDisplayNameTests` (`4/4`), `BotMoveStrategyTests` (`3/3`), `ForcedAutoMoveTests` (`6/6`), `GameLevelMatchmakingTests` (`4/4`), `HouseWinAbandonTests` (`7/7`), `MatchRealtimeServiceTests` (`2/2`), `MatchSnapshotSerializationTests` (`1/1`), `MissedTurnAutoLeaveTests` (`5/5`), `MultiOperatorLobbyFixTests` (`8/8`), `OnlineRoomStartDueTests` (`15/15`), `PrivateRoomLifecycleTests` (`6/6`), `PublicPvpThresholdTests` (`3/3`), `SameSourceProtectionTests` (`8/8`), `SingleTokenCaptureTests` (`2/2`), `TournamentRankingTests` (`2/2`), `TwoPlayerDiagonalSeatTests` (`3/3`), `TwoPlayerForfeitTests` (`4/4`), `OperationsWalletCreditTransferTests` (`1/1`), `ProviderSessionFailureTests` (`3/3`), `Phase1SecurityHardeningTests` (`4/4`), `TournamentAdminAuthTests` (`4/4`), `TournamentBracketTests` (`6/6`), `WalletEntryFeeStatementTests` (`2/2`), `WalletPayoutCalculationTests` (`6/6`) — all passed.
- `BotDiceParityTests`: `3` passed, `1` pre-existing failure (`kill favor percentages mirror the offline board`).
- `TournamentIntegrationTests`: `6` skipped (opt-in env var not set).

---

## 14. Files Modified / Added During This Audit

1. **Bug fix (1 line block wrapped in `Mono.defer`):**
   - `backend/src/main/kotlin/com/craft/ludo/ludo30x/Ludo30xAutoRollService.kt`: Wrapped `autoRollRepository.save(plan)` inside `.switchIfEmpty(Mono.defer { ... })` so an already-`ACTIVE` Auto Roll plan no longer triggers an eager duplicate save assembly before conflict detection.
2. **Audit test coverage added:**
   - `backend/src/test/kotlin/com/craft/ludo/ludo30x/Ludo30xPhase5BettingSettlementTests.kt`: Added explicit assertions for all Model 1 outcomes (`30.0x`, `2.0x`, `1.1x`, `1.0x`, `0.9x`, `0.5x`, `0.0x`), exact `300,000` cap boundary, 4-color distinct remainder allocation, Auto Roll `10`/`20`/`unlimited 500` presets, eager-save guard verification, stop conditions (`stopOnCrown`, `stopOnWinAmountCoins`, `stopLossLimitCoins`, `COMPLETED`, `STOPPED_TABLE_DISABLED`), and `requireRedisLock=true` strict `503`.
   - `backend/src/test/kotlin/com/craft/ludo/ludo30x/Ludo30xPhase5FinalAuditHttpTests.kt`: Added full-stack HTTP (`WebTestClient`) + Netty WebSocket + disposable MongoDB Atlas verification for all 9 REST endpoints, auth error matrix, disabled-table `503`, cumulative caps, exact balance debit, timeout-retry idempotency, cross-user security, `/leave` stopping Auto Roll, `RoundScheduler` end-to-end settlement, and WS single-use ticket replay protection.
3. **Verification report:**
   - `documentation/ludo-30x-planning/LUDO_30X_PHASE5_FINAL_VERIFICATION_REPORT.md` (this report).

---

## 15. Remaining Defects, Limitations & Blockers

- **External Operator Real-Money Settlement (`Q4` — `BLOCKED` by policy/dependency):** Intentionally disabled (`operator-settlement-enabled=false`, `operatorGameId=""`). Cannot be activated until written provider `ttype` mapping and authorized `operatorGameId` are provided.
- **Multi-instance WebSocket fan-out (Phase 9 scope):** `Ludo30xRealtimePublisher` uses per-instance Reactor `Sinks.Many`; cross-instance Redis Pub/Sub fan-out is out of Phase 5 scope (keep single-instance or add Redis Pub/Sub prior to horizontal scaling).
- **Non-critical API nuances (documented):**
  - `POST /api/v1/ludo-30x/rounds/{nonExistentRoundId}/bets` resolves round `tableId` before loading table config, so a nonexistent `roundId` returns `404 NOT_FOUND` rather than `503 SERVICE_UNAVAILABLE` even when `app.ludo30x.enabled=false` (persisted rounds return `503`).
  - `GET /api/v1/ludo-30x/history` returns `walletBalance = 0L` placeholder in `Ludo30xBetReceipt` items rather than querying wallet balance per historical bet row; live balance is served by `GET /state`, `POST /join`, `POST /bets`, and `balance_updated` WS events.
- **Pre-existing traditional Ludo test failure:** `BotDiceParityTests.kill favor percentages mirror the offline board()` fails independently of LUDO 30X (`BOT_KILL_FAVOR_2P` expected `0.0` vs `55.0`).

---

## 16. Final Readiness Decision

### **READY FOR PHASE 6**

All critical Guest / Local-Coin wallet, atomic debit, settlement, void/refund, Payout Cap (`300,000`), Model 1 RTP (`95.3472%`), Auto Roll, idempotency, REST/WebSocket API security, and operator-isolation checks **PASS** (`36 / 36` LUDO 30X unit, HTTP, WebSocket, and MongoDB replica-set tests passing), with traditional Rush Ludo unaffected. Phase 6 (Player Frontend UI integration in Guest / Local-Coin mode) may proceed upon explicit approval.
