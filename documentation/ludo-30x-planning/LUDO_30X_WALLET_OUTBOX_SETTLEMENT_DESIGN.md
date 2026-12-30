# LUDO 30X — Atomic Wallet & Transactional Outbox Settlement Design (Phase 5 Finalized)

**Status:** Guest/Local Settlement Finalized (`Q1`, `Q3`, `Q6` Locked) · External Operator Settlement **`BLOCKED` (`Q4`)**  
**Safety Gates Enforced:**
- `app.ludo30x.operator-settlement-enabled=false` (external operator wallet calls strictly disabled)
- `app.ludo30x.operator-game-id=null` (never invented; never inherits Rush Ludo `gameId = 2`)
- Zero unverified operator `ttype` assumptions introduced
- Zero changes to Rush Ludo's `reserveEntryFee`, `refundReservation`, or `payoutWinner`

---

## 1. Provider Dependency Blocker (`Q4` — `BLOCKED`)

> [!CAUTION]
> **Operator `ttype` & Settlement Contract (`BLOCKED`):**
> Do **not** assume or hardcode whether Gold Star `1.0x` (`VERT_STAR_REFUND`), partial returns (`0.5x`/`0.9x`), or crash void refunds (`VOID_REFUNDED`) map to `ttype = 1`, `ttype = 2`, or another value on `OperationsWalletClient` (opType `2052`) / `ProviderGameSdkClient`.
> Until written operator/provider contract confirmation is received alongside an assigned `operatorGameId`:
> - `config.operatorSettlementEnabled` **MUST stay `false`**.
> - Operator-bound player sessions must be rejected with `423 LOCKED` before any bet placement or outbox dispatch occurs.
> - `Ludo30xOutboxWorker` performs zero external API calls whenever `operatorSettlementEnabled == false`.

---

## 2. Atomicity Verification & Safe Wallet Operations

1. **Local/Guest Ledger Atomicity:** Multi-document transactions via `ReactiveMongoTransactionManager` (`TransactionalOperator`) guarantee atomic rollback across `wallet_accounts`, `wallet_transactions`, `wallet_entries`, `idempotency_keys`, `ludo30x_rounds`, `ludo30x_bets`, and `ludo30x_credit_outbox`.
2. **Negative Debit Safety vs. Rush Ludo:** Unlike `WalletModule.adjustBalances` (which passes `.upsert(true)` on negative decrements), LUDO 30X runs `ensureGuestAccount` first and executes negative debits strictly with **`.upsert(false)`** + `availableBalance >= totalStakeCoins`.
3. **External Operator APIs:** HTTP/SDK calls cannot join a MongoDB transaction; future external credits write to `ludo30x_credit_outbox` inside the settlement tx and run asynchronously when `operatorSettlementEnabled == true`.

---

## 3. Atomic Bet Debit Flow (`Ludo30xWalletService.debitAndPlaceBet`)

Executed inside per-user fail-closed lock `withBetLock(roundId, userId)` and **one** `TransactionalOperator` transaction:
1. Verify `!isOperatorBound` (or `423 LOCKED` while `operatorSettlementEnabled == false`), then ensure guest `WalletAccountDocument` exists.
2. **Inside Atomic Tx:**
   - Claim `IdempotencyKeyDocument("l30x:bet:$roundId:$userId:$clientRequestId")`.
   - Conditional `findAndModify` (`upsert = false`, `availableBalance >= totalStakeCoins`, `$inc = -totalStakeCoins`) -> empty aborts tx with `402 PAYMENT_REQUIRED`.
   - Persist `WalletTransactionDocument(type = LUDO30X_BET, roundId = roundId)` + `WalletEntryDocument(accountSide = "ENTRY")`.
   - Conditional `findAndModify` on `ludo30x_rounds` (`id == roundId && status == BETTING_OPEN && bettingEndsAt > now`), then verify `calculateMaxTableLiabilityCoins(updated.colorTotalsCoins) <= config.maxTableExposureCoins` (aborting & rolling back wallet debit on `409 BETTING_CLOSED` or `409 EXPOSURE_LIMIT`).
   - Persist `Ludo30xBetDocument` (`ux_ludo30x_bets_round_user_clientReq`).

---

## 4. Q6 — Concurrent Settlement, Crash Recovery & Terminal Round Finalization

**Finalized Rule (`Q6`):** Settle **each eligible bet in an independent atomic MongoDB transaction**, and transition `ludo30x_rounds` to `COMPLETED` **only after every eligible bet reaches a terminal settlement state** (`SETTLED` or `VOID_REFUNDED`; `countByRoundIdAndStatus(roundId, PLACED) == 0L`).

```mermaid
flowchart TD
    R["ROLLING complete: conditional findAndModify (ROLLING -> SETTLING)"] --> Q["Query remaining PLACED bets for roundId"]
    Q --> W["Per-bet Worker (independent Mongo Tx per betId)"]
    W --> G1["1. Claim unique idempotency_keys: l30x:settle:betId"]
    G1 --> G2["2. Conditional findAndModify ludo30x_bets: _id==betId AND status==PLACED -> SETTLED"]
    G2 -->|"null / DupKey (already claimed)"| SKIP["Skip safely (0 credit)"]
    G2 -->|"Claimed"| CR["3. Compute Q1 Largest-Remainder payout + credit wallet + write ledger (totalPayoutCoins, uncapped, capApplied, cappedAmount)"]
    CR --> CNT["Check betRepository.countByRoundIdAndStatus(roundId, PLACED)"]
    CNT -->|"> 0 (incomplete or partial failure)"| STAY["Round stays SETTLING; crash recovery resumes remaining PLACED bets cleanly"]
    CNT -->|"== 0 (all bets terminal)"| RES["Conditional findAndModify (status==SETTLING -> RESULT) with settled aggregates"]
    RES -->|"After resultPauseMillis + re-check count == 0"| COMP["Conditional findAndModify (status==RESULT -> COMPLETED) -> open round N+1"]
```

