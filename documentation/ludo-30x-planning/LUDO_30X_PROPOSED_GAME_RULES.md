# LUDO 30X — Proposed Original Game Rules & Mathematical Specification

**Status:** Proposed Original Game Design (Awaiting Approval — Not Yet Implemented)  
**Visual Reference:** Attached LUDO 30X Board Artwork (`media_1798546396515_99498510.jpg`)  
**Simulation Verification:** Verified via CSPRNG (`node:crypto`) over `1,000,000` rounds per model

---

## 1. Confirmed Requirements vs. Proposed Design

To ensure zero confusion between confirmed project inputs and original proposed mechanics:

| Category | Confirmed Inputs (Fixed) | Proposed Original Design (Pending Approval) |
| :--- | :--- | :--- |
| **Board Layout** | 4 corner color zones (`RED` top-left, `GREEN` top-right, `BLUE` bottom-left, `YELLOW` bottom-right), 4 tokens per zone, 2×2 left/right white arms, 3×3 top/bottom arms, 1 central blue-gold Crown tile. | How bets map to the 4 corners, shared arms, star tiles, blank tiles, and Crown. |
| **Visible Tiles & Multipliers** | Left arm: `0.9x, 1.1x, 2.0x, 0.5x` · Right arm: `0.5x, 2.0x, 1.1x, 0.9x` · Top & Bottom center columns: `1.1x, 2.0x, 1.1x` · 8 Gold Star tiles · 4 Blank white tiles · Center Crown (`30x` feature). | Exact winning, partial payout (`0.5x`, `0.9x`), refund (`1.0x`), loss (`0.0x`), and `30.0x` Crown activation triggers. |
| **Dice & RNG** | Server-authoritative fair dice using CSPRNG (`java.security.SecureRandom`), zero bias. | **Model 1:** 4-way fair Zone selection + 2 fair 6-sided dice (`144` states). **Model 2:** 3 fair 6-sided dice (`216` states). |
| **Betting & Lifecycle** | Shared countdown, `RED`/`GREEN`/`BLUE`/`YELLOW` betting options, chip selector, Place Bet, Auto Roll (`5`, `10`, `20`, `unlimited`), Recent Results, wallet integration. | Exact round timing (`15s` betting, `4s` roll/reveal, `3s` settlement), Auto Roll stop conditions, and exposure caps. |

---

## 2. Exact Board Topology Preserved

The reference image is **100% geometrically symmetric** around the central **Crown** tile:

```text
+-------------------+-------------------+-------------------+
|   RED ZONE        |  [★]  [1.1x]  [★] |   GREEN ZONE      |
|   (4 Red Tokens)  |  [ ]  [2.0x]  [ ] |   (4 Green Tokens)|
|   Top-Left        |  [★]  [1.1x]  [★] |   Top-Right       |
+-------------------+-------------------+-------------------+
|  [0.9x]  [1.1x]   |                   |  [0.5x]  [2.0x]   |
|  [2.0x]  [0.5x]   |   CENTER CROWN    |  [1.1x]  [0.9x]   |
+-------------------+   (Blue + Gold)   +-------------------+
|   BLUE ZONE       |  [★]  [1.1x]  [★] |   YELLOW ZONE     |
|   (4 Blue Tokens) |  [ ]  [2.0x]  [ ] |   (4 Yellow Tok.) |
|   Bottom-Left     |  [★]  [1.1x]  [★] |   Bottom-Right    |
+-------------------+-------------------+-------------------+
```

### Adjacency Symmetry (Identical for Every Color)
Every corner zone `C ∈ {RED, GREEN, BLUE, YELLOW}` has the exact same neighbor relationship to any winning round zone `Z`:
1. **Direct Zone (`Z == C`, 1/4):** Bet matches the active corner zone.
2. **Vertical Arm Neighbor (1/4):** `RED ↔ GREEN` (Top Arm) or `BLUE ↔ YELLOW` (Bottom Arm). Shares the 3×3 arm containing `1.1x`, `2.0x`, `1.1x` green tiles, 4 Gold Stars, and 2 Blank tiles.
3. **Horizontal Arm Neighbor (1/4):** `RED ↔ BLUE` (Left Arm) or `GREEN ↔ YELLOW` (Right Arm). Shares the 2×2 arm containing `0.5x`, `0.9x`, `1.1x`, `2.0x`.
4. **Opposite Corner (1/4):** `RED ↔ YELLOW` or `GREEN ↔ BLUE`. Shares no arm (separated diagonally by the Center Crown).

