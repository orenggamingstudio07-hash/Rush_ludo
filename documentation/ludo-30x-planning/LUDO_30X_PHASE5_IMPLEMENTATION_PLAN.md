# LUDO 30X — Phase 5 Finalized Implementation Plan

**Review Status:** Business Rules `Q1, Q2, Q3, Q5, Q6` + Technical Concerns Finalized · **`Q4` External Operator `ttype` Marked `BLOCKED`** · Zero Source Code Modified  
**Checklist:** [LUDO_30X_PHASE5_FINAL_APPROVAL_CHECKLIST.md](./LUDO_30X_PHASE5_FINAL_APPROVAL_CHECKLIST.md)

---

## 1. Existing Contracts Verified Before Designing Phase 5

| Existing Component | Verified Behavior & Constraints | Reuse / Safety Decision |
| :--- | :--- | :--- |
| **`WalletService`** ([WalletModule.kt](../../backend/src/main/kotlin/com/craft/ludo/wallet/WalletModule.kt)) | `Long` coin balances; `ReactiveMongoTransactionManager`; `IdempotencyKeyDocument`. Caveats found: negative `adjustBalances` uses `.upsert(true)` on unindexed `userId`, and external payout credit runs outside tx with error-swallowing logs. | Reuse collections & `TransactionalOperator`; add 5 `LUDO30X_*` `WalletTransactionType` enum values cleanly; write dedicated `Ludo30xWalletService` using **`upsert(false)`** for debits and transactional per-bet outbox writes. |
| **`OperationsWalletClient` / `OperatorGatewayClient` / `ProviderGameSdkClient`** | OpType `2051`/`2052` with `tranid` retry on `502`/timeout/`ERR-0020..21`; `OperatorGatewayClient` defaults `gameId = 2` (`POTLUDO`). | Keep external settlement **disabled (`operatorSettlementEnabled=false`)** and **`ttype` mapping `BLOCKED` (`Q4`)** pending written contract + assigned `operatorGameId`. |
| **Phase 3 & 4 LUDO 30X Layer** | Models, validator, 7 collections, 18 indexes, fail-closed `Ludo30xRedisLockService`, `Ludo30xConfigService`, `SecureRandom` `Ludo30xDiceService`, Model 1 `Ludo30xBoardEngine`, `Ludo30xRoundScheduler`, `Ludo30xController`, WS handler. | Reuse all Phase 3–4 modules cleanly; add `countByRoundIdAndStatus` + conditional round phase transitions + crash-recovery split (`SETTLING` resume vs pre-roll `VOIDED`); implement `Ludo30xRoundLifecycleHook`. |

---

## 2. Finalized Decisions (`Q1–Q6`) & Provider Dependency

- **Q1 (`maxPayoutPerBetCoins = 300_000L` & Deterministic Cap Allocation):** Applies to the **combined gross payout of one bet slip** across all color selections. When `uncappedTotalPayoutCoins > 300_000L`, preserve per-selection `rawPayoutCoins` + slip audit totals (`uncappedTotalPayoutCoins`, `capApplied`, `cappedAmountCoins`) and allocate using **Largest-Remainder (Hamilton) integer apportionment** with deterministic sort `(-rem_i, -raw_i, color.ordinal)`. Recalculated single-slip RTP spans **`93.9583%` – `95.3472%`** (house edge **`4.6528%` – `6.0417%`**) with Model 1 probabilities **unmodified**.
- **Q2 (Stakes & Chips):** Stakes allowed in **multiples of 10 coins (`stake % 10 == 0`)**, using only configured chip denominations (`[10, 50, 100, 500, 1000, 5000]`), within `[minBetCoins=10, maxBetPerColorCoins=10_000]` and per-round `[<= 25_000]` validated server-side.
- **Q3 (Gold Star `1.0x`):** Gross return of the original stake, **including the stake itself** (`grossPayoutCoins = stakeCoins`, `netProfitCoins = 0`).
- **Q4 (Operator `ttype` Mapping & External Settlement):** **`BLOCKED`** pending written confirmation from operator/provider contract + assigned `operatorGameId`. Keep `operatorSettlementEnabled = false`.
- **Q5 (Auto Roll Start Round):** Starts strictly from the **next eligible betting round (`roundNumber >= startFromRoundNumber`)** after activation (never bets immediately on an already-open round).
- **Q6 (Concurrent Per-Bet Settlement & Round Completion):** Settle **each bet in an independent atomic MongoDB transaction** (`l30x:settle:${bet.id}` + conditional `status == PLACED -> SETTLED`). Transition `ludo30x_rounds` (`SETTLING -> RESULT -> COMPLETED`) via conditional `findAndModify` **only after `countByRoundIdAndStatus(roundId, PLACED) == 0L`**. Post-roll crashes resume remaining `PLACED` bets cleanly; pre-roll crashes refund via `VOID_REFUNDED`.

---

## 3. Detailed Sequential Implementation Order (Upon Approval)

