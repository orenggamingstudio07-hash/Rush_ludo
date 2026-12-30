# LUDO 30X — Betting Engine & Payout Cap Design (Phase 5 Finalized)

**Status:** Business Rules & Math Finalized (`Q1`, `Q2`, `Q3` Locked) — Ready for Implementation Upon Approval  
**Canonical Game Rules:** Model 1 (`Zone ∈ {RED, GREEN, BLUE, YELLOW}` + 2 Fair Dice, `144` states, `95.3472%` base RTP — outcome probabilities unchanged)  
**Units Rule:** Monetary amounts in **`Long` coins**; multipliers in **`Int` basis points** (`10_000 bps = 1.0000x`).

---

## 1. Finalized Gross Return vs. Net Profit Semantics (`Q1`, `Q3`)

| Outcome Class | Multiplier (`bps`) | Multiplier Display | Finalized Semantics | Example (`100` coins stake) |
| :--- | ---: | ---: | :--- | :--- |
| **Jackpot Win (`CROWN_30X`)** | `300_000` | `30.0x` | **Gross return** (`29.0x` net profit + `1.0x` stake) | Debit `100` → Credit `3,000` (**Net `+2,900`**) |
| **Win (`DIRECT_2_0X`, `VERT_GREEN_2_0X`, `HORIZ_2_0X`)** | `20_000` | `2.0x` | **Gross return** (`1.0x` net profit + `1.0x` stake) | Debit `100` → Credit `200` (**Net `+100`**) |
| **Win (`DIRECT_1_1X`, `VERT_GREEN_1_1X`, `HORIZ_1_1X`)** | `11_000` | `1.1x` | **Gross return** (`0.1x` net profit + `1.0x` stake) | Debit `100` → Credit `110` (**Net `+10`**) |
| **Gold Star Safe Shield (`VERT_STAR_REFUND`, `Q3`)** | `10_000` | `1.0x` | **Finalized `Q3`:** Gross return of the original stake, **including the stake itself** (`0` net profit) | Debit `100` → Credit `100` (**Net `0`**) |
| **Partial Return (`HORIZ_0_9X`)** | `9_000` | `0.9x` | **Gross partial return** (`-0.1x` net loss) | Debit `100` → Credit `90` (**Net `-10`**) |
| **Partial Return (`HORIZ_0_5X`)** | `5_000` | `0.5x` | **Gross partial return** (`-0.5x` net loss) | Debit `100` → Credit `50` (**Net `-50`**) |
| **Loss (`VERT_BLANK_LOSS`, `HORIZ_MISS_LOSS`, `OPPOSITE_LOSS`)** | `0` | `0.0x` | **Total stake loss** (zero credit) | Debit `100` → Credit `0` (**Net `-100`**) |

---

## 2. Q1 — Combined Gross Payout Cap (`300_000L` Coins) & Deterministic Allocation Policy

Under Model 1 limits (`maxBetPerColorCoins = 10_000L`, `maxTotalBetPerRoundCoins = 25_000L`), `uncappedTotalPayoutCoins` exceeds `maxPayoutPerBetCoins = 300_000L` **only** when `(D1, D2) == (6, 6)` lands on a bet slip that holds high Crown stake on winning zone `Z` plus stakes on `Vert(Z)` (`2.0x`) and/or `Horiz(Z)` (`2.0x`). Model 1 outcome probabilities remain **100% unchanged** (`1/144` per `(Z, D1, D2)` state).

### 2.1 Audit Preservation Fields (`Ludo30xModels.kt` Additive Settlement Audit Fields)
- On each `Ludo30xBetSelection`:
  - `rawPayoutCoins: Long?` — Exact uncapped selection payout: `(stakeCoins * multiplierBps + 5_000L) / 10_000L` (integer round-half-up).
  - `grossPayoutCoins: Long?` — Final allocated payout after slip-level cap (`<= rawPayoutCoins`), summing cleanly to `bet.totalPayoutCoins`.
  - `netProfitCoins: Long?` — `grossPayoutCoins - stakeCoins`.
- On `Ludo30xBetDocument`:
  - `uncappedTotalPayoutCoins: Long` — Sum of all selections' `rawPayoutCoins`.
  - `capApplied: Boolean` — `true` iff `uncappedTotalPayoutCoins > config.maxPayoutPerBetCoins`.
  - `cappedAmountCoins: Long` — `uncappedTotalPayoutCoins - totalPayoutCoins` (`0L` when uncapped).
  - `totalPayoutCoins: Long` — `min(uncappedTotalPayoutCoins, config.maxPayoutPerBetCoins)` (`<= 300_000L`).
  - `netProfitCoins: Long` — `totalPayoutCoins - totalStakeCoins`.

