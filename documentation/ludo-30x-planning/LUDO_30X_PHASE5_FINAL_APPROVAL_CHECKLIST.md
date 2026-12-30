# LUDO 30X — Phase 5 Final Pre-Implementation Approval Checklist

Use this checklist to confirm final review findings before starting Phase 5 Kotlin implementation (guest/local-coin mode only).

---

## 1. Finalized Business Rules (`Q1–Q6`)

- [x] **Q1 Finalized (With Deterministic Cap Allocator & Recalculated RTP):**
  - `maxPayoutPerBetCoins = 300_000L` coins caps the **combined gross payout of one bet slip** across all color selections.
  - Preserves per-selection `rawPayoutCoins` and slip audit totals (`uncappedTotalPayoutCoins`, `capApplied`, `cappedAmountCoins`).
  - Allocates capped total using **Largest-Remainder (Hamilton) integer apportionment** sorted by `(-rem_i, -raw_i, color.ordinal)` so `sum(allocated_i) == 300_000L` exactly (zero rounding drift, order-independent).
  - Effective single-slip RTP verified across all 144 Model 1 states: **`93.9583%` – `95.3472%`** (house edge **`4.6528%` – `6.0417%`**); Model 1 probabilities unchanged.
- [x] **Q2 Finalized:** Stakes allowed only as multiples of `10` coins formed from configured chip denominations (`[10, 50, 100, 500, 1000, 5000]`), bounded server-side by `minBetCoins = 10`, `maxBetPerColorCoins = 10_000`, and `maxTotalBetPerRoundCoins = 25_000`.
- [x] **Q3 Finalized:** Gold Star `1.0x` (`VERT_STAR_REFUND`) is a gross return of the original stake, including the stake itself (`grossPayoutCoins = stakeCoins`, `netProfitCoins = 0`).
- [ ] **Q4 Blocked (`External Settlement Disabled`):** Operator `ttype` mapping and numeric `operatorGameId` marked **`BLOCKED`** pending written provider/operator contract confirmation; `operatorSettlementEnabled = false` strictly enforced.
- [x] **Q5 Finalized:** Auto Roll starts strictly from the **next eligible betting round** after activation (`roundNumber >= startFromRoundNumber`).
- [x] **Q6 Finalized (Concurrent Settlement & Safe Finalization):**
  - Each eligible bet settles in an **independent atomic MongoDB transaction** (`idempotency_keys` claim + conditional `findAndModify(status == PLACED -> SETTLED)`).
  - Concurrent workers cannot double-settle a bet.
  - `ludo30x_rounds` **cannot** transition to `RESULT` or `COMPLETED` while `countByRoundIdAndStatus(roundId, PLACED) > 0L`.
  - Conflicting terminal transitions prevented via conditional `findAndModify` matching exact expected source status.
  - Post-roll `SETTLING` crash recovery resumes remaining `PLACED` bets deterministically; pre-roll crashes void remaining `PLACED` bets to `VOID_REFUNDED` before `VOIDED`.

---

## 2. Mandatory Technical & Security Architecture Checklist

- [x] **1. Atomic Debit & Bet Creation:** `TransactionalOperator` wraps `IdempotencyKeyDocument`, `wallet_accounts` conditional debit (`upsert = false`), `wallet_transactions`/`wallet_entries`, conditional `ludo30x_rounds` increment, and `ludo30x_bets` insert.
- [x] **2. Duplicate Client Request Protection:** Pre-lock lookup + fail-closed `withBetLock(roundId, userId)` + `IdempotencyKeyDocument` + unique index `ux_ludo30x_bets_round_user_clientReq`.
- [x] **3. Concurrent Betting & Round-Lock Cutoff:** Conditional `status == BETTING_OPEN && bettingEndsAt > now` rolls back wallet debit atomically if round locked concurrently.
- [x] **4. Max Table Exposure Protection:** Post-increment `MaxTableLiability <= 5_000_000L` enforced **inside** the MongoDB debit transaction (automatic rollback on concurrent breach).
- [x] **5. Idempotent Settlement & Crash Recovery:** Split pre-roll void vs post-roll resume + independent per-bet atomic transactions + zero-`PLACED`-remaining guard.
- [x] **6. Outbox Retry & Dead-Letter Design:** Unique `tranId` & `betId`, exponential backoff capped at `300s`, `DEAD_LETTER`, dormant while `operatorSettlementEnabled == false` & `Q4` blocked.
- [x] **7. Auto Roll Duplicate Prevention:** Partial unique active index `(tableId, userId)` + deterministic `clientRequestId = "ar_${plan.id}_rnd_${roundNumber}"` + `startFromRoundNumber` gate.
- [x] **8. Authorization & Ownership:** Authenticated `SessionPrincipalResolver` (`principal.id` only); cross-user cancellation/history blocked.
- [x] **9. Gross vs. Net Payout Audit Clarity:** Integer `Long` coins + `Int` basis points, preserved `rawPayoutCoins` & slip cap audit fields.
- [x] **10. Rush Ludo Compatibility:** Additive `WalletTransactionType` entries only; `upsert(false)` safety isolated to LUDO 30X; zero Rush Ludo changes.

---

## 3. Pre-Implementation Safety Sign-Off

- [x] Zero application source files modified (`backend/src/`, `frontend/`, `admin/`, `admin-backend/`).
- [x] `app.ludo30x.enabled=false` and `app.ludo30x.operator-settlement-enabled=false` preserved.
- [x] Zero invented `operatorGameId` or unverified operator `ttype` mappings introduced.
- [ ] **Explicit User Approval Received** to begin Phase 5 Kotlin Guest/Local-Coin implementation (with `Q4` external operator settlement kept disabled).