---

## 3. Two Competing Fair-Dice Gameplay Models

### 3.1 Model 1 (Recommended): **Symmetric Zone + 2-Dice Arm Resolution (`144` Equiprobable States)**

Each round, the server draws independently via `java.security.SecureRandom`:
1. **Winning Zone `Z`:** Uniform `1/4` selection among `{RED, GREEN, BLUE, YELLOW}` (via rejection sampling on `SecureRandom.nextInt(4)`).
2. **Two Fair 6-Sided Dice `(D1, D2)`:** Uniform `D1, D2 ∈ {1..6}` (`36` equiprobable pairs, `S = D1 + D2 ∈ {2..12}`).
3. **Total Equiprobable State Space:** `4 × 36 = 144` states (`0.6944%` per state).

#### Exact Resolution Table for a Bet on Color `C`
| Zone Relation (`C` vs `Z`) | Dice Condition | Board Visual Element Triggered | Outcome Class | Payout Multiplier | States (/144) | Exact Probability |
| :--- | :--- | :--- | :--- | ---: | ---: | ---: |
| **Direct (`Z == C`)** | `D1 = 6` and `D2 = 6` | **Center Crown (`30X`)** | Jackpot Win | **`30.0x`** | 1 | `0.6944%` |
| **Direct (`Z == C`)** | `D1 + D2 ≥ 8` or `D1 == D2` (excl. `(6,6)`) | Zone + `2.0x` Tile Highlight | Win | **`2.0x`** | 17 | `11.8056%` |
| **Direct (`Z == C`)** | `D1 + D2 ≤ 7` and `D1 ≠ D2` | Zone + `1.1x` Tile Highlight | Win | **`1.1x`** | 18 | `12.5000%` |
| **Vertical Neighbor** | `D1 + D2 ∈ {2, 12}` | Vertical Arm Green **`2.0x`** | Arm Win | **`2.0x`** | 2 | `1.3889%` |
| **Vertical Neighbor** | `D1 + D2 ∈ {9, 10, 11}` | Vertical Arm Green **`1.1x`** | Arm Win | **`1.1x`** | 9 | `6.2500%` |
| **Vertical Neighbor** | `D1 + D2 ∈ {6, 8}` | **Gold Star Tile (`★`)** | **Safe Refund** | **`1.0x`** | 10 | `6.9444%` |
| **Vertical Neighbor** | `D1 + D2 ∈ {3, 4, 5, 7}` | **Blank White Tile** | Loss | **`0.0x`** | 15 | `10.4167%` |
| **Horizontal Neighbor** | `D1 + D2 ∈ {11, 12}` | Horizontal Arm **`2.0x`** | Arm Win | **`2.0x`** | 3 | `2.0833%` |
| **Horizontal Neighbor** | `D1 + D2 ∈ {9, 10}` | Horizontal Arm **`1.1x`** | Arm Win | **`1.1x`** | 7 | `4.8611%` |
| **Horizontal Neighbor** | `D1 + D2 ∈ {7, 8}` | Horizontal Arm **`0.9x`** | **Partial Payout** | **`0.9x`** | 11 | `7.6389%` |
| **Horizontal Neighbor** | `D1 + D2 ∈ {4, 5, 6}` | Horizontal Arm **`0.5x`** | **Partial Payout** | **`0.5x`** | 12 | `8.3333%` |
| **Horizontal Neighbor** | `D1 + D2 ∈ {2, 3}` | Horizontal Arm Miss | Loss | **`0.0x`** | 3 | `2.0833%` |
| **Opposite Corner** | Any `(D1, D2)` | Diagonal Miss | Loss | **`0.0x`** | 36 | `25.0000%` |