### 2.2 Deterministic Largest-Remainder (Hamilton) Integer Allocation Algorithm
When `totalRaw = sum(raw_i) <= cap`:
- Every selection receives `grossPayoutCoins = raw_i` (`capApplied = false`, `cappedAmountCoins = 0L`).

When `totalRaw > cap` (`cap = 300_000L`):
1. Consider only positive-payout selections (`raw_i > 0L`), using `Math.multiplyExact` or `BigInteger` (`cap * raw_i <= 300_000 * 340_000 = 1.02e11`, exact in `Long` without overflow).
2. For each selection `i`:
   - Floor quota: `base_i = (cap * raw_i) / totalRaw`
   - Remainder numerator: `rem_i = (cap * raw_i) % totalRaw`
3. Compute exact coin leftover to reach `cap`:
   - `leftover = (cap - sum(base_i)).toInt()` (`0 <= leftover < count(raw_i > 0) <= 4`).
4. Sort positive-payout selections deterministically by tuple:
   - **`(-rem_i, -raw_i, color.ordinal)`** (`Ludo30xZoneColor` ordinal: `RED=0, GREEN=1, BLUE=2, YELLOW=3`), independent of input list order.
5. Add `+1L` coin to the first `leftover` selections in that sorted order.
6. Verify invariants: `sum(allocated_i) == cap`, every `0L <= allocated_i <= raw_i`, zero rounding drift, 100% reproducible.

#### Worked Examples (Verified)
- **`{RED: 300_000, GREEN: 20_000, BLUE: 10_000}` (`totalRaw = 330_000`, `cap = 300_000`):**
  - `allocated = { RED: 272_727, GREEN: 18_182, BLUE: 9_091 }`, `totalPayoutCoins = 300_000L`, `cappedAmountCoins = 30_000L`.
- **Symmetric tie-break `{RED: 300_000, GREEN: 15_000, BLUE: 15_000}` (`totalRaw = 330_000`, `cap = 300_000`):**
  - `GREEN` (`rem = 120_000`, `ordinal = 1`) precedes `BLUE` (`rem = 120_000`, `ordinal = 2`) → `allocated = { RED: 272_727, GREEN: 13_637, BLUE: 13_636 }`, exact sum `300_000L`.

### 2.3 Wallet Ledger & Bet Settlement Records Under Capping
- **Single-Settlement Credit Entry:** Wallet credit is issued **once per bet slip** (`totalPayoutCoins`), never as separate transactions per color, ensuring ledger simplicity and single idempotency claim `"l30x:settle:${bet.id}"`.
- **`wallet_transactions` row:** `id = "l30x_win_${bet.id}"`, `type = LUDO30X_PAYOUT`, `amount = bet.totalPayoutCoins`, `description = "LUDO 30X round ${round.roundNumber} payout (gross=${bet.totalPayoutCoins} coins; uncapped=${bet.uncappedTotalPayoutCoins}, cappedBy=${bet.cappedAmountCoins})"`.
- **`wallet_entries` row:** `accountSide = "AVAILABLE_CREDIT"`, `amount = bet.totalPayoutCoins`.

### 2.4 Recalculated Theoretical RTP & House Edge Across Legal Bet Slips (`maxPayoutPerBetCoins = 300_000L`)
*(Exact enumeration across all `144` equiprobable Model 1 states; probabilities unmodified:)*