1. **Step 5.1 — Additive Model, Ledger & Repository Foundations:**
   - Extend `WalletTransactionType` in `WalletModule.kt` with `LUDO30X_BET`, `LUDO30X_PAYOUT`, `LUDO30X_PARTIAL_PAYOUT`, `LUDO30X_REFUND`, `LUDO30X_VOID_REFUND` + `accountSide = "AVAILABLE_CREDIT"`.
   - Extend `Ludo30xModels.kt` cleanly (additive default/nullable fields):
     - `Ludo30xBetSelection`: add `rawPayoutCoins: Long? = null` alongside allocated `grossPayoutCoins`.
     - `Ludo30xBetDocument`: add `uncappedTotalPayoutCoins: Long = 0L`, `capApplied: Boolean = false`, `cappedAmountCoins: Long = 0L`.
     - `Ludo30xAutoRollDocument`: add `startFromRoundNumber: Long = 0L`.
   - Add `countByRoundIdAndStatus(roundId, status)` and `findByRoundId(roundId)` in `Ludo30xRepositories.kt`.
2. **Step 5.2 — Multiplier & Deterministic Cap Engine (`Ludo30xMultiplierEngine.kt`):**
   - Implement exact integer basis-points payout calculation (`Q3` Gold Star `1.0x`) + Largest-Remainder (Hamilton) integer cap allocator (`Q1` `300_000L` coins slip cap with `rawPayoutCoins` preservation and exact `sum == totalPayoutCoins`).
3. **Step 5.3 — Safe Wallet Adapter (`Ludo30xWalletService.kt`):**
   - Implement guest-coin balance ensure, atomic `upsert(false)` debit, credit (single bet-slip ledger transaction noting capped audit amounts), void refund, `423 LOCKED` real-money block when `operatorSettlementEnabled == false`, and `503` block if `operatorGameId == null`.
4. **Step 5.4 — Authoritative Betting Engine (`Ludo30xBettingService.kt`):**
   - Enforce `X-Session-Token` principal ownership, idempotent `(roundId, userId, clientRequestId)`, `Q2` chip/multiple-of-10 bounds, cumulative per-color & per-round caps inside `withBetLock`, conditional `BETTING_OPEN` round increment + inside-tx post-increment `maxTableExposureCoins` (`5_000_000L`) rollback guard, and `bet_accepted` / `bet_rejected` / `balance_updated` WS events.
5. **Step 5.5 — Auto Roll Engine (`Ludo30xAutoRollService.kt`):**
   - Implement `/auto-roll/start` (`Q5` next-round start), `/auto-roll/stop`, `leaveTable` stop hook, deterministic `"ar_${plan.id}_rnd_${roundNumber}"` idempotency keys, and stop-condition evaluator (`INSUFFICIENT_FUNDS`, `STOPPED_WIN_LIMIT`, `STOPPED_LOSS_LIMIT`, `COMPLETED`, `STOPPED_USER`, `STOPPED_TABLE_DISABLED`).
6. **Step 5.6 — Concurrent Per-Bet Settlement & Conditional Finalizer (`Ludo30xSettlementService.kt` + `Ludo30xRoundScheduler.kt` Guard):**
   - Implement `Ludo30xRoundLifecycleHook`: independent atomic per-bet settlement transactions (`l30x:settle:${bet.id}` + conditional `status == PLACED -> SETTLED`), `countByRoundIdAndStatus(roundId, PLACED) == 0L` enforcement before `RESULT` & `COMPLETED`, conditional `findAndModify` phase transitions preventing conflicting terminal states, post-roll `SETTLING` crash-recovery resume vs pre-roll `voidRound` (`VOID_REFUNDED`), and dormant `Ludo30xOutboxWorker` (`DEAD_LETTER` / exponential backoff, disabled while `Q4` blocked).
7. **Step 5.7 — Controller Wiring & Targeted WS Routing (`Ludo30xController.kt`):**
   - Wire `POST /rounds/{roundId}/bets`, `POST /tables/{tableId}/auto-roll/{start,stop}`, `GET /history` (paginated by authenticated `principal.id`), and user-scoped WS event delivery.
8. **Step 5.8 — Verification & Regression:**
   - Implement `Ludo30xPhase5BettingSettlementTests.kt` and `Ludo30xPhase5IntegrationTests.kt` (disposable `ludo30x_p5test_*`), run full Gradle compile & regression tests, verify `application.yml` gates remain disabled.

---

## 4. Explicit Risks, Blockers & Scaling Notes

- **Hard Blocker (`Q4`):** Real-money operator settlement & outbox dispatch remain disabled (`operatorSettlementEnabled = false`) until written provider confirmation defines `ttype` mappings and assigns `operatorGameId`.
- **Scaling & Fairness Notes (Deferred):** Cross-instance Redis Pub/Sub WS relay (`ludo30x:realtime` + `requireRedisLock=true`) and optional commit-reveal provable fairness (`serverSeedHash` / `serverSeed`) remain documented for future phases before multi-replica rollout.