- **Exact Closed-Form Expected Return (RTP):**
  $$\text{EV} = \frac{30 + 17(2.0) + 18(1.1) + 2(2.0) + 9(1.1) + 10(1.0) + 3(2.0) + 7(1.1) + 11(0.9) + 12(0.5)}{144} = \frac{137.3}{144} = 95.3472\%$$
- **House Edge:** **`4.6528%`**
- **Standard Deviation (per unit bet):** `2.5278`

---

### 3.2 Model 2 (Alternative): **Pure 3-Dice Shared-Board Model with Global Crown (`216` Equiprobable States)**

Each round, the server rolls **3 fair 6-sided dice `(D1, D2, D3)`** (`6 × 6 × 6 = 216` states, no 4-way selector required):
1. **Global Events (Apply to ALL 4 Colors Simultaneously, `4/216`):**
   - `(6, 6, 6)` (`1/216 = 0.4630%`): **Global Center Crown (`30.0x`)** — every active bet across `RED`, `GREEN`, `BLUE`, and `YELLOW` wins `30.0x`!
   - `(1, 1, 1)`, `(2, 2, 2)`, `(3, 3, 3)` (`3/216 = 1.3889%`): **Global Gold Star Shield (`1.0x`)** — every active bet receives a `1.0x` full refund.
2. **Color-Partitioned States (`212/216`):**
   - The remaining `212` ordered triples `(D1, D2, D3)` partition evenly into **`53` states per winning color `Z`** (`idx % 4`, `slot = floor(idx / 4) ∈ 0..52`):
     - **Direct (`Z == C`, 53 states):** `slot 0..25` (`26` states) → `2.0x`; `slot 26..52` (`27` states) → `1.1x`.
     - **Vertical Neighbor (53 states):** `0..7` (`8`) → `2.0x`; `8..21` (`14`) → `1.1x`; `22..39` (`18`) → Gold Star `1.0x` Refund; `40..52` (`13`) → Blank `0.0x` Loss.
     - **Horizontal Neighbor (53 states):** `0..4` (`5`) → `2.0x`; `5..14` (`10`) → `1.1x`; `15..26` (`12`) → `0.9x` Partial; `27..46` (`20`) → `0.5x` Partial; `47..52` (`6`) → `0.0x` Loss.
     - **Opposite Corner (53 states):** `0.0x` Loss.

- **Exact Closed-Form Expected Return (RTP):**
  $$\text{EV} = \frac{30 + 3(1.0) + 26(2.0) + 27(1.1) + 8(2.0) + 14(1.1) + 18(1.0) + 5(2.0) + 10(1.1) + 12(0.9) + 20(0.5)}{216} = \frac{205.9}{216} = 95.3241\%$$
- **House Edge:** **`4.6759%`**
- **Standard Deviation (per unit bet):** `2.1051`

---

### 3.3 Side-by-Side Comparison: Model 1 vs. Model 2

| Dimension | Model 1: Zone + 2 Fair Dice (Recommended) | Model 2: 3 Fair Dice (Global Crown) |
| :--- | :--- | :--- |
| **Theoretical RTP / House Edge** | `95.3472%` / `4.6528%` | `95.3241%` / `4.6759%` |
| **Crown `30x` Hit Frequency** | `1 / 144` (`0.6944%` per bet) | `1 / 216` (`0.4630%` for entire table) |
| **Crown Exposure Risk** | **Bounded:** At most 1 color hits `30x` per round (`max = 30x` on winning color + `2x` on its 2 arm neighbors → `8.5x` max on equal 4-color spread). | **Spiky:** `(6,6,6)` pays `30x` to **all 4 colors simultaneously** (`30x` max on equal 4-color spread). |
| **Rule Readability** | Very intuitive: Zone color + simple `D1+D2` dice sum rules; easy to render 2 dice on screen. | Requires displaying 3 dice + index lookup table for non-triple slots (`0..52`). |
| **Multi-Color Arbitrage** | Impossible — all 4 colors have identical `95.3472%` EV. | Impossible — all 4 colors have identical `95.3241%` EV. |
| **Bankroll / Ops Complexity** | Low exposure variance; easier table exposure capping. | Higher max exposure reserve needed for simultaneous global Crown hits. |

