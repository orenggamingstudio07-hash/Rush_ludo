# LUDO 30X — Phase 5 Verification, Test & Acceptance Plan (Finalized)

All Phase 5 modules must pass unit tests, disposable-DB (`ludo30x_p5test_*`) MongoDB replica-set tests, and full Rush Ludo regression checks before Phase 5 sign-off.

---

## 1. Unit Test Matrix (`Ludo30xPhase5BettingSettlementTests.kt`)

1. **Multiplier Engine, `Q1` Largest-Remainder Cap & `Q3` Gold Star Gross Return:**
   - Verify all 13 `Ludo30xOutcomeCode` tiers (`0.0x`..`30.0x`) using integer basis points (`bps`) and round-half-up arithmetic.
   - **`Q1` Multi-Color Cap Allocation Acceptance:**
     - `{10,000 RED, 10,000 GREEN, 5,000 BLUE}` on `RED + (6,6)` (`raw = {300,000, 20,000, 10,000}`, `totalRaw = 330,000`): verify `allocated = {272,727, 18,182, 9,091}`, `sum == 300,000`, `capApplied = true`, `uncappedTotalPayoutCoins = 330,000`, `cappedAmountCoins = 30,000`.
     - Symmetric tie-break `{10,000 RED, 7,500 GREEN, 7,500 BLUE}` (`raw = {300,000, 15,000, 15,000}`): verify `allocated = {272,727, 13,637, 13,636}`, invariant to input list permutation (`YELLOW/BLUE/GREEN/RED` shuffled produces identical allocation).
     - Exact 144-state RTP unit assertion across `1-color`, `4-color equal`, `2-color adjacent`, and `3-color max hedge` confirming effective capped RTP stays strictly in `[93.9583%, 95.3472%]` with zero rounding discrepancies.
   - **`Q3` Acceptance:** Gold Star `1.0x` (`VERT_STAR_REFUND`) on `100` stake returns `100` gross coins (`netProfit = 0`) via `LUDO30X_REFUND`.
2. **Bet Validation, `Q2` Chips/Multiples & Exposure Rollback:**
   - Reject missing/expired `X-Session-Token` (`401`), disabled table (`503`), operator-bound session while `operatorSettlementEnabled=false` (`423`).
   - **`Q2` Acceptance:** Accept multiples of `10` coins within `10..10_000` formed from configured chips (`[10, 50, 100, 500, 1000, 5000]`); reject `5`, `15`, `25`, `10010`, `0`, `-10`, duplicate colors, > 4 colors.
   - Enforce cumulative per-color (`<= 10_000L`) and per-round (`<= 25_000L`) caps across multiple slips by the same user in one round.
   - Enforce round cutoff (`status != BETTING_OPEN` or `now >= bettingEndsAt` -> `409`) and **inside-tx post-increment `maxTableExposureCoins` (`5,000,000L`) rollback**.
3. **Auto Roll State Machine & `Q5` Next-Round Start:**
   - **`Q5` Acceptance:** Activating Auto Roll while Round `#4` is `BETTING_OPEN` sets `startFromRoundNumber = 5`; Round `#4` receives zero auto-bets, and Round `#5` opening places `clientRequestId = "ar_${plan.id}_rnd_5"` automatically.
   - Reject invalid presets (`7`, `0`), duplicate active plans (`409`), and insufficient balance (`402`).
   - Verify all stop transitions: `STOPPED_INSUFFICIENT_FUNDS`, `STOPPED_WIN_LIMIT`, `STOPPED_LOSS_LIMIT`, `COMPLETED`, `STOPPED_USER` (`/stop` & `/leave`), `STOPPED_TABLE_DISABLED`.
4. **`Q6` Concurrent Settlement, Round Finalization Guards & Crash Recovery:**
   - **Double-Settlement Race Prevention:** Two concurrent `settleBet` calls for the same `bet.id` result in exactly `1` wallet credit & `1` `SETTLED` update; second exits idempotently with zero wallet mutation.
   - **Blocked Round Finalization Gate:** With `3` bets (`2 SETTLED`, `1 PLACED`), `Ludo30xRoundScheduler` refuses `SETTLING -> RESULT` or `RESULT -> COMPLETED`; round stays `SETTLING` cleanly.
   - **Conflicting Terminal Transition Guard:** Concurrent `completeRound` vs `voidRound` cannot produce conflicting terminal states once a round holds `COMPLETED` or `VOIDED`.
   - **Crash Recovery Split:**
     - Post-roll `SETTLING` stall with persisted `(winningZone, dice1, dice2)` resumes remaining `PLACED` bets cleanly (skipping already-`SETTLED` bets) and finalizes to `COMPLETED` only when `PLACED == 0L`.
     - Pre-roll stall (`BETTING_LOCKED` / missing dice) refunds all `PLACED` bets independently (`VOID_REFUNDED`) before transitioning to `VOIDED`.
   - **`Q4` Outbox Guard:** Zero HTTP/SDK calls when `operatorSettlementEnabled == false` or `operatorGameId == null`; retry backoff + `DEAD_LETTER` verified with mocked contract only.

---

## 2. MongoDB Replica-Set Integration Tests (`Ludo30xPhase5IntegrationTests.kt`)

Gated by `RUN_LUDO30X_DB_INTEGRATION=true` on disposable DB `ludo30x_p5test_<uuid>` (dropped in `@AfterAll`):
1. **20-Thread Concurrent Duplicate Bet (`clientRequestId`) Test:** Exactly `1` bet inserted, `1` debit tx.
2. **Concurrent Cumulative Exposure & Multi-User `MaxTableLiability` Test:** Parallel bets from multiple users never breach `5,000,000L` table liability or roll-back cleanly.
3. **N-Worker Concurrent Bet Settlement Race Test (`Q6`):** Spawn concurrent `Flux`/`CompletableFuture` workers settling the same `roundId` simultaneously against real MongoDB Atlas transactions -> verify **exact single credit per bet**, exact capped `totalPayoutCoins` in wallet ledger, and `COMPLETED` reached only when `countByRoundIdAndStatus(roundId, PLACED) == 0L`.
4. **Mid-Settlement Crash Recovery Test (`Q6`):** Persist a round in `SETTLING` with `(winningZone, dice1, dice2)` and 5 bets (`2 SETTLED`, `3 PLACED`) -> run recovery tick -> verify only the `3 PLACED` bets are credited, `2` already-settled bets remain untouched (`0` double credits), `wallet_accounts` balances equal exact expected totals, and round moves to `RESULT -> COMPLETED`.
5. **Pre-Roll Void Recovery Test (`Q6`):** Persist a stalled `BETTING_LOCKED` round with `PLACED` bets -> run recovery tick -> verify all bets move to `VOID_REFUNDED`, full stake coins restored, and round moves to `VOIDED`.

---

## 3. Existing Regression & Safety Checks

- Run full `.\gradlew.bat compileKotlin compileTestKotlin test --no-daemon` verifying all Phase 1, Phase 3, Phase 4, Phase 5, Wallet, Operator, Tournament, and Rush Ludo gameplay tests (`BotDiceParityTests` pre-existing failure noted separately).
- Confirm `application.yml`: `enabled: false`, `operator-settlement-enabled: false`, `operator-game-id:` empty.
