# LUDO 30X — Auto Roll Execution Design (Phase 5 Finalized)

**Status:** `Q5` Finalized (Starts strictly from next eligible betting round after activation)  
**Collection:** `ludo30x_auto_rolls` (`@Version` + partial unique active index `{ tableId: 1, userId: 1 }` where `status == "ACTIVE"`)  
**Supported Presets:** `5`, `10`, `20`, or `unlimited` (`requestedRounds = null`, safety ceiling `maxRoundsCap = 500`)

---

## 1. API Contract & `Q5` Activation Rule

1. **Start Auto Roll (`POST /api/v1/ludo-30x/tables/{tableId}/auto-roll/start`):**
   - **Auth & Ownership:** User `userId` taken strictly from `SessionPrincipalResolver` (`X-Session-Token`).
   - **Body:** `{ selections: [{ color, stake }], rounds: 5 | 10 | 20 | null, stopOnWinAmount?: Long, stopOnCrown?: Boolean, stopLossLimit?: Long }`.
   - **Validation:** Requires active table (`config.enabled == true`), valid `Q2` chip/multiple-of-10 stakes (`10..10_000` per color, total `<= 25_000`), preset in `[5, 10, 20]` or `null`, and `availableBalance >= slipTotalStake`.
   - **Next-Round Start Policy (`Q5` Finalized):**
     - **Auto Roll NEVER places an unrequested immediate bet on an already-open round.**
     - Determine `currentRoundNumber` at activation time (or `0` if none exists). Record activation marker so Auto Roll begins executing **strictly on the next eligible newly opened `BETTING_OPEN` round (`round.roundNumber > activationRoundNumber`)**!
     - *(Schema implementation note: persist `activationRoundNumber: Long` or `startFromRoundNumber: Long` cleanly in `Ludo30xAutoRollDocument` — additive nullable/default field, non-breaking on Phase 3 index & schema.)*
   - Duplicate active start returns `409 CONFLICT` enforced by `ux_ludo30x_autoroll_active_user_table`.

2. **Stop Auto Roll (`POST /api/v1/ludo-30x/tables/{tableId}/auto-roll/stop`):**
   - Queries active plan exclusively by `(tableId, principal.id, ACTIVE)` (strict ownership).
   - Transitions `ACTIVE -> STOPPED_USER` with `@Version` optimistic locking and emits `auto_roll_updated`.
   - `POST /tables/{tableId}/leave` also stops any active plan (`STOPPED_USER`).

---

## 2. Deterministic Server-Side Execution & Duplicate Prevention

### 2.1 On `BETTING_OPEN` (`onRoundOpened`)
1. Query `autoRollRepository.findByTableIdAndStatusOrderByCreatedAtAsc(tableId, ACTIVE)`.
2. For each active plan:
   - Check `round.roundNumber >= plan.startFromRoundNumber` (`Q5` gate; guaranteed true for rounds opened *after* activation).
   - Check `config.enabled == true`; if disabled, transition plan to `STOPPED_TABLE_DISABLED`.
   - Check `remainingRounds > 0`; if `0`, transition to `COMPLETED`.
   - Generate deterministic idempotency key: **`clientRequestId = "ar_${plan.id}_rnd_${round.roundNumber}"`**.
     - Combined with `ux_ludo30x_bets_round_user_clientReq` unique index on `(roundId, userId, clientRequestId)`, scheduler retries or failover ticks **cannot duplicate an Auto Roll bet**.
   - Re-verify active unexpired player session before delegating to `Ludo30xBettingService.placeAutoBet(...)`:
     - **Accepted:** Decrement `remainingRounds`, increment `executedRounds`, save `@Version` plan, emit `auto_roll_updated` + `bet_accepted`.
     - **Insufficient Funds (`402`):** Stop plan (`STOPPED_INSUFFICIENT_FUNDS`), emit `auto_roll_updated`.
     - **Expired Session / Unauthorized (`401` / `423`):** Stop plan (`STOPPED_USER`), emit `auto_roll_updated`.
     - **Temporary Exposure Cap Hit (`409` Exposure):** Skip current round cleanly without debiting or consuming a planned spin; evaluate again on next round (or stop if persistent per ops preference).

### 2.2 Post-Settlement Stop Evaluation (`afterBetSettled`)
When a bet belonging to an `autoRollPlanId` settles inside `Ludo30xSettlementService`:
1. Update `cumulativeNetProfitCoins += bet.netProfitCoins`.
2. Evaluate stop conditions in strict priority order:
   - `plan.stopOnCrown && round.crownTriggered && bet.selections.any { it.outcomeCode == CROWN_30X }` → `STOPPED_WIN_LIMIT`.
   - `plan.stopOnWinAmountCoins != null && bet.totalPayoutCoins >= plan.stopOnWinAmountCoins` → `STOPPED_WIN_LIMIT`.
   - `plan.stopLossLimitCoins != null && cumulativeNetProfitCoins <= -plan.stopLossLimitCoins` → `STOPPED_LOSS_LIMIT`.
   - `plan.remainingRounds <= 0` → `COMPLETED`.
3. Persist updated plan (`@Version`) and emit `auto_roll_updated` to `userId`.