**Recommendation:** **Model 1** is strongly recommended for v1 launch due to its transparent `D1 + D2` rules, 2-dice UI fit (`Dice3D`), higher individual Crown excitement (`1/144` vs `1/216`), and 3.5× lower peak table exposure on 4-color hedged bets.

---

## 4. Detailed Element Purpose & Rules (Model 1 Canonical Spec)

1. **Four Colored Zones (`RED`, `GREEN`, `BLUE`, `YELLOW`):**
   - Each corner represents a bettable zone (4 decorative 3D tokens inside each yard pulse/animate when that zone is active or wins).
   - A player may bet on 1, 2, 3, or all 4 colors in the same round, subject to per-color `maxBet` and per-round `maxTotalBet`.
2. **All 14 Visible Multiplier Tiles:**
   - **Horizontal Arms (`0.5x`, `0.9x`, `1.1x`, `2.0x`):** Resolve bets on the color adjacent horizontally to `Z` (`RED↔BLUE`, `GREEN↔YELLOW`). `0.5x` and `0.9x` are **partial payouts** (returning 50% or 90% of stake, preventing total wipeouts on near-misses); `1.1x` and `2.0x` are **profit wins**.
   - **Vertical Arms (`1.1x`, `2.0x`, `1.1x` Green Center Columns):** Resolve profit wins when `Z` and `C` share the Top (`RED↔GREEN`) or Bottom (`BLUE↔YELLOW`) arm.
3. **All 8 Gold Star Tiles (`★`):**
   - Located symmetrically in the Top Arm (4 stars) and Bottom Arm (4 stars).
   - When `C` and `Z` share a Vertical Arm and `D1 + D2 ∈ {6, 8}`, a Gold Star activates as a **Safe Shield (`1.0x` Refund)** — returning 100% of the player's stake (`netProfit = 0`).
4. **4 Blank White Tiles:**
   - Located symmetrically in the Top Arm (2 blanks) and Bottom Arm (2 blanks).
   - When `C` and `Z` share a Vertical Arm and `D1 + D2 ∈ {3, 4, 5, 7}`, the outcome lands on a Blank tile (`0.0x` Loss).
5. **Central Crown (`30X` Feature):**
   - Activates exclusively when `Z == C` AND `(D1, D2) == (6, 6)` (`1/144` chance).
   - Lights up the Center Crown with a gold burst and awards **`30.0x` gross payout** (`29.0x` net profit) to bets on the winning color.

---

## 5. Payout Formulas, Rounding & Wallet Settlement

Let `stake` be an integer in currency minor/base units (e.g., INR `10`, `50`, `100`, `500`, `1000`, `5000`), and `mult` ∈ `{0.0, 0.5, 0.9, 1.0, 1.1, 2.0, 30.0}`.

- **Gross Payout:** `grossPayout = min(roundHalfUp(stake * mult), maxPayoutPerBet)`
  - *Note:* Use integer basis-points arithmetic in Kotlin (`(stake * multiplierBps + 5000) / 10000`, where `0.5x = 5000`, `0.9x = 9000`, `1.0x = 10000`, `1.1x = 11000`, `2.0x = 20000`, `30.0x = 300000`) to avoid floating-point rounding drift.
- **Net Player Profit:** `netProfit = grossPayout - stake`
- **Round House P&L:** `houseNetProfit = sum(stake) - sum(grossPayout)`
- **Outcome Categories:**
  - **Win:** `grossPayout > stake` (`1.1x`, `2.0x`, `30.0x`) → Debit `stake` at bet placement; credit `grossPayout` at settlement (`LUDO30X_PAYOUT`).
  - **Refund (Star Shield):** `grossPayout == stake` (`1.0x`) → Credit `stake` back to wallet (`LUDO30X_REFUND`, or `LUDO30X_PAYOUT` tagged `REFUND`).
  - **Partial Payout:** `0 < grossPayout < stake` (`0.5x`, `0.9x`) → Credit `grossPayout` at settlement (`LUDO30X_PARTIAL_PAYOUT`), house retains `stake - grossPayout`.
  - **Loss:** `grossPayout == 0` (`0.0x`) → Stake remains debited; zero credit issued.
  - **System Void / Crash Recovery:** If a `BETTING_LOCKED` / `ROLLING` round fails to complete within recovery timeout, mark round `CANCELLED` and refund `100%` of `stake` idempotently (`LUDO30X_VOID_REFUND`).