### 4.1 Five Mandatory Concurrency & Recovery Guarantees
1. **No Two Settlement Workers Can Settle the Same Bet Twice:**
   - Inside every independent bet settlement transaction, **both** of these execute atomically before any wallet increment:
     1. Insert `IdempotencyKeyDocument(id = "l30x:settle:${bet.id}")` (`DuplicateKeyException` on race/replay).
     2. Conditional `findAndModify` on `ludo30x_bets` requiring `Criteria.where("_id").is(bet.id).and("status").is(Ludo30xBetStatus.PLACED)`, setting `status = SETTLED`, `settledAt = now`, selection audit fields (`rawPayoutCoins`, `grossPayoutCoins`, `netProfitCoins`), and slip totals (`uncappedTotalPayoutCoins`, `capApplied`, `cappedAmountCoins`, `totalPayoutCoins`, `netProfitCoins`).
   - If Worker B races Worker A on `bet.id`, MongoDB's document lock / `DuplicateKeyException` aborts Worker B with **zero double credit**.
2. **Round Finalization Blocked While Any Bet Remains `PLACED` or Settling In Progress:**
   - Transitioning `SETTLING -> RESULT` requires `betRepository.countByRoundIdAndStatus(round.id, Ludo30xBetStatus.PLACED) == 0L`.
   - Transitioning `RESULT -> COMPLETED` re-verifies `countByRoundIdAndStatus(round.id, PLACED) == 0L`.
   - If any bet in a batch fails mid-round, that bet remains `PLACED`, `count > 0`, and the round stays in `SETTLING` (never `RESULT` or `COMPLETED`).
3. **Conflicting Terminal States Prevented (`COMPLETED` vs `VOIDED`):**
   - All round phase transitions (`ROLLING -> SETTLING`, `SETTLING -> RESULT`, `RESULT -> COMPLETED`, and pre-roll `* -> VOIDED`) execute via **conditional MongoDB `findAndModify` matching the exact non-terminal source status** (plus `@Version`).
   - Once a round becomes `COMPLETED` or `VOIDED`, no concurrent worker or recovery job can transition it into the other terminal state (`findAndModify` matches `0` documents and exits safely).
4. **Safe Crash Recovery Split (Pre-Roll Void vs. Post-Roll Resume):**
   - **Case A — Pre-Roll Crash (`BETTING_LOCKED` stalled > 30s OR `ROLLING` with missing `(winningZone, dice1, dice2)`):**
     - No outcome was generated yet. `voidRound` settles each remaining `PLACED` bet in its own independent atomic transaction (`l30x:void:${bet.id}`, `LUDO30X_VOID_REFUND`, `status = VOID_REFUNDED`), verifies `countByRoundIdAndStatus(round.id, PLACED) == 0L`, and transitions the round conditionally to `VOIDED`.
   - **Case B — Post-Roll Crash During `SETTLING` / Rolled `ROLLING` (`winningZone`, `dice1`, `dice2` ALREADY persisted):**
     - Because some players in the round may already be `SETTLED`, crash recovery **resumes settlement** using the persisted `(winningZone, dice1, dice2)` for all remaining `status == PLACED` bets (skipping already-`SETTLED` bets idempotently) until `count == 0L`, then transitions `SETTLING -> RESULT -> COMPLETED`. *(Never partially voids a round whose outcome was already drawn and partially paid!)*
5. **Wallet Transaction Audit Mapping (`WalletModule.kt` Additive Enums):**
   - `LUDO30X_BET` (`"ENTRY"`, debited stake)
   - `LUDO30X_PAYOUT` (`"AVAILABLE_CREDIT"`, gross return on wins `1.1x`/`2.0x`/`30.0x`, capped at `300_000L`; ledger description includes uncapped/capped breakdown when `capApplied == true`)
   - `LUDO30X_PARTIAL_PAYOUT` (`"AVAILABLE_CREDIT"`, `0.5x`/`0.9x` partial return)
   - `LUDO30X_REFUND` (`"AVAILABLE_CREDIT"`, `Q3` Gold Star `1.0x` gross stake return)
   - `LUDO30X_VOID_REFUND` (`"AVAILABLE_CREDIT"`, crash void `1.0x` stake return)

---

## 5. Outbox Retry & Dead-Letter Design (Dormant While `Q4` Blocked)

- `ludo30x_credit_outbox` retains unique `{ tranId: 1 }` and `{ betId: 1 }`.
- Backoff: `min(300s, 5s * 2^attempts)`; moves to `DEAD_LETTER` after `10` failed attempts or non-retryable `4xx` / `ERR-0011..13`.
- Hard guard: While `operatorSettlementEnabled == false` OR `Q4` `ttype` contract remains unconfirmed (`BLOCKED`), `Ludo30xOutboxWorker` performs zero external API calls.