| Legal Single-Slip Strategy (`stake in 10..10_000`, `sum <= 25_000`) | Total Stake | Crown States Clipped (/144) | Uncapped RTP | **Effective Capped RTP** | **Effective House Edge** |
| :--- | ---: | ---: | ---: | ---: | ---: |
| **1-Color Max** (`10,000 RED`) | `10,000` | `0 / 144` | `95.3472%` | **`95.3472%`** | **`4.6528%`** |
| **4-Color Equal Max** (`6,250 × 4`) | `25,000` | `0 / 144` | `95.3472%` | **`95.3472%`** | **`4.6528%`** |
| **2-Color Opposite Max** (`10,000 RED, 10,000 YELLOW`) | `20,000` | `0 / 144` | `95.3472%` | **`95.3472%`** | **`4.6528%`** |
| **3-Color Split** (`10,000 RED, 7,500 GREEN, 7,500 BLUE`) | `25,000` | `1 / 144` | `95.3472%` | **`94.5139%`** | **`5.4861%`** |
| **2-Color Vertical Max** (`10,000 RED, 10,000 GREEN`) | `20,000` | `2 / 144` | `95.3472%` | **`93.9583%`** | **`6.0417%`** |
| **2-Color Horizontal Max** (`10,000 RED, 10,000 BLUE`) | `20,000` | `2 / 144` | `95.3472%` | **`93.9583%`** | **`6.0417%`** |
| **3-Color Max Hedge** (`10,000 RED, 10,000 GREEN, 5,000 BLUE`) | `25,000` | `2 / 144` | `95.3472%` | **`93.9583%`** | **`6.0417%`** |
| **4-Color Asymmetric** (`10k RED, 10k GREEN, 4k BLUE, 1k YELLOW`) | `25,000` | `2 / 144` | `95.3472%` | **`93.9583%`** | **`6.0417%`** |

*(Mathematical bound: Across ALL valid single-slip `(S_R, S_G, S_B, S_Y)` configurations with `S_i <= 10,000` and `sum(S_i) <= 25,000`, the cap reduces RTP by at most `1/72 = 1.3889%`, keeping effective RTP strictly within **`93.9583%` – `95.3472%`** and house edge within **`4.6528%` – `6.0417%`**.)*

---

## 3. Bet Placement API (`POST /api/v1/ludo-30x/rounds/{roundId}/bets`)

### Request, Ownership & Idempotency
- **Auth & Ownership:** Required `X-Session-Token` resolved via `SessionPrincipalResolver`. Player `userId` comes strictly from the verified session principal.
- **Body:** `{ clientRequestId: String (UUID, 8..64 chars), selections: [{ color, stake }] }`.
- **Idempotency Fast-Path:** Look up `findByRoundIdAndUserIdAndClientRequestId(roundId, principal.id, clientRequestId)`; if present, return existing `Ludo30xBetReceipt` without double debiting.

### Server-Side Validation Rules
1. **Game Enabled & Settlement Gates:** Active `config.enabled` must be `true` (`503` if false); operator-bound sessions return `423 LOCKED` while `config.operatorSettlementEnabled == false` (`Q4`).
2. **Presence Handling:** Auto-upsert `ludo30x_table_participants` cleanly on valid bet submission.
3. **Round Phase & Cutoff:** Require `round.status == BETTING_OPEN` and `Instant.now(clock).isBefore(round.bettingEndsAt)`, re-enforced conditionally inside MongoDB tx.
4. **Chip Denomination & Stake Validation (`Q2`):** `selections.size` in `1..4`, distinct `color` values, each `stakeCoins` within `[minBetCoins=10, maxBetPerColorCoins=10_000]`, `stakeCoins % 10L == 0L`, and expressible purely from `config.chipValuesCoins` (`[10, 50, 100, 500, 1000, 5000]`).
5. **Cumulative Player Per-Round & Per-Color Limits:** Inside `withBetLock(roundId, userId)`, `existingColorStake(C) + newStake(C) <= 10_000L` and `existingRoundTotal + slipTotal <= 25_000L`.
6. **Table Liability & Exposure Protection (`maxTableExposureCoins = 5_000_000L`):** Inside the MongoDB transaction, conditionally increment `ludo30x_rounds` (`status == BETTING_OPEN && bettingEndsAt > now`), then immediately check `calculateMaxTableLiabilityCoins(updatedRound.colorTotalsCoins) <= config.maxTableExposureCoins` — rolling back wallet debit + round counters atomically on breach.

---

## 4. Required WebSocket Events (Player & Table Feedback)

| Event Type | Delivery Scope | Key Fields |
| :--- | :--- | :--- |
| `bet_accepted` | Table broadcast + private self receipt | Broadcast: `{ roundId, userId, displayName, avatarId, selectionsSummary, colorTotals, totalStake }` · Private: `{ bet, walletBalance }` |
| `bet_rejected` | Target `userId` only | `{ roundId, clientRequestId, code, message, walletBalance }` |
| `balance_updated` | Target `userId` only | `{ reason: "BET_DEBIT \| ROUND_SETTLEMENT \| VOID_REFUND", roundId, deltaCoins, walletBalance }` |
| `round_settled` | Table + private `yourResult` | Global dice/zone/crown + per-user `{ settledBets[], totalPayout, netProfit, walletBalance }` |