### Maximum Payout & Table Exposure Formula
- **Single Bet Max Payout:** `30 × maxBetPerColor`.
- **Single Player Max Net Win (Model 1, equal bet `B` across all 4 colors):** `34B - 4B = 30B` (`30x` on 1 color + `2x` on 2 neighbors + `0x` opposite).
- **Table Worst-Case Exposure (Model 1):**
  $$\text{MaxTableLiability} = \max_{Z \in \{R,G,B,Y\}} \Big( 30 \cdot \text{TotalBet}(Z) + 2 \cdot \text{TotalBet}(\text{VertNeighbor}(Z)) + 2 \cdot \text{TotalBet}(\text{HorizNeighbor}(Z)) \Big)$$
- **Pre-Bet Exposure Guard:** Before accepting any new bet, verify `projectedMaxTableLiability <= config.maxTableExposure` (and cap per-bet payout at `config.maxPayoutPerBet`).

---

## 6. Shared Multiplayer Round Lifecycle & Auto Roll Behavior

### 6.1 Shared Round State Machine
1. **`BETTING_OPEN` (`15s` default, configurable `10s–30s`):**
   - Server opens `roundId`, sets `bettingEndsAt = now + roundSeconds`.
   - Clients place/cancel-before-lock bets via `POST /api/v1/ludo-30x/rounds/{roundId}/bets`.
2. **`BETTING_LOCKED` (`1s` buffer):**
   - Hard cutoff when `now >= bettingEndsAt` (enforced server-side with `200ms` safety margin rejection).
   - No further bets accepted (`409 BETTING_CLOSED`).
3. **`ROLLING` (`3s` animation window):**
   - Server generates `SecureRandom` outcome `(Z, D1, D2)` (Model 1) or `(D1, D2, D3)` (Model 2) and broadcasts `dice_rolled`.
4. **`SETTLING` (`< 200ms` backend atomic tx):**
   - MongoDB transaction settles all `ludo30x_bets`, updates local balances/ledger, writes `ludo30x_settlements`, and enqueues external credits into `ludo30x_credit_outbox`.
5. **`RESULT` (`4s` display pause):**
   - Broadcasts `round_settled`, updates Recent Results & Live Players, then automatically starts the next `BETTING_OPEN` round.

### 6.2 Auto Roll Specification
- **Preset Options:** `5`, `10`, `20`, or `unlimited` (`null` / `-1` sentinel, bounded by safety session cap e.g. `500` max or manual stop).
- **Execution:** Managed server-side (`ludo30x_auto_rolls`) so brief client disconnects don't drop planned rounds, OR paused safely if user explicitly leaves table (`POST .../leave` / `POST .../auto-roll/stop`).
- **Mandatory Stop Conditions (Evaluated Before Every Auto-Bet):**
  1. Player clicks **Stop Auto Roll** or leaves the table.
  2. `remainingRounds == 0` (for `5`, `10`, `20` presets).
  3. Insufficient wallet balance (`availableBalance < stake`).
  4. Optional **Stop on Crown / Win** toggle triggered (`grossPayout >= stopOnWinAmount`).
  5. Optional **Stop Loss Limit** reached (`sessionNetLoss >= stopLossLimit`).
  6. Table disabled/maintenance or session expired (`401`).

---

## 7. 1,000,000-Round CSPRNG Simulation Results

Executed locally using Node.js `crypto.randomFillSync` (unbiased byte-rejection sampling) over **`1,000,000` rounds per model** (`stake = 100` units per round, `totalStake = 100,000,000`).

### 7.1 Aggregate Metrics Comparison

