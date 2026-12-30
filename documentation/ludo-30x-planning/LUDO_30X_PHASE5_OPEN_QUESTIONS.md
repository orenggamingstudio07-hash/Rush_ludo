# LUDO 30X — Phase 5 Decision Log & Unresolved Provider Blockers

**Review Date:** 2026-12-30  
**Overall Readiness:** Business Rules `Q1, Q2, Q3, Q5, Q6` Finalized · **`Q4` External Operator Settlement Explicitly `BLOCKED`** (safe for Guest/Local-Coin Phase 5 implementation; real-money operator settlement stays disabled).

---

## 1. Finalized Status of Q1–Q6

| ID | Decision Topic | Status | Finalized Specification |
| :-: | :--- | :--- | :--- |
| **Q1** | **`maxPayoutPerBetCoins = 300_000L` Scope** | **FINALIZED** | Applies to the **combined gross payout of one bet slip** across all color selections (`totalPayoutCoins = min(sum(selectionRawPayouts), 300_000L)`). |
| **Q2** | **Stake Multiples & Chips** | **FINALIZED** | Stakes must be multiples of `10` coins (`stake % 10 == 0`), formed using only configured chip denominations (`[10, 50, 100, 500, 1000, 5000]`), and validated server-side against `minBetCoins = 10`, `maxBetPerColorCoins = 10_000`, and `maxTotalBetPerRoundCoins = 25_000`. |
| **Q3** | **Gold Star `1.0x` Payout Semantics** | **FINALIZED** | `1.0x` Gold Star (`VERT_STAR_REFUND`) means **gross return of the original stake, including the stake itself** (`grossPayoutCoins = stakeCoins`, `netProfitCoins = 0`). |
| **Q4** | **Operator `ttype` Mapping & External Settlement** | **`BLOCKED`** | Do **not** assume operator `ttype` values (`ttype = 1` vs `ttype = 2` for Gold Star `1.0x`, `0.5x`/`0.9x` partial return, wins, or void refunds) or invent `operatorGameId`. Marked **`BLOCKED` pending written confirmation from operator/provider contract**. Keep `operatorSettlementEnabled = false`. |
| **Q5** | **Auto Roll Activation Start Round** | **FINALIZED** | Auto Roll starts strictly from the **next eligible betting round (`roundNumber > activationRoundNumber`)** after activation — never bets retroactively/immediately on an already-open round. |
| **Q6** | **Settlement Granularity & Round Completion** | **FINALIZED** | Settle **each eligible bet in an independent atomic MongoDB transaction**. Transition `ludo30x_rounds` to `COMPLETED` **only after every eligible bet has reached a terminal settlement state** (`SETTLED` or `VOID_REFUNDED`; zero `PLACED` bets remaining). |

---

## 2. Unresolved Provider Dependencies (Cannot Implement Live External Calls Yet)

1. **Written Operator/Provider `ttype` Contract (`Q4`):** Written specification confirming exact `credit-transfer` (opType `2052`) `ttype`, `game_type`, `bet`, and `win` mapping for:
   - Winning outcomes (`1.1x`, `2.0x`, `30.0x`)
   - Gold Star `1.0x` gross stake return (`VERT_STAR_REFUND`)
   - Partial returns (`0.5x` / `0.9x`, where `0 < payout < stake`)
   - Voided/cancelled round refunds (`VOID_REFUNDED`)
2. **Official Assigned `operatorGameId` & `gameCode`:** Numeric game ID (`Int`) and approved string `gameCode` (`APP_LUDO30X_GAME_ID` / `APP_LUDO30X_GAME_CODE`) issued by the operator platform before enabling `operatorSettlementEnabled=true` in Phase 8+.
3. **Optional Product Sign-Offs (Non-Blocking for Phase 5 Implementation):**
   - *Join-before-bet UX:* Currently designed to auto-upsert `ludo30x_table_participants` on valid `placeBet` so deep-links/reconnects succeed smoothly.
   - *Provable Fairness Timing:* Commit-reveal (`serverSeedHash` / `serverSeed`) design is documented in `LUDO_30X_PHASE5_IMPLEMENTATION_PLAN.md` and can be wired cleanly alongside or after Phase 5 without altering `Q1–Q6`.