| Metric | Model 1 (Theoretical) | Model 1 (1M Sim) | Model 2 (Theoretical) | Model 2 (1M Sim) |
| :--- | ---: | ---: | ---: | ---: |
| **Rounds Simulated** | — | `1,000,000` | — | `1,000,000` |
| **Total Stake** | — | `100,000,000` | — | `100,000,000` |
| **Total Payout** | — | `95,479,630` | — | `95,453,280` |
| **House Net Profit** | — | `4,520,370` | — | `4,546,720` |
| **RTP (%)** | `95.3472%` | **`95.4796%`** | `95.3241%` | **`95.4533%`** |
| **House Edge (%)** | `4.6528%` | **`4.5204%`** | `4.6759%` | **`4.5467%`** |
| **Win Hit Rate (`> 1.0x`)** | `39.5833%` | `39.6155%` (`396,155`) | `42.1296%` | `42.1196%` (`421,196`) |
| **Star Refund Rate (`1.0x`)** | `6.9444%` | `6.9090%` (`69,090`) | `9.7222%` | `9.7101%` (`97,101`) |
| **Partial Payout (`0.5x/0.9x`)** | `15.9722%` | `15.9632%` (`159,632`) | `14.8148%` | `14.8332%` (`148,332`) |
| **Loss Rate (`0.0x`)** | `37.5000%` | `37.5123%` (`375,123`) | `33.3333%` | `33.3371%` (`333,371`) |
| **Crown `30X` Hits** | `6,944` (`0.6944%`) | `6,997` (`0.6997%`) | `4,630` (`0.4630%`) | `4,673` (`0.4673%`) |
| **Max Single Payout (`100` stake)** | `3,000` (`30x`) | `3,000` | `3,000` (`30x`) | `3,000` |
| **Max 4-Color Spread Payout (`400` stake)** | `3,400` (`8.5x`) | `3,400` | `12,000` (`30x`) | `12,000` |

### 7.2 Model 1 Detailed Outcome Breakdown (1,000,000 Rounds)

| Outcome Tag | Multiplier | Theoretical States (/144) | Theoretical % | Observed Count (1M) | Observed % |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `CROWN_30X` | `30.0x` | 1 | `0.6944%` | `6,997` | `0.6997%` |
| `DIRECT_2_0X` | `2.0x` | 17 | `11.8056%` | `117,894` | `11.7894%` |
| `DIRECT_1_1X` | `1.1x` | 18 | `12.5000%` | `125,334` | `12.5334%` |
| `VERT_GREEN_2_0X` | `2.0x` | 2 | `1.3889%` | `13,857` | `1.3857%` |
| `VERT_GREEN_1_1X` | `1.1x` | 9 | `6.2500%` | `62,401` | `6.2401%` |
| `VERT_STAR_REFUND` | `1.0x` | 10 | `6.9444%` | `69,090` | `6.9090%` |
| `VERT_BLANK_LOSS` | `0.0x` | 15 | `10.4167%` | `103,394` | `10.3394%` |
| `HORIZ_2_0X` | `2.0x` | 3 | `2.0833%` | `20,842` | `2.0842%` |
| `HORIZ_1_1X` | `1.1x` | 7 | `4.8611%` | `48,830` | `4.8830%` |
| `HORIZ_0_9X` | `0.9x` | 11 | `7.6389%` | `76,432` | `7.6432%` |
| `HORIZ_0_5X` | `0.5x` | 12 | `8.3333%` | `83,200` | `8.3200%` |
| `HORIZ_MISS_LOSS` | `0.0x` | 3 | `2.0833%` | `20,980` | `2.0980%` |
| `OPPOSITE_LOSS` | `0.0x` | 36 | `25.0000%` | `250,749` | `25.0749%` |

*(Color fairness check across 1M rounds for `≥ 2.0x` hits in Model 1: `RED = 159,590`, `GREEN = 159,550`, `BLUE = 160,342`, `YELLOW = 159,995` — uniform within `±0.25%` sampling noise.)*

---

## 8. Approval Checklist Before Game Engine Implementation

1. **Select Canonical Model:** Confirm **Model 1 (Zone + 2 Fair Dice, Recommended)** or **Model 2 (3 Fair Dice + Global Crown)**.
2. **Confirm Risk Limits:** Confirm default `minBet`, `maxBetPerColor`, `maxPayoutPerBet`, `maxTableExposure`, and betting timer (`15s`).
3. **Confirm Operator Metadata & Legal Review:** Confirm `gameCode`/`gameId` for LUDO 30X and confirm compliance/RNG review status before enabling real-money operator settlement.
